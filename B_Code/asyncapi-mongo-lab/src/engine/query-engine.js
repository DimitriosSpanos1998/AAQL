/**
 * AAQL Query Execution Engine
 * 
 * Orchestrates the full query pipeline:
 * 1. Lex: Convert query string to tokens
 * 2. Parse: Convert tokens to AST
 * 3. Translate: Convert AST to MongoDB aggregation pipeline
 * 4. Execute: Run aggregation pipeline on MongoDB
 * 5. Format: Return results to client
 */

const { Lexer, TokenType } = require('../lexer/aaql-lexer');
const { Parser } = require('../parser/aaql-parser');
const { QueryTranslator, METADATA_PATHS } = require('../translator/query-translator');
const { AAQL_TABLES } = require('../schema/aaql-tables');
const { metrics } = require('../utils/query-metrics');
const logger = require('../utils/logger');

// Every AAQL table lives in this single nested collection.
const METADATA_COLLECTION = AAQL_TABLES.Service.mongodb.collection;

/**
 * Build the nested dotted-path index specs the early-match stage can use.
 *
 * For each AAQL table, every field declared as indexed becomes an index on
 * `<metadataPath>.<field>` — e.g. Broker's `protocol` (path Service.Broker)
 * yields `Service.Broker.protocol`. That is exactly the path
 * createEarlyMatchStage emits, so MongoDB can satisfy the early $match with a
 * (multikey) index scan instead of a collection scan. Single-field indexes on
 * bare names (`protocol`) cannot serve a `Service.Broker.protocol` predicate.
 *
 * @returns {string[]} unique dotted index paths
 */
function buildMetadataIndexSpecs() {
  const seen = new Set();
  const paths = [];
  for (const [tableName, table] of Object.entries(AAQL_TABLES)) {
    const basePath = (METADATA_PATHS[tableName] && METADATA_PATHS[tableName][0]) || tableName;
    for (const field of table.mongodb.indexes || []) {
      const path = `${basePath}.${field}`;
      if (!seen.has(path)) {
        seen.add(path);
        paths.push(path);
      }
    }
  }
  return paths;
}

class QueryEngine {
  constructor(mongoClient, dbName = null) {
    this.mongoClient = mongoClient;
    this.dbName = dbName;
    this.queryCount = 0;
    this.queryTimes = [];
    this.enableMetrics = process.env.ENABLE_METRICS !== 'false'; // Enabled by default
  }

  /**
   * Execute an AAQL query
   * @param {string} query - AAQL query string
   * @param {object} options - { maxResults, timeout, explain }
   * @returns {Promise<object>} - { results, count, executionTime, explain }
   */
  async execute(query, options = {}) {
    const startTime = Date.now();
    this.queryCount++;

    try {
      // Step 1: Validate and normalize query
      const normalizedQuery = this.normalizeQuery(query);

      // Step 2: Lex
      const lexer = new Lexer(normalizedQuery);
      const tokens = lexer.tokenize();

      // Check for tokenization errors
      if (tokens.some(t => t.type === TokenType.ERROR)) {
        throw new Error(`Lexical error in query: ${query}`);
      }

      // Step 3: Parse
      const parser = new Parser();
      const ast = parser.parse(tokens);

      // Log the query in SQL format and the parsed AST
      logger.info('AAQL Query Execution', {
        query,
        ast,
        stage: 'parsed'
      });

      // Step 4: Translate
      const translator = new QueryTranslator();
      const { collection, pipeline } = translator.translate(ast);

      // Log the translated MongoDB pipeline
      logger.info('MongoDB Pipeline Generated', {
        collection,
        pipeline,
        stage: 'translated'
      });

      // Keep console output for immediate visibility if needed (skip when options.quiet for CLI)
      if (!options.quiet) {
        this.printQueryDebug(query, ast, pipeline);
      }

      // Step 5: Execute on MongoDB (pass twoPhase flag through)
      const result = await this.executePipeline(collection, pipeline, {
        twoPhase: options.twoPhase || false,
        selectivityThreshold: options.selectivityThreshold || 0.30,
        maxResults: options.maxResults,
      });

      // Step 6: Format and return response
      const executionTime = Date.now() - startTime;
      this.queryTimes.push(executionTime);

      const response = {
        query,
        collection,
        results: this.formatResults(result.documents),
        count: result.count,
        executionTime,
        timestamp: new Date().toISOString(),
      };

      // Include pipeline explanation if requested
      if (options.explain) {
        response.pipeline = pipeline;
        response.explain = result.explain;
        response.twoPhase = result.twoPhase;
      }

      // Record performance metrics
      if (this.enableMetrics) {
        metrics.record({
          query,
          collection,
          executionTime,
          pipelineStages: pipeline.length,
          resultCount: result.count,
          usedIndex: result.explain?.executionStats?.totalDocsExamined < result.count * 2, // Heuristic
        });
      }

      return response;
    } catch (error) {
      const executionTime = Date.now() - startTime;
      throw {
        error: error.message || error,
        query,
        executionTime,
        timestamp: new Date().toISOString(),
      };
    }
  }

  /**
   * Print the query, its AST, and the generated pipeline to the console.
   */
  printQueryDebug(query, ast, pipeline) {
    const line = '-'.repeat(80);
    const doubleLine = '='.repeat(80);
    console.log(`\n${doubleLine}`);
    console.log('🔍 AAQL QUERY (SQL Format):');
    console.log(line);
    console.log(query);
    console.log(line);
    console.log('🌳 PARSED AST:');
    console.log(JSON.stringify(ast, null, 2));
    console.log(`${doubleLine}\n`);

    console.log('🔋 MONGODB PIPELINE (SENT TO DB):');
    console.log(line);
    console.log(JSON.stringify(pipeline, null, 2));
    console.log(`${doubleLine}\n`);
  }

  /**
   * Execute MongoDB aggregation pipeline.
   *
   * Two-phase optimization (options.twoPhase = true):
   *   Phase 1 — distinct('_id', earlyMatch) using the collection index.
   *   Phase 2 — replace the leading $match with { _id: { $in: ids } } so
   *             the unwind stages only touch the matching documents.
   *
   * The optimization is only applied when:
   *   - The pipeline starts with a $match stage (early match exists), AND
   *   - The number of matching IDs / total docs < selectivityThreshold
   *
   * @param {string}  collection   MongoDB collection name
   * @param {Array}   pipeline     Aggregation pipeline stages
   * @param {Object}  options
   * @param {boolean} [options.twoPhase=false]
   * @param {number}  [options.selectivityThreshold=0.30]
   * @param {number}  [options.maxResults]
   */
  async executePipeline(collection, pipeline, options = {}) {
    if (!this.mongoClient) {
      throw new Error('MongoDB client not configured');
    }

    const {
      twoPhase = false,
      selectivityThreshold = 0.30,
      maxResults,
    } = options;

    try {
      const db  = this.mongoClient.db(this.dbName || undefined);
      const col = db.collection(collection);

      let finalPipeline = pipeline;
      let phase1Time    = null;
      let matchingCount = null;
      let usedTwoPhase  = false;

      // ── Two-phase ID pre-filter ───────────────────────────────────────────
      if (twoPhase && pipeline.length > 0 && pipeline[0].$match) {
        const earlyCondition = pipeline[0].$match;

        const t0 = Date.now();
        const [matchingIds, totalDocs] = await Promise.all([
          col.distinct('_id', earlyCondition),
          col.estimatedDocumentCount(),
        ]);
        phase1Time    = Date.now() - t0;
        matchingCount = matchingIds.length;

        const selectivity = totalDocs > 0 ? matchingIds.length / totalDocs : 1;

        if (matchingIds.length > 0 && selectivity < selectivityThreshold) {
          // Replace the early $match with a precise _id filter
          finalPipeline = [
            { $match: { _id: { $in: matchingIds } } },
            ...pipeline.slice(1),
          ];
          usedTwoPhase = true;
        }
        // If no docs matched, or not selective enough, keep original pipeline
      }
      // ─────────────────────────────────────────────────────────────────────

      let agg = col.aggregate(finalPipeline, { allowDiskUse: true });
      if (maxResults) agg = agg.limit(maxResults);

      const documents = await agg.toArray();

      return {
        documents,
        count: documents.length,
        explain: null,
        twoPhase: { used: usedTwoPhase, phase1Time, matchingCount },
      };
    } catch (error) {
      throw new Error(`MongoDB execution error: ${error.message}`);
    }
  }

  /**
   * Shape results: restore dots and flatten table alias objects.
   */
  formatResults(documents) {
    if (!Array.isArray(documents)) {
      return documents;
    }

    return documents.map(doc => this.formatDocument(doc));
  }

  formatDocument(doc) {
    if (!doc || typeof doc !== 'object') {
      return doc;
    }

    const result = {};
    Object.entries(doc).forEach(([key, value]) => {
      const restoredKey = key.replace(/@/g, '.');

      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const flattened = this.flattenIfSimple(value, restoredKey);
        if (flattened) {
          Object.assign(result, flattened);
          return;
        }
      }

      result[restoredKey] = value;
    });

    return result;
  }

  flattenIfSimple(value, prefix) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      return null;
    }

    const isSimple = entries.every(([, item]) =>
      item === null ||
      typeof item === 'string' ||
      typeof item === 'number' ||
      typeof item === 'boolean'
    );

    if (!isSimple) {
      return null;
    }

    const flattened = {};
    entries.forEach(([childKey, item]) => {
      flattened[`${prefix}.${childKey}`] = item;
    });

    return flattened;
  }

  /**
   * Get query statistics
   */
  getStats() {
    const avgTime = this.queryTimes.length > 0
      ? this.queryTimes.reduce((a, b) => a + b, 0) / this.queryTimes.length
      : 0;

    const maxTime = this.queryTimes.length > 0 ? Math.max(...this.queryTimes) : 0;
    const minTime = this.queryTimes.length > 0 ? Math.min(...this.queryTimes) : 0;

    return {
      totalQueries: this.queryCount,
      averageTime: avgTime.toFixed(2),
      maxTime,
      minTime,
      samples: this.queryTimes.slice(-10), // Last 10 query times
    };
  }

  /**
   * Normalize query (trim, remove redundant whitespace)
   */
  normalizeQuery(query) {
    return query
      .trim()
      .replace(/\s+/g, ' '); // Collapse all whitespace (incl. newlines/tabs)
  }

  /**
   * Validate query syntax without executing
   * Returns syntax errors or success
   */
  validate(query) {
    try {
      // Step 1: Normalize
      const normalizedQuery = this.normalizeQuery(query);

      // Step 2: Lex
      const lexer = new Lexer(normalizedQuery);
      const tokens = lexer.tokenize();

      // Check for lexical errors
      const lexErrors = tokens.filter(t => t.type === TokenType.ERROR);
      if (lexErrors.length > 0) {
        return {
          valid: false,
          stage: 'lexer',
          errors: lexErrors.map(t => ({
            type: 'LEXICAL_ERROR',
            message: `Unexpected character at position ${t.position}`,
            token: t.value,
          })),
        };
      }

      // Step 3: Parse
      const parser = new Parser();
      const ast = parser.parse(tokens);

      // Step 4: Translate (to validate table/field references)
      const translator = new QueryTranslator();
      const { collection, pipeline } = translator.translate(ast);

      return {
        valid: true,
        collection,
        pipelineStages: pipeline.length,
        message: 'Query is valid',
      };
    } catch (error) {
      return {
        valid: false,
        stage: 'parser',
        errors: [{
          type: 'SYNTAX_ERROR',
          message: error.message || String(error),
        }],
      };
    }
  }

  /**
   * Helper: Get available tables
   */
  getAvailableTables() {
    return Object.keys(AAQL_TABLES);
  }

  /**
   * Helper: Get table schema (field names and types)
   */
  getTableSchema(tableName) {
    const table = Object.values(AAQL_TABLES).find(t => t.name === tableName);

    if (!table) {
      return null;
    }

    return {
      table: table.name,
      fields: Object.entries(table.fields).map(([name, def]) => ({
        name,
        type: def.type,
        description: def.description,
        indexed: def.indexed || false,
      })),
      mongodb: table.mongodb,
    };
  }

  /**
   * Initialize indexes in MongoDB (should be called once)
   */
  async initializeIndexes() {
    if (!this.mongoClient) {
      throw new Error('MongoDB client not configured');
    }

    try {
      const db = this.mongoClient.db(this.dbName || undefined);
      const collection = db.collection(METADATA_COLLECTION);
      const paths = buildMetadataIndexSpecs();

      let created = 0;
      for (const path of paths) {
        try {
          await collection.createIndex({ [path]: 1 });
          created++;
        } catch (err) {
          // E.g. a path that traverses parallel arrays — skip, don't abort.
          console.warn(`⚠️ Index on ${path} skipped: ${err.message}`);
        }
      }

      console.log(`✅ Created ${created}/${paths.length} nested-path AAQL indexes on ${METADATA_COLLECTION}`);
    } catch (error) {
      console.error('❌ Index initialization error:', error.message);
      throw error;
    }
  }
}

module.exports = {
  QueryEngine,
  buildMetadataIndexSpecs,
  METADATA_COLLECTION,
};
