/**
 * AAQL Query Translator
 * 
 * Converts AAQL AST (from parser) into MongoDB aggregation pipelines.
 * Supports:
 * - WHERE conditions → $match stages
 * - SELECT columns → $project stages
 * - ORDER BY → $sort stages
 * - LIMIT → $limit stages
 * - DISTINCT → $group stages
 * - Semantic annotations (x-refersTo, x-kindOf, x-operationType) with reasoning
 */

const { NodeType } = require('../parser/aaql-parser');
const { reasoner } = require('../utils/semantic-reasoner');
const { getApplicableRanges } = require('../config/status-code-ranges');
const { getMediaTypeWildcards } = require('../config/media-type-ranges');
const { AAQL_TABLES, JOIN_CONDITIONS } = require('../schema/aaql-tables');

// AAQL comparison operator → MongoDB operator
const OPERATOR_MAP = {
  '=': '$eq',
  '<>': '$ne',
  '!=': '$ne',
  '<': '$lt',
  '<=': '$lte',
  '>': '$gt',
  '>=': '$gte',
  'EQ': '$eq',
  'NE': '$ne',
  'LT': '$lt',
  'LTE': '$lte',
  'GT': '$gt',
  'GTE': '$gte',
};

// AAQL aggregation function → MongoDB accumulator
const AGG_OPS = {
  COUNT: '$sum',
  SUM: '$sum',
  AVG: '$avg',
  MIN: '$min',
  MAX: '$max',
};

// Locations of each table's array within the nested metadata document.
// Path depth also determines how many $unwind stages the table needs.
const METADATA_PATHS = {
  Service: ['Service'],
  Broker: ['Service.Broker'],
  Channel: ['Service.Channel'],
  Message: ['Service.Channel.Message'],
  MessageContent: ['Service.Channel.Message.MessageContent'],
  SchemaDefinition: ['Service.SchemaDefinition'],
  SchemaProperty: ['Service.SchemaDefinition.SchemaProperty'],
  SchemaItem: ['Service.SchemaDefinition.SchemaItem'],
  Parameter: ['Service.Channel.Parameter'],
  Tag: ['Service.Tag'],
  Security: ['Service.Security'],
  SecurityScope: ['Service.Security.SecurityScope'],
};

class QueryTranslator {
  constructor() {
    this.pipeline = [];
    this.joinTree = null;  // Step 1: Tree structure for multi-table queries
    this.joinNodeByAlias = {}; // Map alias to join tree node
    this.tableAliases = {}; // Map table aliases to table names
    this.fieldAliasMap = {}; // Step 4: Dot-to-@ replacement tracking
    this.hasJoins = false;
  }

  /**
   * Translate AAQL AST to MongoDB aggregation pipeline
   * Implements complete 4-step algorithm from Thesis Section 5.5
   * @param {ASTNode} ast - The query AST
   * @param {string} collection - MongoDB collection name (optional)
   * @returns {Object} { collection, pipeline }
   */
  translate(ast, collection = null) {
    if (ast.type !== NodeType.QUERY) {
      throw new Error(`Expected QUERY node but got ${ast.type}`);
    }

    this.pipeline = [];
    this.fieldAliasMap = {};
    this.joinTree = null;
    this.joinNodeByAlias = {};
    this.tableAliases = {};
    this.hasJoins = false;

    // Extract collection and build JOIN tree structure (Thesis 5.5.1)
    const { primaryCollection, joins, primaryTableName } = this.extractCollectionAndJoins(ast.fromClause);
    this.hasJoins = joins.length > 0;
    this.buildJoinTree(ast.fromClause, primaryTableName, joins);

    // STEP 3: Create early match stage for optimization (Thesis 5.5.3)
    // This must come BEFORE the $unwind stages so MongoDB can use a
    // collection-level index on the full nested metadata path (e.g.
    // Service.Broker.protocol). The early $match is a conservative superset
    // pre-filter (the precise Step-2 $match still runs after the unwinds).
    if (ast.whereClause && joins.length > 0) {
      const earlyMatch = this.createEarlyMatchStage(ast.whereClause, primaryTableName);
      if (earlyMatch && Object.keys(earlyMatch.$match).length > 0) {
        this.pipeline.push(earlyMatch);
      }
    }

    // STEP 1: Translate FROM clause into project, unwind, addFields stages (Thesis 5.5.1)
    const fromStages = this.translateFromClause(ast.fromClause, joins, primaryTableName);
    this.pipeline.push(...fromStages);

    // STEP 2: Translate WHERE clause into match stage (Thesis 5.5.2)
    if (ast.whereClause) {
      const matchStage = this.translateWhere(ast.whereClause);
      if (matchStage && Object.keys(matchStage.$match).length > 0) {
        this.pipeline.push(matchStage);
      }
    }

    // STEP 4: Translate SELECT and ORDER BY clauses (Thesis 5.5.4)

    // Handle wildcard (*) - add special $project to exclude arrays
    const hasWildcard = ast.selectClause.columns.some(col => col.name === '*' || (col.name && col.name.includes('.*')));
    if (hasWildcard && joins.length > 0) {
      const wildcardProject = this.createWildcardProject(ast.fromClause, joins);
      if (wildcardProject) {
        this.pipeline.push(wildcardProject);
      }
    }

    // Handle ORDER BY before final projection (if no DISTINCT)
    let distinctFields = null;
    if (ast.selectClause.distinct) {
      distinctFields = ast.selectClause.columns.map(col => col.name);
    }

    if (ast.orderByClause && !distinctFields && !ast.groupByClause) {
      const sortStage = this.translateOrderBy(ast.orderByClause);
      if (sortStage) {
        this.pipeline.push(sortStage);
      }
    }

    // Handle DISTINCT with $group and $replaceRoot
    if (distinctFields && !distinctFields.includes('*')) {
      const groupId = {};
      distinctFields.forEach(field => {
        const cleanField = this.cleanFieldName(field);
        groupId[this.replaceDotsWithAt(cleanField)] = `$${cleanField}`;
      });
      this.pipeline.push({
        $group: {
          _id: groupId,
        },
      });
      // Step 4: Add $replaceRoot after $group (Thesis 5.5.4)
      this.pipeline.push({
        $replaceRoot: {
          newRoot: '$_id',
        },
      });
    }

    // Handle GROUP BY and Aggregation (Thesis 5.5.4 Extension)
    let isGrouped = false;

    // Check if SELECT has aggregation functions
    const hasAggregation = ast.selectClause.columns.some(col => col.type === NodeType.FUNC_CALL);

    if (ast.groupByClause) {
      // Explicit GROUP BY
      isGrouped = true;
      const groupStages = this.translateGroupBy(ast.groupByClause, ast.selectClause);
      if (groupStages && groupStages.length > 0) {
        this.pipeline.push(...groupStages);
      }

      // Handle HAVING clause
      if (ast.havingClause) {
        const havingStage = this.translateHaving(ast.havingClause);
        if (havingStage) {
          this.pipeline.push(havingStage);
        }
      }
    } else if (hasAggregation) {
      // Aggregation WITHOUT GROUP BY - aggregate entire collection
      isGrouped = true;
      const groupStages = this.translateAggregationWithoutGroupBy(ast.selectClause);
      if (groupStages && groupStages.length > 0) {
        this.pipeline.push(...groupStages);
      }
    }

    // Handle ORDER BY after DISTINCT or GROUP BY
    if (ast.orderByClause && (distinctFields || isGrouped)) {
      const sortStage = this.translateOrderBy(ast.orderByClause, true); // Use @ names
      if (sortStage) {
        this.pipeline.push(sortStage);
      }
    }

    // Translate SELECT into $project stage
    const projectStage = this.translateSelect(ast.selectClause, distinctFields, isGrouped);
    if (projectStage) {
      this.pipeline.push(projectStage);
    }

    const shapingStages = this.createResultShapingStages();
    if (shapingStages.length > 0) {
      this.pipeline.push(...shapingStages);
    }

    // Translate LIMIT clause
    if (ast.limitClause) {
      const limitStage = this.translateLimit(ast.limitClause);
      if (limitStage) {
        this.pipeline.push(limitStage);
      }
    }

    return {
      collection: primaryCollection,
      pipeline: this.pipeline,
    };
  }

  /**
   * Extract collection name and validate table references from FROM clause
   * Also identifies all JOINs for later processing (Section 4.2)
   */
  extractCollectionAndJoins(fromClause) {
    let primaryCollection;
    let joins = [];
    let primaryTableName;
    let primaryTableAlias;

    if (Array.isArray(fromClause.tables)) {
      // Multiple tables with JOINs
      const firstTable = fromClause.tables[0];
      primaryTableName = firstTable.name;
      primaryTableAlias = firstTable.alias || firstTable.name.toLowerCase();
      primaryCollection = this.getCollectionName(primaryTableName);

      // Store alias mapping
      this.tableAliases[primaryTableAlias] = primaryTableName;

      // Process JOINs
      if (fromClause.joins && fromClause.joins.length > 0) {
        joins = fromClause.joins.map((join, idx) => {
          const alias = join.table.alias || join.table.name.toLowerCase();
          this.tableAliases[alias] = join.table.name;
          return {
            index: idx,
            targetTable: join.table.name,
            targetAlias: alias,
            onClause: join.onClause,
          };
        });
      }
    } else {
      // Single table query
      primaryTableName = fromClause.tables.name;
      primaryTableAlias = fromClause.tables.alias || primaryTableName.toLowerCase();
      primaryCollection = this.getCollectionName(primaryTableName);
      this.tableAliases[primaryTableAlias] = primaryTableName;
    }

    return { primaryCollection, joins, primaryTableName, primaryTableAlias };
  }

  /**
   * Get MongoDB collection name from AAQL table name
   */
  getCollectionName(tableName) {
    const table = AAQL_TABLES[tableName];
    if (!table) {
      throw new Error(`Unknown table: ${tableName}`);
    }
    return table.mongodb.collection;
  }

  /**
   * STEP 1: Build join tree structure (Thesis 5.5.1)
   * Creates a tree with one node for each table instance
   * Root is the table with least nesting level
   */
  buildJoinTree(fromClause, primaryTableName, joins) {
    const tableRefs = this.getTableRefs(fromClause);
    const rootRef = this.selectRootTable(tableRefs);
    const rootAlias = rootRef.alias || rootRef.name.toLowerCase();

    this.joinTree = {
      table: rootRef.name,
      alias: rootAlias,
      children: [],
      parent: null,
      nestingLevel: 1,
    };
    this.joinNodeByAlias = { [rootAlias]: this.joinTree };

    if (joins.length > 0) {
      joins.forEach(join => {
        const parentNode = this.resolveParentNode(join.onClause);
        if (!parentNode) {
          throw new Error('JOIN ON clause references unknown table or alias.');
        }

        const childAlias = join.targetAlias || join.targetTable.toLowerCase();
        const existingChild = this.joinNodeByAlias[childAlias];
        if (existingChild && existingChild.parent && existingChild.parent.alias !== parentNode.alias) {
          throw new Error(`Table alias ${childAlias} has more than one parent in JOIN tree.`);
        }

        const childNode = existingChild || {
          table: join.targetTable,
          alias: childAlias,
          children: [],
          parent: null,
          nestingLevel: parentNode.nestingLevel + 1,
          joinDef: this.getJoinDefinition(parentNode.table, join.targetTable),
        };

        if (!childNode.parent) {
          childNode.parent = parentNode;
        }
        childNode.nestingLevel = parentNode.nestingLevel + 1;
        childNode.joinDef = this.getJoinDefinition(parentNode.table, childNode.table);

        if (!parentNode.children.includes(childNode)) {
          parentNode.children.push(childNode);
        }
        this.joinNodeByAlias[childAlias] = childNode;
      });
    }

    return this.joinTree;
  }

  /**
   * Collect table references in FROM clause.
   */
  getTableRefs(fromClause) {
    if (Array.isArray(fromClause.tables)) {
      return fromClause.tables.map(table => ({
        name: table.name,
        alias: table.alias,
      }));
    }
    return [{ name: fromClause.tables.name, alias: fromClause.tables.alias }];
  }

  /**
   * Select root table by least nesting level in metadata hierarchy.
   */
  selectRootTable(tableRefs) {
    let best = tableRefs[0];
    let bestLevel = this.getNestingLevel(best.name);
    tableRefs.forEach(ref => {
      const level = this.getNestingLevel(ref.name);
      if (level < bestLevel) {
        best = ref;
        bestLevel = level;
      }
    });
    return best;
  }

  /**
   * Resolve parent node based on ON clause (table alias or name).
   */
  resolveParentNode(onClause) {
    if (!onClause) {
      return null;
    }

    let parentRef = null;
    if (onClause.type === 'simple') {
      parentRef = onClause.parentTable;
    } else if (onClause.type === 'field-comparison') {
      parentRef = onClause.fieldRef?.table;
    }

    if (!parentRef) {
      return null;
    }

    if (this.joinNodeByAlias[parentRef]) {
      return this.joinNodeByAlias[parentRef];
    }

    const tableName = this.tableAliases[parentRef] || parentRef;
    const matches = Object.values(this.joinNodeByAlias).filter(node => node.table === tableName);
    if (matches.length === 1) {
      return matches[0];
    }

    return null;
  }

  /**
   * Get join definition from JOIN_CONDITIONS
   */
  getJoinDefinition(parentTable, childTable) {
    const joinKey = `${parentTable}:${childTable}`;
    const joinDef = JOIN_CONDITIONS[joinKey];

    if (!joinDef) {
      throw new Error(`No predefined join between ${parentTable} and ${childTable}. Check JOIN_CONDITIONS in aaql-tables.js`);
    }

    return joinDef;
  }

  /**
   * STEP 1: Translate FROM clause (Thesis 5.5.1)
   * Generates $project, $unwind, and $addFields stages
   */
  translateFromClause(fromClause, joins, primaryTableName) {
    const stages = [];

    if (!this.joinTree) {
      // No joins - simple single table query
      return stages;
    }

    // Get primary table alias
    const rootAlias = this.joinTree.alias;
    const rootTable = this.joinTree.table;

    // Step 1a: Create $project with $concatArrays for root table
    // This handles the case where the root table might be in multiple locations
    const metadataPath = this.getMetadataPathsForTable(rootTable);

    if (metadataPath.length === 1) {
      // Single path - simple projection
      stages.push({
        $project: {
          [rootAlias]: `$${metadataPath[0]}`,
        },
      });
    } else {
      // Multiple paths - use $concatArrays
      stages.push({
        $project: {
          [rootAlias]: {
            $concatArrays: metadataPath.map(p => `$${p}`),
          },
        },
      });
    }

    // Step 1b: Unwind root table based on nesting level
    const nestingLevel = this.getNestingLevel(rootTable);
    for (let i = 0; i < nestingLevel; i++) {
      stages.push({
        $unwind: `$${rootAlias}`,
      });
    }

    // Step 1c: Handle special case for Property/Item with JavaScript function
    if (rootTable === 'SchemaProperty' || rootTable === 'SchemaItem') {
      const arrayKey = rootTable === 'SchemaProperty' ? 'properties' : 'items';
      stages.push({
        $project: {
          [rootAlias]: {
            $function: {
              body: this.generatePropertyItemConcatFunction(arrayKey),
              args: [`$${rootAlias}`],
              lang: 'js',
            },
          },
        },
      });
      stages.push({
        $unwind: `$${rootAlias}`,
      });
    }

    if (joins.length === 0) {
      // Flatten single-table queries so fields are at the top level.
      stages.push({
        $replaceRoot: {
          newRoot: `$${rootAlias}`,
        },
      });
    }

    // Step 1d: Recursive process for children - $addFields and $unwind
    if (joins.length > 0) {
      this.addChildStages(stages, this.joinTree);
    }

    return stages;
  }

  /**
   * Recursively add $addFields and $unwind stages for child tables
   * Implements the recursive process from Thesis 5.5.1
   * Supports multi-segment paths (e.g. "Channel.Message") for Service→Message
   */
  addChildStages(stages, node) {
    if (node.children.length === 0) {
      return;
    }

    const pathSegmentsByChild = new Map();
    node.children.forEach(child => {
      const path = child.joinDef.path;
      const segments = path && path.includes('.') ? path.split('.') : (path ? [path] : null);
      if (segments) pathSegmentsByChild.set(child, segments);
    });

    // Multi-segment path: add intermediate addFields+unwind for each segment except the last
    const hasMultiSegment = Array.from(pathSegmentsByChild.values()).some(seg => seg.length > 1);
    if (hasMultiSegment) {
      node.children.forEach(child => {
        const segments = pathSegmentsByChild.get(child);
        if (!segments || segments.length <= 1) return;
        let currentAlias = node.alias;
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          const isLast = i === segments.length - 1;
          const targetAlias = isLast ? child.alias : `__seg_${child.alias}_${i}`;
          stages.push({
            $addFields: {
              [targetAlias]: currentAlias ? `$${currentAlias}.${seg}` : `$${seg}`,
            },
          });
          stages.push({
            $unwind: {
              path: `$${targetAlias}`,
              preserveNullAndEmptyArrays: true,
            },
          });
          currentAlias = targetAlias;
        }
      });
    }

    // Single-segment (or no multi-segment) children: one $addFields then $unwind each
    const addFieldsStage = { $addFields: {} };
    node.children.forEach(child => {
      const path = child.joinDef.path;
      const segments = pathSegmentsByChild.get(child);
      if (segments && segments.length > 1) {
        // Already handled above; child.alias is the last segment
        return;
      }
      if (path) {
        addFieldsStage.$addFields[child.alias] = `$${node.alias}.${path}`;
      } else if (child.joinDef.selfJoinType) {
        const arrayKey = child.joinDef.selfJoinType === 'property' ? 'properties' : 'items';
        addFieldsStage.$addFields[child.alias] = `$${node.alias}.${arrayKey}`;
      }
    });

    if (Object.keys(addFieldsStage.$addFields).length > 0) {
      stages.push(addFieldsStage);
    }

    node.children.forEach(child => {
      const segments = pathSegmentsByChild.get(child);
      if (segments && segments.length > 1) {
        return; // already unwound in multi-segment block
      }
      stages.push({
        $unwind: {
          path: `$${child.alias}`,
          preserveNullAndEmptyArrays: true,
        },
      });
    });

    node.children.forEach(child => {
      this.addChildStages(stages, child);
    });
  }

  /**
   * Get metadata paths for a table
   * Returns all possible locations where this table's array can be found
   */
  getMetadataPathsForTable(tableName) {
    return METADATA_PATHS[tableName] || [tableName];
  }

  /**
   * Get nesting level for a table (number of $unwind stages needed),
   * derived from its depth in the metadata document
   */
  getNestingLevel(tableName) {
    return this.getMetadataPathsForTable(tableName)[0].split('.').length;
  }

  /**
   * Generate JavaScript function for Property/Item concatenation
   * Used when Property or Item is the root table (Thesis 5.5.1)
   */
  generatePropertyItemConcatFunction(arrayKey) {
    return `
      function(schema) {
        const results = [];
        
        function collectArrays(obj) {
          if (obj && typeof obj === 'object') {
            if (obj['${arrayKey}'] && Array.isArray(obj['${arrayKey}'])) {
              results.push(...obj['${arrayKey}']);
            }
            // Recurse into nested objects
            for (const key in obj) {
              if (typeof obj[key] === 'object') {
                collectArrays(obj[key]);
              }
            }
          }
        }
        
        collectArrays(schema);
        return results;
      }
    `;
  }

  /**
   * STEP 3: Create early match stage for optimization (Thesis 5.5.3)
   * Places optimized match at beginning of pipeline to use indexes
   */
  createEarlyMatchStage(whereClause, primaryTableName) {
    // Translate condition using full metadata paths
    const conditions = this.translateConditionForEarlyMatch(whereClause.condition, primaryTableName);

    if (!conditions || Object.keys(conditions).length === 0) {
      return null;
    }

    return { $match: conditions };
  }

  /**
   * Translate condition for early match stage
   * Uses full metadata paths and handles field-to-field comparisons specially
   */
  translateConditionForEarlyMatch(condNode, rootTable) {
    switch (condNode.type) {
      case NodeType.BINARY_OP:
        if (condNode.operator === 'AND') {
          const left = this.translateConditionForEarlyMatch(condNode.left, rootTable);
          const right = this.translateConditionForEarlyMatch(condNode.right, rootTable);

          if (!left) return right;
          if (!right) return left;

          return {
            $and: [left, right],
          };
        }

        if (condNode.operator === 'OR') {
          const left = this.translateConditionForEarlyMatch(condNode.left, rootTable);
          const right = this.translateConditionForEarlyMatch(condNode.right, rootTable);

          // For early match, if either condition references fields, skip OR
          // This is conservative but safe
          if (!left || !right) return null;

          return {
            $or: [left, right],
          };
        }

        // Field-to-field comparison: skip in early match (Thesis 5.5.3)
        if (condNode.left.type === NodeType.IDENTIFIER && condNode.right.type === NodeType.IDENTIFIER) {
          return null; // Assume always true
        }

        // Field-to-value comparison
        return this.translateEarlyMatchComparison(condNode, rootTable);

      case NodeType.LIKE_EXPR:
      case NodeType.IN_EXPR:
      case NodeType.BETWEEN_EXPR:
      case NodeType.IS_NULL:
        return this.translateEarlyMatchComparison(condNode, rootTable);

      default:
        return null;
    }
  }

  /**
   * Translate a single comparison for early match with full paths.
   * Semantic annotation fields are skipped here — they are handled correctly
   * by the regular $match stage produced in Step 2.
   */
  translateEarlyMatchComparison(condNode, rootTable) {
    if (
      condNode.type === NodeType.IN_EXPR &&
      Array.isArray(condNode.values) &&
      condNode.values.length === 1 &&
      condNode.values[0].type === NodeType.IDENTIFIER
    ) {
      return null;
    }

    let fieldName;

    if (condNode.type === NodeType.BINARY_OP) {
      fieldName = this.getFieldName(condNode.left);
    } else if (condNode.expr) {
      fieldName = this.getFieldName(condNode.expr);
    } else {
      return null;
    }

    // Skip semantic fields in early match — their translated condition spans
    // multiple fields ($or across x-refersTo / x-kindOf) which cannot be
    // reliably rewritten to full metadata paths here.
    if (this.isSemanticAnnotationField(fieldName)) {
      return null;
    }

    // Convert field name to full metadata path
    const fullPaths = this.getFullMetadataPath(fieldName, rootTable);

    if (fullPaths.length === 0) {
      return null;
    }

    // Translate the condition with full path
    const translatedCondition = this.translateCondition(condNode);

    // If multiple paths exist, combine with $or
    if (fullPaths.length === 1) {
      // Replace field name with full path
      return this.replaceFieldInCondition(translatedCondition, fieldName, fullPaths[0]);
    } else {
      // Multiple paths - create $or
      const conditions = fullPaths.map(fullPath =>
        this.replaceFieldInCondition(translatedCondition, fieldName, fullPath)
      );
      return { $or: conditions };
    }
  }

  /**
   * Get full metadata path for a field
   * Example: \"method\" → \"Service.Request.method\"
   */
  getFullMetadataPath(fieldName, rootTable) {
    // Parse field name to extract table and field
    const parts = fieldName.split('.');
    let tableName, actualField;
    let alias = null;

    if (parts.length >= 2) {
      // Has table alias prefix
      alias = parts[0];
      tableName = this.tableAliases[alias] || alias;
      actualField = parts.slice(1).join('.');
    } else {
      // No prefix - assume root table
      tableName = rootTable;
      actualField = fieldName;
    }

    // OAQL2-style field aliases: p1.name → SchemaProperty.propertyName
    if (tableName === 'SchemaProperty' && actualField === 'name') {
      actualField = 'propertyName';
    }

    // Build full path based on metadata hierarchy
    const paths = [];
    const basePaths = this.getMetadataPathsForTable(rootTable);

    // Use join tree when available
    if (alias && this.joinNodeByAlias[alias]) {
      const node = this.joinNodeByAlias[alias];
      const segments = [];
      let current = node;

      while (current.parent) {
        const joinDef = current.joinDef || {};
        let segment = joinDef.path;
        if (!segment && joinDef.selfJoinType) {
          segment = joinDef.selfJoinType === 'property' ? 'SchemaProperty' : 'SchemaItem';
        }
        if (segment) {
          segments.unshift(segment);
        }
        current = current.parent;
      }

      basePaths.forEach(basePath => {
        paths.push([basePath, ...segments, actualField].join('.'));
      });
      return paths;
    }

    basePaths.forEach(basePath => {
      paths.push([basePath, actualField].join('.'));
    });

    return paths;
  }

  /**
   * Replace field name in condition object
   */
  replaceFieldInCondition(condition, oldField, newField) {
    if (typeof condition !== 'object' || condition === null) {
      return condition;
    }

    const result = {};

    for (const key in condition) {
      if (key === oldField) {
        result[newField] = condition[key];
      } else if (key.startsWith('$')) {
        // Operator - recurse
        if (Array.isArray(condition[key])) {
          result[key] = condition[key].map(c => this.replaceFieldInCondition(c, oldField, newField));
        } else {
          result[key] = this.replaceFieldInCondition(condition[key], oldField, newField);
        }
      } else {
        result[key] = condition[key];
      }
    }

    return result;
  }

  /**
   * STEP 4: Create wildcard project stage (Thesis 5.5.4)
   * Excludes array fields when using SELECT *
   */
  createWildcardProject(fromClause, joins) {
    const projectStage = { $project: {} };

    // Build list of array fields to exclude
    if (this.joinTree) {
      this.addArrayExclusions(projectStage.$project, this.joinTree);
    }

    if (Object.keys(projectStage.$project).length === 0) {
      return null;
    }

    return projectStage;
  }

  /**
   * Add array field exclusions for wildcard queries
   */
  addArrayExclusions(projection, node) {
    // Exclude child array fields
    if (node.children.length > 0) {
      projection[node.alias] = {};

      node.children.forEach(child => {
        if (child.joinDef && child.joinDef.path) {
          projection[node.alias][child.joinDef.path] = 0;
        }
      });
    }

    // Recurse
    node.children.forEach(child => {
      this.addArrayExclusions(projection, child);
    });
  }

  /**
   * STEP 4: Replace dots with @ in field names (Thesis 5.5.4)
   * MongoDB doesn't allow dots in field names
   */
  replaceDotsWithAt(fieldName) {
    return fieldName.replace(/\./g, '@');
  }

  /**
   * Clean field name by removing table alias prefix
   */
  cleanFieldName(fieldName) {
    const parts = fieldName.split('.');
    if (parts.length > 1 && this.tableAliases[parts[0]]) {
      return parts.slice(1).join('.');
    }
    return fieldName;
  }

  /**
   * Translate WHERE clause to $match stage
   * Applies pre-match optimization to order conditions for index usage
   */
  translateWhere(whereClause) {
    const matchExpr = this.translateCondition(whereClause.condition);
    const optimized = this.optimizeMatchStage(matchExpr);
    return { $match: optimized };
  }

  /**
   * Pre-match Optimization (Feature 1.4)
   * Reorder $and conditions to put indexed fields first
   * This helps MongoDB's query optimizer use indexes more effectively
   */
  optimizeMatchStage(matchExpr) {
    // If this is an $and condition, reorder for index usage
    if (matchExpr.$and && Array.isArray(matchExpr.$and)) {
      const indexed = [];
      const nonIndexed = [];

      matchExpr.$and.forEach(condition => {
        if (this.usesIndexedField(condition)) {
          indexed.push(condition);
        } else {
          nonIndexed.push(condition);
        }
      });

      // Put indexed conditions first
      if (indexed.length > 0 && nonIndexed.length > 0) {
        return { $and: [...indexed, ...nonIndexed] };
      }
    }

    return matchExpr;
  }

  /**
   * Check if a condition uses an indexed field
   * Helps with query optimization
   */
  usesIndexedField(condition) {
    const fieldNames = Object.keys(condition).filter(k => !k.startsWith('$'));

    for (const fieldName of fieldNames) {
      if (this.isIndexedField(fieldName)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Check if a field name is indexed based on AAQL table schemas
   */
  isIndexedField(fieldName) {
    // Common indexed fields across all tables
    const commonIndexed = ['serviceId', 'id', 'name', 'title', 'channelName', 'schemaName'];

    if (commonIndexed.includes(fieldName)) {
      return true;
    }

    // Check against actual table indexes
    for (const table of Object.values(AAQL_TABLES)) {
      if (table.mongodb.indexes && table.mongodb.indexes.includes(fieldName)) {
        return true;
      }

      // Check if any field in the table is marked as indexed
      if (table.fields[fieldName]?.indexed) {
        return true;
      }
    }

    return false;
  }

  /**
   * Translate condition (recursive for AND/OR/NOT)
   */
  translateCondition(condNode) {
    switch (condNode.type) {
      case NodeType.BINARY_OP:
        return this.translateBinaryOp(condNode);

      case NodeType.UNARY_OP:
        return this.translateUnaryOp(condNode);

      case NodeType.LIKE_EXPR:
        return this.translateLike(condNode);

      case NodeType.IN_EXPR:
        return this.translateIn(condNode);

      case NodeType.BETWEEN_EXPR:
        return this.translateBetween(condNode);

      case NodeType.IS_NULL:
        return this.translateIsNull(condNode);

      case NodeType.CONTAINS_EXPR:
        return this.translateContains(condNode);

      default:
        throw new Error(`Unknown condition type: ${condNode.type}`);
    }
  }

  /**
   * Translate binary operators (=, <>, <, >, <=, >=, AND, OR, XOR)
   * including field-to-field comparison (Section 4.3)
   * and semantic annotations (Section 4.5):
   * x-kindOf = "https://schema.org/Store"
   */
  translateBinaryOp(node) {
    if (node.operator === 'AND') {
      return {
        $and: [
          this.translateCondition(node.left),
          this.translateCondition(node.right),
        ],
      };
    }

    if (node.operator === 'OR') {
      return {
        $or: [
          this.translateCondition(node.left),
          this.translateCondition(node.right),
        ],
      };
    }

    if (node.operator === 'XOR') {
      const left = this.translateCondition(node.left);
      const right = this.translateCondition(node.right);
      return {
        $and: [
          { $or: [left, right] },
          { $nor: [{ $and: [left, right] }] },
        ],
      };
    }

    // Check if this is field-to-field comparison (Section 4.3)
    if (node.left.type === NodeType.IDENTIFIER && node.right.type === NodeType.IDENTIFIER) {
      // Both sides are field references - use $expr for comparison (use actual path for SchemaProperty.name)
      const leftField = `$${this.getActualFieldPath(this.getFieldName(node.left))}`;
      const rightField = `$${this.getActualFieldPath(this.getFieldName(node.right))}`;

      return { $expr: { [this.getMongoOperator(node.operator)]: [leftField, rightField] } };
    }

    // Check if this is a semantic annotation query (Section 4.5)
    const fieldName = this.getFieldName(node.left);
    if (node.operator === '=' && this.isSemanticAnnotationField(fieldName)) {
      return this.translateSemanticAnnotationQuery(fieldName, node.right);
    }

    // Special handling for Response.statusCode ranges (Thesis 5.5.2, lines 2252-2265)
    if (fieldName.includes('statusCode') || fieldName.endsWith('.statusCode')) {
      return this.translateStatusCodeCondition(fieldName, node.operator, node.right);
    }

    // Special handling for contentType ranges (Thesis 5.5.2, lines 2266-2274)
    if (fieldName.includes('contentType') || fieldName.endsWith('.contentType')) {
      return this.translateContentTypeCondition(fieldName, node.operator, node.right);
    }

    // Regular field-to-value comparison (use actual path for $match, e.g. p1.name → p1.propertyName)
    const value = this.getFieldValue(node.right);
    const matchPath = this.getActualFieldPath(fieldName);

    if (node.operator === '=') {
      return { [matchPath]: value };
    }
    return { [matchPath]: { [this.getMongoOperator(node.operator)]: value } };
  }

  /**
   * Translate unary operators (NOT)
   */
  translateUnaryOp(node) {
    if (node.operator === 'NOT') {
      const innerExpr = this.translateCondition(node.operand);
      // $not is not a valid top-level query operator; $nor with one branch is
      return { $nor: [innerExpr] };
    }
    throw new Error(`Unknown unary operator: ${node.operator}`);
  }

  /**
   * Translate LIKE operator
   */
  translateLike(node) {
    const fieldName = this.getFieldName(node.expr);
    const pattern = this.getFieldValue(node.pattern);

    // Convert LIKE pattern to regex
    // %abc% → .*abc.*
    const regexPattern = `^${pattern
      .replace(/%/g, '.*')
      .replace(/_/g, '.')}$`;

    return {
      [fieldName]: { $regex: regexPattern, $options: 's' },
    };
  }

  /**
   * Translate IN operator (Section 4.3)
   * Supports both: fieldA IN [val1, val2] and fieldA IN fieldB (array field)
   */
  translateIn(node) {
    const fieldName = this.getFieldName(node.expr);

    // Check if right side is a field reference (array field)
    if (node.values.length === 1 && node.values[0].type === NodeType.IDENTIFIER) {
      // IN fieldA IN fieldB (array field) syntax
      const arrayFieldName = this.getFieldName(node.values[0]);
      return {
        $expr: {
          $in: [
            `$${fieldName}`,
            {
              $cond: [
                { $isArray: `$${arrayFieldName}` },
                `$${arrayFieldName}`,
                [],
              ],
            },
          ],
        },
      };
    }

    // Regular IN with literal values
    const values = node.values.map(v => this.getFieldValue(v));

    return {
      [fieldName]: { $in: values },
    };
  }

  /**
   * Translate BETWEEN operator
   */
  translateBetween(node) {
    const fieldName = this.getFieldName(node.expr);
    const start = this.getFieldValue(node.start);
    const end = this.getFieldValue(node.end);

    if (node.negate) {
      return {
        $or: [
          { [fieldName]: { $lt: start } },
          { [fieldName]: { $gt: end } },
        ],
      };
    }

    return {
      [fieldName]: { $gte: start, $lte: end },
    };
  }

  /**
   * Translate IS NULL operator
   */
  translateIsNull(node) {
    const fieldName = this.getFieldName(node.expr);

    if (node.isNull) {
      return {
        [fieldName]: { $exists: false },
      };
    } else {
      return {
        [fieldName]: { $exists: true },
      };
    }
  }

  /**
   * Translate Response.statusCode conditions with range expansion
   * Thesis Section 5.5.2 (lines 2252-2265)
   * 
   * Examples:
   * - statusCode < 201 expands to include "1XX"
   * - statusCode >= 400 expands to include "4XX", "5XX"
   * - statusCode = 204 matches exact code
   */
  translateStatusCodeCondition(fieldName, operator, valueNode) {
    const matchPath = this.getActualFieldPath(fieldName);
    const value = this.getFieldValue(valueNode);
    const numValue = parseInt(value, 10);

    // If not a numeric status code, just use regular comparison
    if (isNaN(numValue)) {
      if (operator === '=') {
        return { [matchPath]: value };
      }
      return { [matchPath]: { [this.getMongoOperator(operator)]: value } };
    }

    // Get applicable status code ranges for this operator and value
    const ranges = getApplicableRanges(operator, numValue);

    // Build conditions for the exact value plus its range equivalents
    const conditions = [];

    // Add the numeric comparison
    const mongoOp = this.getMongoOperator(operator);
    conditions.push({
      [matchPath]: { [mongoOp]: numValue }
    });

    // Add range conditions (e.g., "2XX", "3XX")
    for (const range of ranges) {
      conditions.push({
        [matchPath]: range
      });
    }

    // If multiple conditions, combine with $or
    if (conditions.length > 1) {
      return { $or: conditions };
    }

    return conditions[0];
  }

  /**
   * Translate contentType conditions with wildcard expansion
   * Thesis Section 5.5.2 (lines 2266-2274)
   * 
   * Examples:
   * - contentType = application/json expands to include application/*, *\/*
   * - contentType = text/plain expands to include text/*, *\/*
   * - contentType = application/* expands to include *\/*
   */
  translateContentTypeCondition(fieldName, operator, valueNode) {
    const matchPath = this.getActualFieldPath(fieldName);
    const value = this.getFieldValue(valueNode);

    // For equality, expand to include wildcards
    if (operator === '=' || operator === 'EQ') {
      const variants = getMediaTypeWildcards(value);

      if (variants.length > 1) {
        return {
          [matchPath]: { $in: variants }
        };
      }
      return {
        [matchPath]: value
      };
    }

    // For other operators, use regular comparison
    const mongoOp = this.getMongoOperator(operator);
    return {
      [matchPath]: { [mongoOp]: value }
    };
  }

  /**
   * Convert AAQL operator to MongoDB operator
   */
  getMongoOperator(operator) {
    const mongoOp = OPERATOR_MAP[operator];
    if (!mongoOp) {
      throw new Error(`Unknown operator: ${operator}`);
    }
    return mongoOp;
  }

  /**
   * Translate CONTAINS operator
   */
  translateContains(node) {
    const fieldName = this.getFieldName(node.expr);
    const value = this.getFieldValue(node.value);

    // For arrays: element in array
    // For strings: substring match
    return {
      $or: [
        { [fieldName]: { $in: [value] } }, // array contains
        { [fieldName]: { $regex: value, $options: 'i' } }, // string contains
      ],
    };
  }

  /**
   * Map display field path to actual document path (e.g. p1.name → p1.propertyName for SchemaProperty)
   */
  getActualFieldPath(fieldName) {
    const parts = fieldName.split('.');
    if (parts.length >= 2) {
      const alias = parts[0];
      const tableName = this.tableAliases[alias] || alias;
      const field = parts.slice(1).join('.');
      if (tableName === 'SchemaProperty' && field === 'name') {
        return `${alias}.propertyName`;
      }
    }
    return fieldName;
  }

  /**
   * Get field name from expression
   */
  getFieldName(expr) {
    if (expr.type === NodeType.COLUMN) {
      return expr.name;
    }
    if (expr.type === NodeType.IDENTIFIER) {
      const raw = expr.value;
      if (raw.includes('.')) {
        const [alias, ...rest] = raw.split('.');
        if (!this.hasJoins && this.tableAliases[alias]) {
          return rest.join('.');
        }
      }
      return raw;
    }
    if (expr.type === NodeType.LITERAL && typeof expr.value === 'string') {
      return expr.value;
    }
    throw new Error(`Expected identifier for field name, got ${expr.type}`);
  }

  /**
   * Get value from expression
   */
  getFieldValue(expr) {
    // Handle cases where expr might be a primitive value
    if (expr === null || expr === undefined) {
      return null;
    }
    if (typeof expr !== 'object') {
      return expr;
    }

    if (expr.type === NodeType.LITERAL) {
      return expr.value;
    }
    if (expr.type === NodeType.IDENTIFIER) {
      // Field reference - use $ prefix
      return `$${expr.value}`;
    }

    // Fallback: if it looks like a literal property structure
    if (expr.value !== undefined) {
      return expr.value;
    }

    throw new Error(`Cannot extract value from ${JSON.stringify(expr)}`);
  }

  /**
   * Translate SELECT clause to $project stage
   * Handles field references from multiple tables after JOINs (Section 4.1)
   * STEP 4: Applies dot-to-@ replacement for field aliases (Thesis 5.5.4)
   */
  translateSelect(selectClause, distinctFields = null, isGrouped = false) {
    if (selectClause.columns.length === 1 && selectClause.columns[0].name === '*') {
      // SELECT * - exclude MongoDB internals only
      return { $project: { _id: 0 } };
    }

    const projection = { _id: 0 };

    selectClause.columns.forEach((col, idx) => {
      if (col.type === NodeType.LITERAL && typeof col.value === 'string') {
        projection[col.value] = 1;
        return;
      }

      if (col.type === NodeType.FUNC_CALL) {
        // Handle aggregation function
        const funcName = col.name;
        let alias = col.alias;

        if (alias) {
          // User provided an alias - use it
          const safeAlias = this.replaceDotsWithAt(alias);
          // Find the generated field name from translateGroupBy
          const genAlias = this.fieldAliasMap[alias];
          if (genAlias) {
            // Rename from generated alias to user alias
            projection[safeAlias] = `$${genAlias}`;
          } else {
            projection[safeAlias] = 1;
          }
        } else {
          // No user alias - use the generated one from translateGroupBy
          const entries = Object.entries(this.fieldAliasMap);
          const found = entries.find(([orig, safe]) => orig.startsWith(`${funcName}_`));
          if (found) {
            projection[found[1]] = 1;
          }
        }
        return;
      }

      if (col.name === '*') {
        // Wildcard for specific table (e.g., Service.*)
        return;
      }

      // Handle both simple field names and table.field references
      let fieldPath = col.name;

      if (!this.hasJoins) {
        fieldPath = this.cleanFieldName(fieldPath);
      }

      if (isGrouped) {
        // If grouped, fields are already flattened at top level
        const cleanField = this.cleanFieldName(fieldPath);
        const safeField = this.replaceDotsWithAt(cleanField);

        if (col.alias) {
          const safeAlias = this.replaceDotsWithAt(col.alias);
          projection[safeAlias] = `$${safeField}`;
        } else {
          projection[safeField] = 1;
        }
        return;
      }

      // If no dot and we have a root alias, prepend it for join queries
      if (this.hasJoins && !fieldPath.includes('.') && this.joinTree && this.joinTree.alias) {
        fieldPath = `${this.joinTree.alias}.${fieldPath}`;
      }

      if (col.alias) {
        // STEP 4: Replace dots with @ in alias (Thesis 5.5.4)
        const safeAlias = this.replaceDotsWithAt(col.alias);
        this.fieldAliasMap[col.alias] = safeAlias;
        projection[safeAlias] = `$${fieldPath}`;
      } else {
        // STEP 4: Replace dots with @ in field name if it contains table prefix
        if (fieldPath.includes('.')) {
          const safeField = this.replaceDotsWithAt(fieldPath);
          projection[safeField] = `$${fieldPath}`;
        } else {
          projection[fieldPath] = 1;
        }
      }
    });

    return { $project: projection };
  }

  /**
   * Shape results by omitting null fields and removing empty rows.
   */
  createResultShapingStages() {
    return [
      {
        $replaceRoot: {
          newRoot: {
            $arrayToObject: {
              $filter: {
                input: { $objectToArray: '$$ROOT' },
                as: 'field',
                cond: { $ne: ['$$field.v', null] },
              },
            },
          },
        },
      },
      {
        $match: {
          $expr: {
            $gt: [
              { $size: { $objectToArray: '$$ROOT' } },
              0,
            ],
          },
        },
      },
      {
        $project: {
          _id: 0,
        },
      },
    ];
  }

  /**
   * Build $group accumulator fields from aggregation functions in SELECT.
   * Also records generated aliases in fieldAliasMap for SELECT/HAVING lookups.
   */
  buildAggregations(selectClause) {
    const aggregations = {};

    selectClause.columns.forEach((col, idx) => {
      if (col.type !== NodeType.FUNC_CALL) return;

      const mongoOp = AGG_OPS[col.name];
      if (!mongoOp) return;

      const arg = col.args[0];
      const argPath = arg.type === NodeType.COLUMN && arg.name === '*' ? 1 : `$${this.getFieldName(arg)}`;

      const alias = col.alias || `${col.name}_${idx}`;
      const safeAlias = this.replaceDotsWithAt(alias);
      aggregations[safeAlias] = { [mongoOp]: argPath };
      this.fieldAliasMap[alias] = safeAlias;
    });

    return aggregations;
  }

  /**
   * Translate GROUP BY and Aggregation functions
   */
  translateGroupBy(groupByClause, selectClause) {
    const groupId = {};
    groupByClause.columns.forEach(col => {
      const fieldPath = this.getFieldName(col);
      const cleanField = this.cleanFieldName(fieldPath);
      groupId[this.replaceDotsWithAt(cleanField)] = `$${fieldPath}`;
    });

    const aggregations = this.buildAggregations(selectClause);

    // Flattening stage makes grouped fields accessible at top level
    const flattening = { _id: 0 };
    Object.keys(groupId).forEach(key => {
      flattening[key] = `$_id.${key}`;
    });
    Object.keys(aggregations).forEach(key => {
      flattening[key] = 1;
    });

    return [
      { $group: { _id: groupId, ...aggregations } },
      { $project: flattening },
    ];
  }

  /**
   * Translate aggregation functions WITHOUT GROUP BY
   * When SELECT has COUNT, SUM, etc. but no GROUP BY, aggregate entire collection
   */
  translateAggregationWithoutGroupBy(selectClause) {
    const aggregations = this.buildAggregations(selectClause);

    if (Object.keys(aggregations).length === 0) {
      return [];
    }

    // Flatten to remove _id: null
    const flattening = { _id: 0 };
    Object.keys(aggregations).forEach(key => {
      flattening[key] = 1;
    });

    return [
      { $group: { _id: null, ...aggregations } }, // Aggregate entire collection
      { $project: flattening },
    ];
  }

  /**
   * Translate HAVING clause
   * HAVING can reference:
   * - Grouped fields (e.g., s.title)
   * - Aggregation results (e.g., COUNT(*), AVG(sp.minLength))
   */
  translateHaving(havingClause) {
    return { $match: this.translateHavingCondition(havingClause.condition) };
  }

  /**
   * Translate HAVING condition (can contain aggregation functions)
   */
  translateHavingCondition(condNode) {
    switch (condNode.type) {
      case NodeType.BINARY_OP:
        if (condNode.operator === 'AND') {
          return {
            $and: [
              this.translateHavingCondition(condNode.left),
              this.translateHavingCondition(condNode.right),
            ],
          };
        }

        if (condNode.operator === 'OR') {
          return {
            $or: [
              this.translateHavingCondition(condNode.left),
              this.translateHavingCondition(condNode.right),
            ],
          };
        }

        // Check if either side is an aggregation function
        const leftIsAgg = condNode.left.type === NodeType.FUNC_CALL;
        const rightIsAgg = condNode.right.type === NodeType.FUNC_CALL;

        if (leftIsAgg || rightIsAgg) {
          // Aggregation comparison - use $expr
          const leftExpr = this.translateHavingExpr(condNode.left);
          const rightExpr = this.translateHavingExpr(condNode.right);

          return {
            $expr: {
              [this.getMongoOperator(condNode.operator)]: [leftExpr, rightExpr],
            },
          };
        }

        // Regular field comparison
        return this.translateCondition(condNode);

      default:
        return this.translateCondition(condNode);
    }
  }

  /**
   * Translate expression in HAVING (field or aggregation)
   */
  translateHavingExpr(expr) {
    if (expr.type === NodeType.FUNC_CALL) {
      // Aggregation function - reference the field from $group
      const funcName = expr.name;
      const arg = expr.args[0];

      // Find the alias that was used in $group
      // Look for matching function in fieldAliasMap
      let alias = expr.alias;
      if (!alias) {
        const entries = Object.entries(this.fieldAliasMap);
        // Look for generated aliases like "COUNT_0" OR user aliases
        const found = entries.find(([orig, safe]) => {
          // Match generated aliases like "COUNT_0"
          return orig.startsWith(`${funcName}_`) && /^\w+_\d+$/.test(orig);
        });

        if (found) {
          alias = found[1];  // Use the safe alias
        } else if (entries.length > 0) {
          // No generated alias found - use first available (user alias)
          alias = entries[0][1];
        } else {
          alias = `${funcName}_0`;
        }
      } else {
        alias = this.fieldAliasMap[alias] || this.replaceDotsWithAt(alias);
      }

      return `$${alias}`;
    } else if (expr.type === NodeType.LITERAL) {
      return expr.value;
    } else if (expr.type === NodeType.IDENTIFIER) {
      // Field reference - it's already flattened from $group
      const fieldName = this.getFieldName(expr);
      const cleanField = this.cleanFieldName(fieldName);
      return `$${this.replaceDotsWithAt(cleanField)}`;
    }

    throw new Error(`Unsupported expression type in HAVING: ${expr.type}`);
  }

  /**
   * Translate ORDER BY clause to $sort stage
   * STEP 4: Handles @ replacement for field names with dots (Thesis 5.5.4)
   */
  translateOrderBy(orderByClause, useAtReplacement = false) {
    const sort = {};

    orderByClause.items.forEach(item => {
      let fieldName = this.getFieldName(item.expr);

      // STEP 4: If after DISTINCT (which uses @), apply @ replacement
      if (useAtReplacement && fieldName.includes('.')) {
        fieldName = this.replaceDotsWithAt(fieldName);
      }

      const direction = item.direction === 'ASC' ? 1 : -1;
      sort[fieldName] = direction;
    });

    return { $sort: sort };
  }

  /**
   * Translate LIMIT clause to $limit stage
   */
  translateLimit(limitClause) {
    return { $limit: limitClause.limit };
  }

  /**
   * Check if a field is a semantic annotation field (Section 4.5)
   * Handles both bare names ("x-refersTo") and aliased names ("sc.x-refersTo").
   */
  isSemanticAnnotationField(fieldName) {
    const bare = fieldName.includes('.')
      ? fieldName.split('.').slice(1).join('.')
      : fieldName;
    return bare === 'x-refersTo' || bare === 'x-kindOf' || bare === 'x-operationType';
  }

  /**
   * Translate semantic annotation query using the reasoner (Section 4.5)
   * 
   * Example queries:
   * - x-refersTo = "https://schema.org/Person" → exact match
   * - x-kindOf = "https://schema.org/Store" → finds Store and all subclasses
   * - x-operationType = "https://schema.org/SearchAction" → operation type
   * 
   * @param {string} fieldName - The semantic annotation field (x-refersTo, x-kindOf, x-operationType)
   * @param {ASTNode} valueNode - The value being compared
   * @returns {Object} MongoDB match expression
   */
  translateSemanticAnnotationQuery(fieldName, valueNode) {
    const conceptUri = this.getFieldValue(valueNode);

    // Strip alias prefix to get the bare annotation name
    // e.g. "sc.x-refersTo" → bare="x-refersTo", prefix="sc."
    const dotIdx = fieldName.lastIndexOf('.');
    const bare   = dotIdx >= 0 ? fieldName.slice(dotIdx + 1) : fieldName;
    const prefix = dotIdx >= 0 ? fieldName.slice(0, dotIdx + 1) : '';

    let annotationType = 'refersTo';
    if (bare === 'x-kindOf')        annotationType = 'kindOf';
    else if (bare === 'x-operationType') annotationType = 'operationType';

    const normalizedUri    = reasoner.normalizeUri(conceptUri);
    const matchingConcepts = reasoner.getMatchingConcepts(normalizedUri, annotationType);

    if (annotationType === 'kindOf') {
      matchingConcepts.delete(normalizedUri);
    }

    const conceptsArray = Array.from(matchingConcepts);

    // For x-refersTo / x-kindOf, search across both fields (same alias prefix)
    const useOrAcrossSemanticFields = bare === 'x-refersTo' || bare === 'x-kindOf';
    const targetFields = useOrAcrossSemanticFields
      ? [`${prefix}x-refersTo`, `${prefix}x-kindOf`]
      : [fieldName];

    if (conceptsArray.length === 1) {
      const orConditions = targetFields.map(f => ({ [f]: conceptsArray[0] }));
      return useOrAcrossSemanticFields ? { $or: orConditions } : orConditions[0];
    }

    const orConditions = targetFields.map(f => ({ [f]: { $in: conceptsArray } }));
    return useOrAcrossSemanticFields ? { $or: orConditions } : orConditions[0];
  }

  /**
   * Get semantic reasoner instance (for testing or custom configuration)
   */
  getSemanticReasoner() {
    return reasoner;
  }

  /**
   * Initialize semantic models from configuration
   * Loads custom ontologies and domain models into the reasoner
   */
  static initializeSemanticModels() {
    try {
      const { loadSemanticModels } = require('../config/semantic-models');
      loadSemanticModels(reasoner);
    } catch (error) {
      console.warn('Failed to initialize semantic models:', error.message);
      // Graceful degradation - continue with default Schema.org
    }
  }

  /**
   * Register a custom domain model with the semantic reasoner
   * @param {string} domainName - Name of the domain
   * @param {Object} hierarchy - The semantic hierarchy
   */
  static registerDomainModel(domainName, hierarchy) {
    const { registerDomainModel } = require('../config/semantic-models');
    registerDomainModel(reasoner, domainName, hierarchy);
  }

  /**
   * Format pipeline for MongoDB execution (pretty print)
   */
  formatPipeline(pipeline) {
    return JSON.stringify(pipeline, null, 2);
  }
}

module.exports = {
  QueryTranslator,
  METADATA_PATHS,
};
