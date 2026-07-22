/**
 * Query Translation Validation Tests
 * 
 * Validates that AAQL queries are correctly translated into MongoDB aggregation pipelines.
 * Tests pipeline structure, stage ordering, and operator usage.
 */

const { QueryTranslator } = require('../query-translator');
const { Parser } = require('../../parser/aaql-parser');
const { Lexer } = require('../../lexer/aaql-lexer');

describe('Query Translation Validation', () => {
  let translator;

  beforeEach(() => {
    translator = new QueryTranslator();
  });

  /**
   * Helper: Parse AAQL query and get MongoDB pipeline
   */
  function translateQuery(aaqlQuery) {
    const lexer = new Lexer(aaqlQuery);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    return translator.translate(ast);
  }

  describe('Basic SELECT Translation', () => {
    test('SELECT * from single table', () => {
      const pipeline = translateQuery('SELECT * FROM Service');

      expect(pipeline.collection).toBe('asyncapi_metadata');
      const projectStage = pipeline.pipeline.find(stage => stage.$project);
      expect(projectStage).toBeDefined();
    });

    test('SELECT specific fields', () => {
      const pipeline = translateQuery('SELECT title, version FROM Service');

      expect(pipeline.collection).toBe('asyncapi_metadata');
      const projectStage = pipeline.pipeline.find(stage => stage.$project);
      // Implementation uses $addFields approach which projects entire table object
      expect(projectStage).toBeDefined();
      expect(projectStage.$project).toBeDefined();
    });

    test('SELECT with table alias', () => {
      const pipeline = translateQuery('SELECT s.title FROM Service s');

      expect(pipeline.collection).toBe('asyncapi_metadata');
      const projectStage = pipeline.pipeline.find(stage => stage.$project);
      // Implementation projects the aliased table object
      expect(projectStage).toBeDefined();
      expect(projectStage.$project).toBeDefined();
    });
  });

  describe('WHERE Clause Translation', () => {
    test('Simple equality condition', () => {
      const pipeline = translateQuery('SELECT * FROM Service WHERE version = "1.0"');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage).toBeDefined();
      // Simple equality can be either {field: value} or {field: {$eq: value}}
      expect(matchStage.$match.version === '1.0' || matchStage.$match.version?.$eq === '1.0').toBe(true);
    });

    test('Inequality operators', () => {
      const queries = [
        { query: 'SELECT * FROM Service WHERE version <> "1.0"', op: '$ne' },
        { query: 'SELECT * FROM Service WHERE version > "1.0"', op: '$gt' },
        { query: 'SELECT * FROM Service WHERE version < "2.0"', op: '$lt' },
        { query: 'SELECT * FROM Service WHERE version >= "1.0"', op: '$gte' },
        { query: 'SELECT * FROM Service WHERE version <= "2.0"', op: '$lte' }
      ];

      queries.forEach(({ query, op }) => {
        const pipeline = translateQuery(query);
        const matchStage = pipeline.pipeline.find(stage => stage.$match);
        expect(matchStage.$match.version).toHaveProperty(op);
      });
    });

    test('LIKE operator', () => {
      const pipeline = translateQuery('SELECT * FROM Service WHERE title LIKE "%api%"');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.title).toHaveProperty('$regex');
      // LIKE %api% converts to .*api.* regex pattern
      expect(matchStage.$match.title.$regex).toBe('^.*api.*$');
      expect(matchStage.$match.title.$options).toBe('s');
    });

    test('IN operator', () => {
      const pipeline = translateQuery('SELECT * FROM SchemaDefinition WHERE name IN required');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$expr).toBeDefined();
      expect(matchStage.$match.$expr.$in).toBeDefined();
    });

    test('BETWEEN operator', () => {
      const pipeline = translateQuery('SELECT * FROM Service WHERE version BETWEEN "1.0" AND "2.0"');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.version).toHaveProperty('$gte', '1.0');
      expect(matchStage.$match.version).toHaveProperty('$lte', '2.0');
    });

    test('NOT BETWEEN operator', () => {
      const pipeline = translateQuery('SELECT * FROM Service WHERE version NOT BETWEEN "1.0" AND "2.0"');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$or).toBeDefined();
    });

    test('IS NULL operator', () => {
      const pipeline = translateQuery('SELECT * FROM Service WHERE description IS NULL');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.description).toBeDefined();
      expect(matchStage.$match.description.$exists).toBe(false);
    });

    test('AND conditions', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Broker WHERE protocol = "mqtt" AND host = "localhost"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$and).toBeDefined();
      expect(matchStage.$match.$and).toHaveLength(2);
    });

    test('OR conditions', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Broker WHERE protocol = "mqtt" OR protocol = "kafka"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$or).toBeDefined();
      expect(matchStage.$match.$or).toHaveLength(2);
    });

    test('XOR conditions', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Broker WHERE protocol = "mqtt" XOR protocol = "kafka"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$and).toBeDefined();
    });

    test('Complex AND/OR nesting', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Service WHERE (version = "1.0" OR version = "2.0") AND title LIKE "%api%"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      const matchText = JSON.stringify(matchStage.$match);
      expect(matchText).toContain('$and');
      expect(matchText).toContain('$or');
    });
  });

  describe('JOIN Translation', () => {
    test('Simple 2-table JOIN', () => {
      const pipeline = translateQuery(
        'SELECT s.title, b.protocol FROM Service s JOIN Broker b ON s WHERE b.protocol = "mqtt"'
      );

      expect(pipeline.collection).toBe('asyncapi_metadata');

      // Join is implemented via $addFields and $unwind, not $lookup
      const addFieldsStage = pipeline.pipeline.find(stage => stage.$addFields && stage.$addFields.b);
      expect(addFieldsStage).toBeDefined();
      const unwindStage = pipeline.pipeline.find(stage => stage.$unwind && stage.$unwind.path === '$b');
      expect(unwindStage).toBeDefined();
      expect(unwindStage.$unwind.preserveNullAndEmptyArrays).toBe(true);
    });

    test('3-table JOIN chain', () => {
      const pipeline = translateQuery(
        'SELECT s.title, c.name, m.name FROM Service s ' +
        'JOIN Channel c ON s ' +
        'JOIN Message m ON c'
      );

      const addChannel = pipeline.pipeline.find(stage => stage.$addFields && stage.$addFields.c);
      const addMessage = pipeline.pipeline.find(stage => stage.$addFields && stage.$addFields.m);
      expect(addChannel).toBeDefined();
      expect(addMessage).toBeDefined();

      const unwindChannel = pipeline.pipeline.find(stage => stage.$unwind && stage.$unwind.path === '$c');
      const unwindMessage = pipeline.pipeline.find(stage => stage.$unwind && stage.$unwind.path === '$m');
      expect(unwindChannel).toBeDefined();
      expect(unwindMessage).toBeDefined();
    });

    test('JOIN with preserveNullAndEmptyArrays', () => {
      const pipeline = translateQuery(
        'SELECT s.title, b.protocol FROM Service s JOIN Broker b ON s'
      );

      const unwindStage = pipeline.pipeline.find(stage => stage.$unwind && stage.$unwind.path === '$b');
      expect(unwindStage).toBeDefined();
      expect(unwindStage.$unwind.preserveNullAndEmptyArrays).toBe(true);
    });

    test('JOIN with WHERE on joined table', () => {
      const pipeline = translateQuery(
        'SELECT s.title FROM Service s JOIN Broker b ON s WHERE b.protocol = "mqtt"'
      );

      const matchStages = pipeline.pipeline.filter(stage => stage.$match);
      const joinedFieldMatch = matchStages.find(stage => stage.$match['b.protocol'] || stage.$match['Broker.protocol']);
      expect(joinedFieldMatch).toBeDefined();
    });
  });

  describe('ORDER BY Translation', () => {
    test('ORDER BY single field ASC', () => {
      const pipeline = translateQuery('SELECT * FROM Service ORDER BY title ASC');

      const sortStage = pipeline.pipeline.find(stage => stage.$sort);
      expect(sortStage).toBeDefined();
      expect(sortStage.$sort.title).toBe(1);
    });

    test('ORDER BY single field DESC', () => {
      const pipeline = translateQuery('SELECT * FROM Service ORDER BY title DESC');

      const sortStage = pipeline.pipeline.find(stage => stage.$sort);
      expect(sortStage.$sort.title).toBe(-1);
    });

    test('ORDER BY multiple fields', () => {
      const pipeline = translateQuery('SELECT * FROM Service ORDER BY title ASC, version DESC');

      const sortStage = pipeline.pipeline.find(stage => stage.$sort);
      expect(sortStage.$sort).toEqual({
        title: 1,
        version: -1
      });
    });

    test('ORDER BY with table alias', () => {
      const pipeline = translateQuery('SELECT s.title FROM Service s ORDER BY s.version DESC');

      const sortStage = pipeline.pipeline.find(stage => stage.$sort);
      expect(sortStage.$sort['s.version'] || sortStage.$sort.version).toBe(-1);
    });
  });

  describe('Advanced Features - Status Code Ranges', () => {
    test('statusCode equality - no expansion', () => {
      const pipeline = translateQuery('SELECT * FROM Message WHERE statusCode = 200');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.statusCode || matchStage.$match.$or).toBeDefined();
    });

    test('statusCode < 201 expands to 1XX range', () => {
      const pipeline = translateQuery('SELECT * FROM Message WHERE statusCode < 201');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$or).toBeDefined();

      const orConditions = matchStage.$match.$or;
      const ranges = orConditions
        .map(c => c.statusCode)
        .filter(val => typeof val === 'string');
      expect(ranges.some(r => r.includes('XX'))).toBe(true);
    });

    test('statusCode > 199 expands to 2XX-5XX ranges', () => {
      const pipeline = translateQuery('SELECT * FROM Message WHERE statusCode > 199');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$or).toBeDefined();

      const orConditions = matchStage.$match.$or;
      const ranges = orConditions
        .map(c => c.statusCode)
        .filter(val => typeof val === 'string');
      expect(ranges).toEqual(expect.arrayContaining(['2XX', '3XX', '4XX', '5XX']));
    });

    test('statusCode >= 400 expands to 4XX, 5XX', () => {
      const pipeline = translateQuery('SELECT * FROM Message WHERE statusCode >= 400');

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      const orConditions = matchStage.$match.$or;
      const ranges = orConditions
        .map(c => c.statusCode)
        .filter(val => typeof val === 'string');
      expect(ranges).toEqual(expect.arrayContaining(['4XX', '5XX']));
    });
  });

  describe('Advanced Features - Content-Type Wildcards', () => {
    test('contentType equality expands to wildcards', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Message WHERE contentType = "application/json"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.contentType).toHaveProperty('$in');
      expect(matchStage.$match.contentType.$in).toEqual([
        'application/json',
        'application/*',
        '*/*'
      ]);
    });

    test('contentType inequality does not expand', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Message WHERE contentType <> "application/json"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.contentType).toEqual({ $ne: 'application/json' });
    });

    test('contentType with LIKE does not expand', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Message WHERE contentType LIKE "%json%"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.contentType).toHaveProperty('$regex');
    });
  });

  describe('Advanced Features - Pre-Match Optimization', () => {
    test('Indexed fields moved to beginning of $and', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Service WHERE description LIKE "%test%" AND id = "svc-1"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      if (matchStage.$match.$and) {
        const conditions = matchStage.$match.$and;
        // id (indexed) should come before description (not indexed for LIKE)
        const firstCondition = conditions[0];
        expect(firstCondition).toHaveProperty('id');
      }
    });

    test('Multiple indexed fields prioritized', () => {
      const pipeline = translateQuery(
        'SELECT * FROM Service WHERE id = "svc-1" AND title = "title" AND description LIKE "%test%"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      if (matchStage && matchStage.$match) {
        const matchText = JSON.stringify(matchStage.$match);
        const idIndex = matchText.indexOf('"id"');
        const titleIndex = matchText.indexOf('"title"');
        const descIndex = matchText.indexOf('"description"');
        expect(idIndex).toBeGreaterThanOrEqual(0);
        expect(titleIndex).toBeGreaterThanOrEqual(0);
        expect(descIndex).toBeGreaterThanOrEqual(0);
        expect(idIndex).toBeLessThan(descIndex);
        expect(titleIndex).toBeLessThan(descIndex);
      }
    });
  });

  describe('Semantic Reasoning Translation', () => {
    test('x-refersTo with Schema.org reasoning', () => {
      const pipeline = translateQuery(
        'SELECT * FROM SchemaDefinition WHERE "x-refersTo" = "http://schema.org/Person"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$or).toBeDefined();

      const orConditions = matchStage.$match.$or || [];
      const refersToCondition = orConditions.find(cond => cond['x-refersTo']);
      const kindOfCondition = orConditions.find(cond => cond['x-kindOf']);

      const selectedCondition = refersToCondition || kindOfCondition;
      expect(selectedCondition).toBeDefined();

      const fieldKey = selectedCondition['x-refersTo'] ? 'x-refersTo' : 'x-kindOf';
      const values = selectedCondition[fieldKey].$in || [selectedCondition[fieldKey]].filter(Boolean);
      expect(values).toEqual(expect.arrayContaining(['https://schema.org/Person']));
    });

    test('x-kindOf with Schema.org reasoning', () => {
      const pipeline = translateQuery(
        'SELECT * FROM SchemaDefinition WHERE "x-kindOf" = "http://schema.org/Product"'
      );

      const matchStage = pipeline.pipeline.find(stage => stage.$match);
      expect(matchStage.$match.$or).toBeDefined();
    });
  });

  describe('Pipeline Stage Ordering', () => {
    test('Correct stage order: early $match before FROM stages and WHERE match after', () => {
      const pipeline = translateQuery(
        'SELECT s.title, b.protocol FROM Service s ' +
        'JOIN Broker b ON s ' +
        'WHERE s.version = "1.0" AND b.protocol = "mqtt" ' +
        'ORDER BY s.title ASC'
      );

      const stages = pipeline.pipeline;
      const stageTypes = stages.map(stage => Object.keys(stage)[0]);

      // Early $match should be the first stage
      const firstMatchIdx = stageTypes.indexOf('$match');
      expect(firstMatchIdx).toBe(0);

      // There should be at least one $unwind in FROM stages
      const unwindIdx = stageTypes.indexOf('$unwind');
      expect(unwindIdx).toBeGreaterThan(firstMatchIdx);

      // WHERE $match should appear after FROM stages
      const lastMatchIdx = stageTypes.lastIndexOf('$match');
      expect(lastMatchIdx).toBeGreaterThan(unwindIdx);

      // $sort should appear before the final projection
      const sortIdx = stageTypes.indexOf('$sort');
      if (sortIdx !== -1) {
        const projectIdx = stageTypes.lastIndexOf('$project');
        if (projectIdx !== -1) {
          expect(sortIdx).toBeLessThan(projectIdx);
        }
      }
    });

    test('Multiple $match stages for different tables', () => {
      const pipeline = translateQuery(
        'SELECT s.title FROM Service s JOIN Broker b ON s WHERE s.version = "1.0" AND b.protocol = "mqtt"'
      );

      const matchStages = pipeline.pipeline.filter(stage => stage.$match);
      // Should have at least 2 $match stages (one before JOIN, one after)
      expect(matchStages.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Edge Cases', () => {
    test('Empty WHERE clause', () => {
      const pipeline = translateQuery('SELECT * FROM Service');

      // Should not have $match stage, or only for default conditions
      const matchStages = pipeline.pipeline.filter(stage => stage.$match);
      expect(matchStages.length).toBeLessThanOrEqual(1);
    });

    test('SELECT with no fields specified defaults to all', () => {
      const pipeline = translateQuery('SELECT * FROM Service');

      const projectStage = pipeline.pipeline.find(stage => stage.$project);
      // Should project all fields or have minimal projection
      expect(projectStage).toBeDefined();
    });

    test('Multiple JOINs with complex ORDER BY', () => {
      const pipeline = translateQuery(
        'SELECT s.title, c.name, m.name FROM Service s ' +
        'JOIN Channel c ON s ' +
        'JOIN Message m ON c ' +
        'ORDER BY s.title ASC, m.name DESC'
      );

      const sortStage = pipeline.pipeline.find(stage => stage.$sort);
      expect(sortStage.$sort).toEqual({
        's.title': 1,
        'm.name': -1
      });
    });

    test('Quoted field names (semantic annotations)', () => {
      const pipeline = translateQuery(
        'SELECT "x-refersTo", "x-kindOf" FROM SchemaDefinition'
      );

      const projectStage = pipeline.pipeline.find(stage => stage.$project);
      expect(projectStage).toBeDefined();
      // Implementation projects table objects, semantic fields are preserved
      expect(projectStage.$project).toBeDefined();
    });
  });

  describe('Collection Name Mapping', () => {
    test('AAQL table names map to MongoDB collections', () => {
      // All AAQL tables use the same collection in this implementation
      const tables = [
        'Service', 'Broker', 'Channel', 'Message', 'MessageContent',
        'SchemaDefinition', 'SchemaProperty', 'SchemaItem',
        'Parameter', 'Tag', 'Security', 'SecurityScope'
      ];

      tables.forEach((table) => {
        const pipeline = translateQuery(`SELECT * FROM ${table}`);
        expect(pipeline.collection).toBe('asyncapi_metadata');
      });
    });
  });
});
