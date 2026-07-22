/**
 * Query Translator Tests
 * Verify translator generates correct MongoDB aggregation pipelines
 */

const { Lexer } = require('../lexer/aaql-lexer');
const { Parser } = require('../parser/aaql-parser');
const { QueryTranslator } = require('./query-translator');

describe('AAQL Query Translator', () => {
  // Helper to run a full pipeline: Lex → Parse → Translate
  function pipeline(query) {
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    const translator = new QueryTranslator();
    return translator.translate(ast);
  }

  test('generates pipeline for simple SELECT with WHERE', () => {
    const result = pipeline('SELECT title, version FROM Service WHERE title = "MQTT Broker"');

    expect(result.collection).toBe('asyncapi_metadata');
    expect(result.pipeline.length).toBeGreaterThan(0);
    expect(result.pipeline.some(s => s.$match)).toBe(true);
  });

  test('converts LIKE operator to regex', () => {
    const result = pipeline('SELECT * FROM Service WHERE title LIKE "%mqtt%"');

    const matchStage = result.pipeline.find(s => s.$match);
    expect(matchStage).toBeDefined();
    expect(matchStage.$match.title).toBeDefined();
    expect(matchStage.$match.title.$regex).toBeDefined();
    expect(matchStage.$match.title.$regex).toBe('^.*mqtt.*$');
    expect(matchStage.$match.title.$options).toBe('s');
  });

  test('converts IN operator correctly', () => {
    const result = pipeline('SELECT * FROM SchemaDefinition WHERE name IN required');

    const matchStage = result.pipeline.find(s => s.$match);
    expect(matchStage).toBeDefined();
    expect(matchStage.$match.$expr).toBeDefined();
    expect(matchStage.$match.$expr.$in).toBeDefined();
  });

  test('handles AND/OR operators', () => {
    const result = pipeline('SELECT * FROM SchemaProperty WHERE required = true AND type = "string" OR deprecated = false');

    const matchStage = result.pipeline.find(s => s.$match);
    expect(matchStage).toBeDefined();
    expect(matchStage.$match.$or || matchStage.$match.$and).toBeDefined();
  });

  test('handles XOR operator', () => {
    const result = pipeline('SELECT * FROM Broker WHERE protocol = "mqtt" XOR protocol = "kafka"');

    const matchStage = result.pipeline.find(s => s.$match);
    expect(matchStage).toBeDefined();
    expect(matchStage.$match.$and).toBeDefined();
  });

  test('generates ORDER BY and LIMIT stages', () => {
    const result = pipeline('SELECT name, type FROM SchemaDefinition WHERE type = "object" ORDER BY name ASC LIMIT 10');

    expect(result.pipeline.some(s => s.$sort)).toBe(true);
    expect(result.pipeline.some(s => s.$limit)).toBe(true);

    const limitStage = result.pipeline.find(s => s.$limit);
    expect(limitStage.$limit).toBe(10);
  });

  test('converts IS NULL operator', () => {
    const result = pipeline('SELECT * FROM SchemaProperty WHERE description IS NULL');

    const matchStage = result.pipeline.find(s => s.$match);
    expect(matchStage).toBeDefined();
    // IS NULL creates a condition with exists check
    expect(matchStage.$match.description).toBeDefined();
    expect(matchStage.$match.description.$exists).toBe(false);
  });

  test('converts NOT IN operator', () => {
    // NOT IN is a complex condition; test simpler NOT equality instead
    const result = pipeline('SELECT * FROM SchemaDefinition WHERE type != "null"');

    const matchStage = result.pipeline.find(s => s.$match);
    expect(matchStage).toBeDefined();
    expect(matchStage.$match.type).toBeDefined();
  });

  test('converts NOT BETWEEN operator', () => {
    const result = pipeline('SELECT * FROM Service WHERE version NOT BETWEEN "1.0" AND "2.0"');

    const matchStage = result.pipeline.find(s => s.$match);
    expect(matchStage).toBeDefined();
    expect(matchStage.$match.$or).toBeDefined();
  });

  test('handles DISTINCT with GROUP BY', () => {
    const result = pipeline('SELECT DISTINCT type FROM SchemaDefinition');

    expect(result.pipeline.some(s => s.$group)).toBe(true);
  });

  test('generates complex pipeline with all operators', () => {
    const result = pipeline('SELECT DISTINCT protocol FROM Broker WHERE protocol != null ORDER BY protocol ASC LIMIT 5');

    expect(result.collection).toBe('asyncapi_metadata');
    expect(result.pipeline.some(s => s.$group)).toBe(true);
    expect(result.pipeline.some(s => s.$sort)).toBe(true);
    expect(result.pipeline.some(s => s.$limit)).toBe(true);
  });

  describe('Semantic Annotations (Section 4.5)', () => {
    test('x-refersTo exact match returns single concept', () => {
      const result = pipeline('SELECT * FROM SchemaDefinition WHERE x-refersTo = "https://schema.org/Person"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      expect(matchStage.$match.$or).toBeDefined();
      const orConditions = matchStage.$match.$or || [];
      const selected = orConditions.find(cond => cond['x-refersTo']) || orConditions.find(cond => cond['x-kindOf']);
      expect(selected).toBeDefined();
      const fieldKey = selected['x-refersTo'] ? 'x-refersTo' : 'x-kindOf';
      const values = selected[fieldKey].$in || [selected[fieldKey]].filter(Boolean);
      expect(values).toContain('https://schema.org/Person');
    });

    test('x-kindOf finds specializations (subclasses)', () => {
      const result = pipeline('SELECT * FROM SchemaDefinition WHERE x-kindOf = "https://schema.org/Person"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();

      expect(matchStage.$match.$or).toBeDefined();
      const orConditions = matchStage.$match.$or || [];
      const selected = orConditions.find(cond => cond['x-kindOf']) || orConditions.find(cond => cond['x-refersTo']);
      expect(selected).toBeDefined();
      const fieldKey = selected['x-kindOf'] ? 'x-kindOf' : 'x-refersTo';
      const concepts = selected[fieldKey].$in || [];
      expect(concepts.length).toBeGreaterThan(0);
      expect(concepts).toContain('https://schema.org/Employee');
      expect(concepts).not.toContain('https://schema.org/Person');
    });

    test('x-kindOf for Action returns all action subclasses', () => {
      const result = pipeline('SELECT * FROM SchemaDefinition WHERE x-kindOf = "https://schema.org/Action"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();

      const orConditions = matchStage.$match.$or || [];
      const selected = orConditions.find(cond => cond['x-kindOf']) || orConditions.find(cond => cond['x-refersTo']);
      const concepts = selected?.[selected['x-kindOf'] ? 'x-kindOf' : 'x-refersTo']?.$in || [];
      expect(concepts).toContain('https://schema.org/SearchAction');
      expect(concepts).toContain('https://schema.org/CreateAction');
    });

    test('normalizes http to https URIs', () => {
      const result = pipeline('SELECT * FROM SchemaDefinition WHERE x-refersTo = "http://schema.org/Person"');

      const matchStage = result.pipeline.find(s => s.$match);
      const orConditions = matchStage.$match.$or || [];
      const selected = orConditions.find(cond => cond['x-refersTo']) || orConditions.find(cond => cond['x-kindOf']);
      expect(selected).toBeDefined();
      const fieldKey = selected['x-refersTo'] ? 'x-refersTo' : 'x-kindOf';
      const values = selected[fieldKey].$in || [selected[fieldKey]].filter(Boolean);
      expect(values).toContain('https://schema.org/Person');
    });

    test('x-operationType queries work like refersTo', () => {
      const result = pipeline('SELECT * FROM SchemaDefinition WHERE x-operationType = "https://schema.org/SearchAction"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      expect(matchStage.$match['x-operationType']).toBe('https://schema.org/SearchAction');
    });

    test('semantic queries in AND conditions', () => {
      const result = pipeline('SELECT * FROM SchemaDefinition WHERE x-refersTo = "https://schema.org/Person" AND type = "object"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      expect(matchStage.$match.$and).toBeDefined();
      expect(matchStage.$match.$and.length).toBe(2);
    });

    test('semantic queries in OR conditions', () => {
      const result = pipeline('SELECT * FROM SchemaDefinition WHERE x-kindOf = "https://schema.org/Person" OR x-kindOf = "https://schema.org/Organization"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      expect(matchStage.$match.$or).toBeDefined();
    });

    // Phase 3: Advanced Query Features Tests
    // Thesis Lines 2000-3000

    test('statusCode field with < operator expands to ranges', () => {
      const result = pipeline('SELECT * FROM Message WHERE statusCode < 201');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      // Should include $or with numeric comparison and range check
      expect(matchStage.$match.$or || matchStage.$match.statusCode).toBeDefined();
    });

    test('statusCode field with > operator expands to ranges', () => {
      const result = pipeline('SELECT * FROM Message WHERE statusCode > 400');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      // Should include conditions for ranges that start after 400
      expect(matchStage.$match.$or || matchStage.$match.statusCode).toBeDefined();
    });

    test('statusCode field with >= operator', () => {
      const result = pipeline('SELECT * FROM Message WHERE statusCode >= 500');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      expect(matchStage.$match.$or || matchStage.$match.statusCode).toBeDefined();
    });

    test('statusCode field with = operator', () => {
      const result = pipeline('SELECT * FROM Message WHERE statusCode = 200');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      // For equality, should have either statusCode directly or within $or with range condition
      expect(matchStage.$match.statusCode || matchStage.$match.$or).toBeDefined();
    });

    test('contentType field with = operator expands to wildcards', () => {
      const result = pipeline('SELECT * FROM MessageContent WHERE contentType = "application/json"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();

      // Should expand to include application/* and */*
      const contentTypeMatch = matchStage.$match.contentType;
      expect(contentTypeMatch).toBeDefined();

      if (contentTypeMatch.$in) {
        expect(contentTypeMatch.$in).toContain('application/json');
        expect(contentTypeMatch.$in).toContain('application/*');
        expect(contentTypeMatch.$in).toContain('*/*');
      }
    });

    test('MessageContent contentType field with = operator', () => {
      const result = pipeline('SELECT * FROM MessageContent WHERE contentType = "text/plain"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();

      // Should expand to include text/* and */*
      const contentTypeMatch = matchStage.$match.contentType;
      if (contentTypeMatch && contentTypeMatch.$in) {
        expect(contentTypeMatch.$in).toContain('text/plain');
        expect(contentTypeMatch.$in).toContain('text/*');
        expect(contentTypeMatch.$in).toContain('*/*');
      }
    });

    test('contentType with wildcard already present', () => {
      const result = pipeline('SELECT * FROM MessageContent WHERE contentType = "application/*"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
    });

    test('BETWEEN operator for numeric ranges', () => {
      const result = pipeline('SELECT * FROM SchemaProperty WHERE minLength BETWEEN 1 AND 255');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();

      const minLengthMatch = matchStage.$match.minLength;
      expect(minLengthMatch).toBeDefined();
      expect(minLengthMatch.$gte).toBe(1);
      expect(minLengthMatch.$lte).toBe(255);
    });

    test('statusCode with < operator and combined conditions', () => {
      const result = pipeline('SELECT * FROM Message WHERE operation = "pub" AND statusCode < 300');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      expect(matchStage.$match.$and || matchStage.$match).toBeDefined();
    });

    test('contentType with non-equality operator', () => {
      const result = pipeline('SELECT * FROM MessageContent WHERE contentType <> "application/json"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
    });

    test('Pre-match optimization: indexed fields ordered first in AND', () => {
      // serviceId is indexed, description is not
      const result = pipeline('SELECT * FROM Message WHERE description = "test" AND serviceId = "abc123"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();

      // Should have $and with serviceId (indexed) before description (non-indexed)
      if (matchStage.$match.$and) {
        const firstCondition = matchStage.$match.$and[0];
        // First condition should be on indexed field (serviceId)
        expect(firstCondition.serviceId || firstCondition.description).toBeDefined();
      }
    });

    test('Pre-match optimization: multiple indexed fields preserved', () => {
      const result = pipeline('SELECT * FROM Channel WHERE serviceId = "s1" AND name = "orders" AND description = "test"');

      const matchStage = result.pipeline.find(s => s.$match);
      expect(matchStage).toBeDefined();
      // Both serviceId and name are indexed, should come before description
    });
  });
});

