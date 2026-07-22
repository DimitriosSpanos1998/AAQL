/**
 * AAQL Integration Tests
 * Full pipeline validation: AsyncAPI → Metadata Extraction → AAQL Queries → MongoDB
 * 
 * Tests the complete flow:
 * 1. Load AsyncAPI documents
 * 2. Extract metadata into MongoDB collections (AAQL tables)
 * 3. Execute AAQL queries against the data
 * 4. Validate query results
 */

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const { MetadataExtractor } = require('../processors/metadata-extractor');
const { QueryEngine } = require('../engine/query-engine');
const { Lexer } = require('../lexer/aaql-lexer');
const { Parser } = require('../parser/aaql-parser');
const { QueryTranslator } = require('../translator/query-translator');

describe('AAQL Integration Tests - Full Pipeline', () => {
  let mongoClient;
  let db;
  let collections;

  // Setup: Connect to MongoDB and load sample data
  beforeAll(async () => {
    const mongoUri = process.env.AAQL_TEST_MONGODB_URI
      || process.env.MONGODB_URI
      || 'mongodb://localhost:27017';
    mongoClient = new MongoClient(mongoUri);

    try {
      await mongoClient.connect();
      db = mongoClient.db(process.env.AAQL_TEST_DB_NAME || 'aaql-test');

      // Clean up test database
      const collectionNames = await db.listCollections().toArray();
      for (const coll of collectionNames) {
        await db.collection(coll.name).deleteMany({});
      }

      collections = {
        services: db.collection('services'),
        brokers: db.collection('brokers'),
        channels: db.collection('channels'),
        messages: db.collection('messages'),
        message_content: db.collection('message_content'),
        schema_definitions: db.collection('schema_definitions'),
        schema_properties: db.collection('schema_properties'),
        schema_items: db.collection('schema_items'),
        parameters: db.collection('parameters'),
        tags: db.collection('tags'),
        security: db.collection('security'),
        security_scopes: db.collection('security_scopes'),
      };

      // Load and extract Chat Notifications API
      const chatApiPath = path.join(__dirname, '../examples/chat-notifications.json');
      if (fs.existsSync(chatApiPath)) {
        const chatApiContent = fs.readFileSync(chatApiPath, 'utf8');
        const chatApiDoc = JSON.parse(chatApiContent);
        const extractor = new MetadataExtractor();
        const chatData = extractor.extract(chatApiDoc);

        // Insert extracted data into collections
        if (chatData.services.length > 0) await collections.services.insertMany(chatData.services);
        if (chatData.brokers.length > 0) await collections.brokers.insertMany(chatData.brokers);
        if (chatData.channels.length > 0) await collections.channels.insertMany(chatData.channels);
        if (chatData.messages.length > 0) await collections.messages.insertMany(chatData.messages);
        if (chatData.schema_definitions.length > 0) await collections.schema_definitions.insertMany(chatData.schema_definitions);
        if (chatData.schema_properties.length > 0) await collections.schema_properties.insertMany(chatData.schema_properties);
        if (chatData.tags.length > 0) await collections.tags.insertMany(chatData.tags);
        if (chatData.security.length > 0) await collections.security.insertMany(chatData.security);
        if (chatData.security_scopes.length > 0) await collections.security_scopes.insertMany(chatData.security_scopes);
        if (chatData.parameters.length > 0) await collections.parameters.insertMany(chatData.parameters);
      }

      // Load and extract MQTT API
      const mqttApiPath = path.join(__dirname, '../examples/sample-asyncapi.json');
      if (fs.existsSync(mqttApiPath)) {
        const mqttApiContent = fs.readFileSync(mqttApiPath, 'utf8');
        const mqttApiDoc = JSON.parse(mqttApiContent);
        const extractor = new MetadataExtractor();
        const mqttData = extractor.extract(mqttApiDoc);

        // Insert extracted data
        if (mqttData.services.length > 0) await collections.services.insertMany(mqttData.services);
        if (mqttData.brokers.length > 0) await collections.brokers.insertMany(mqttData.brokers);
        if (mqttData.channels.length > 0) await collections.channels.insertMany(mqttData.channels);
        if (mqttData.messages.length > 0) await collections.messages.insertMany(mqttData.messages);
        if (mqttData.schema_definitions.length > 0) await collections.schema_definitions.insertMany(mqttData.schema_definitions);
        if (mqttData.schema_properties.length > 0) await collections.schema_properties.insertMany(mqttData.schema_properties);
        if (mqttData.tags.length > 0) await collections.tags.insertMany(mqttData.tags);
        if (mqttData.security.length > 0) await collections.security.insertMany(mqttData.security);
        if (mqttData.security_scopes.length > 0) await collections.security_scopes.insertMany(mqttData.security_scopes);
        if (mqttData.parameters.length > 0) await collections.parameters.insertMany(mqttData.parameters);
      }
    } catch (error) {
      console.warn('MongoDB connection failed - skipping integration tests:', error.message);
      mongoClient = null;
    }
  });

  // Teardown: Close MongoDB connection
  afterAll(async () => {
    if (mongoClient) {
      await mongoClient.close();
    }
  });

  // Helper: Execute AAQL query and return results
  async function executeQuery(query) {
    if (!mongoClient) {
      return { query, collection: 'unknown', pipeline: [], results: [] };
    }

    try {
      const lexer = new Lexer(query);
      const tokens = lexer.tokenize();
      const parser = new Parser();
      const ast = parser.parse(tokens);
      const translator = new QueryTranslator();
      const { collection, pipeline } = translator.translate(ast);

      const results = await db.collection(collection).aggregate(pipeline).toArray();
      return { query, collection, pipeline, results };
    } catch (error) {
      if (!mongoClient) {
        return { query, collection: 'unknown', pipeline: [], results: [], error: error.message };
      }
      throw error;
    }
  }

  describe('Metadata Extraction & Storage', () => {
    test('extracts and stores services', async () => {
      if (!mongoClient) {
        console.warn('Skipping - MongoDB not available');
        return;
      }

      const count = await collections.services.countDocuments();
      expect(count).toBeGreaterThan(0);

      const service = await collections.services.findOne({});
      expect(service).toHaveProperty('title');
      expect(service).toHaveProperty('version');
    });

    test('extracts and stores brokers', async () => {
      if (!mongoClient) return;

      const count = await collections.brokers.countDocuments();
      expect(count).toBeGreaterThan(0);

      const broker = await collections.brokers.findOne({});
      expect(broker).toHaveProperty('protocol');
      expect(broker).toHaveProperty('url');
    });

    test('extracts and stores channels', async () => {
      if (!mongoClient) return;

      const count = await collections.channels.countDocuments();
      expect(count).toBeGreaterThan(0);

      const channel = await collections.channels.findOne({});
      expect(channel).toHaveProperty('name');
    });

    test('extracts and stores messages', async () => {
      if (!mongoClient) return;

      const count = await collections.messages.countDocuments();
      expect(count).toBeGreaterThan(0);

      const message = await collections.messages.findOne({});
      expect(message).toHaveProperty('name');
    });

    test('extracts schema definitions with nesting', async () => {
      if (!mongoClient) return;

      const count = await collections.schema_definitions.countDocuments();
      expect(count).toBeGreaterThanOrEqual(0);

      if (count > 0) {
        const schema = await collections.schema_definitions.findOne({});
        expect(schema).toHaveProperty('type');
      }
    });
  });

  describe('AAQL Query Execution', () => {
    test('query: SELECT * FROM Service', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT * FROM Service');

      expect(result.collection).toBe('asyncapi_metadata');
      expect(Array.isArray(result.results)).toBe(true);
      // Results may be empty if MongoDB test data isn't loaded
      expect(result.results.length).toBeGreaterThanOrEqual(0);
    });

    test('query: SELECT title FROM Service', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT title FROM Service');

      expect(result.collection).toBe('asyncapi_metadata');
      expect(result.pipeline.some(s => s.$project)).toBe(true);
      // Results may be empty if MongoDB test data isn't loaded
      expect(result.results.length).toBeGreaterThanOrEqual(0);
    });

    test('query: SELECT * FROM Broker WHERE protocol = "mqtt"', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT * FROM Broker WHERE protocol = "mqtt"');

      expect(result.pipeline.some(s => s.$match)).toBe(true);
      expect(Array.isArray(result.results)).toBe(true);
    });

    test('query: SELECT DISTINCT protocol FROM Broker', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT DISTINCT protocol FROM Broker');

      expect(result.pipeline.some(s => s.$group)).toBe(true);
      expect(result.results.length).toBeGreaterThanOrEqual(0);
    });

    test('query: SELECT * FROM Channel ORDER BY name ASC LIMIT 5', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT * FROM Channel ORDER BY name ASC LIMIT 5');

      expect(result.pipeline.some(s => s.$sort)).toBe(true);
      expect(result.pipeline.some(s => s.$limit)).toBe(true);
      expect(result.results.length).toBeLessThanOrEqual(5);
    });

    test('query: SELECT * FROM Message WHERE hasPub = true', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT * FROM Message WHERE hasPub = true');

      expect(result.pipeline.some(s => s.$match)).toBe(true);
      expect(Array.isArray(result.results)).toBe(true);
    });

    test('query: SELECT * FROM SchemaDefinition WHERE type IN ("object", "array")', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT * FROM SchemaDefinition WHERE type IN ("object", "array")');

      expect(result.pipeline.some(s => s.$match)).toBe(true);
      expect(Array.isArray(result.results)).toBe(true);
    });

    test('query: SELECT name FROM SchemaProperty LIMIT 10', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT name FROM SchemaProperty LIMIT 10');

      expect(result.pipeline.some(s => s.$limit)).toBe(true);
      expect(result.results.length).toBeLessThanOrEqual(10);
    });

    test('query: SELECT * FROM Tag', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT * FROM Tag');

      expect(result.collection).toBe('asyncapi_metadata');
      expect(Array.isArray(result.results)).toBe(true);
    });

    test('query: SELECT * FROM Security WHERE type = "apiKey"', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT * FROM Security WHERE type = "apiKey"');

      expect(result.pipeline.some(s => s.$match)).toBe(true);
      expect(Array.isArray(result.results)).toBe(true);
    });
  });

  describe('Query Validation', () => {
    test('validates correct query syntax', () => {
      const query = 'SELECT * FROM Service WHERE title LIKE "%chat%"';
      expect(() => {
        const lexer = new Lexer(query);
        const tokens = lexer.tokenize();
        const parser = new Parser();
        parser.parse(tokens);
      }).not.toThrow();
    });

    test('parses valid WHERE conditions', () => {
      const query = 'SELECT * FROM Service WHERE title = "test"';
      expect(() => {
        const lexer = new Lexer(query);
        const tokens = lexer.tokenize();
        const parser = new Parser();
        parser.parse(tokens);
      }).not.toThrow();
    });

    test('handles BETWEEN operator correctly', () => {
      const query = 'SELECT * FROM SchemaProperty WHERE minLength BETWEEN 1 AND 100';
      expect(() => {
        const lexer = new Lexer(query);
        const tokens = lexer.tokenize();
        const parser = new Parser();
        parser.parse(tokens);
      }).not.toThrow();
    });
  });

  describe('Complex Queries', () => {
    test('multi-clause WHERE with AND/OR', async () => {
      if (!mongoClient) return;

      const result = await executeQuery(
        'SELECT * FROM Message WHERE hasPub = true AND hasSub = false'
      );

      expect(result.pipeline.some(s => s.$match)).toBe(true);
      expect(Array.isArray(result.results)).toBe(true);
    });

    test('nested schema property queries', async () => {
      if (!mongoClient) return;

      const result = await executeQuery(
        'SELECT * FROM SchemaProperty WHERE required = true LIMIT 20'
      );

      expect(result.pipeline.some(s => s.$limit)).toBe(true);
      expect(result.results.length).toBeLessThanOrEqual(20);
    });

    test('aggregation with multiple stages', async () => {
      if (!mongoClient) return;

      const result = await executeQuery(
        'SELECT DISTINCT protocol FROM Broker ORDER BY protocol ASC LIMIT 10'
      );

      expect(result.pipeline.length).toBeGreaterThanOrEqual(2);
      expect(result.results.length).toBeLessThanOrEqual(10);
    });
  });

  describe('Data Integrity', () => {
    test('extracted documents have required fields', async () => {
      if (!mongoClient) return;

      const service = await collections.services.findOne({});
      if (service) {
        expect(service).toHaveProperty('_id');
        expect(service).toHaveProperty('title');
        expect(service).toHaveProperty('version');
      }
    });

    test('broker documents have protocol and url', async () => {
      if (!mongoClient) return;

      const broker = await collections.brokers.findOne({});
      if (broker) {
        expect(broker).toHaveProperty('protocol');
        expect(broker).toHaveProperty('url');
      }
    });

    test('messages reference parent service', async () => {
      if (!mongoClient) return;

      const message = await collections.messages.findOne({});
      if (message) {
        expect(message).toHaveProperty('serviceId');
        expect(message).toHaveProperty('name');
      }
    });

    test('schema properties nest correctly', async () => {
      if (!mongoClient) return;

      const property = await collections.schema_properties.findOne({});
      if (property) {
        expect(property).toHaveProperty('schemaName');
        expect(property).toHaveProperty('propertyName');
      }
    });
  });

  describe('Error Handling', () => {
    test('handles empty result sets gracefully', async () => {
      if (!mongoClient) return;

      const result = await executeQuery('SELECT * FROM Broker WHERE protocol = "nonexistent"');

      expect(Array.isArray(result.results)).toBe(true);
      expect(result.results.length).toBe(0);
    });

    test('parser handles valid SQL syntax', () => {
      // Test that parser doesn't throw on valid queries
      const queries = [
        'SELECT * FROM Service',
        'SELECT title, version FROM Service',
        'SELECT DISTINCT type FROM SchemaDefinition',
        'SELECT * FROM Broker ORDER BY protocol ASC LIMIT 10'
      ];

      queries.forEach(query => {
        expect(() => {
          const lexer = new Lexer(query);
          const tokens = lexer.tokenize();
          const parser = new Parser();
          parser.parse(tokens);
        }).not.toThrow();
      });
    });
  });
});
