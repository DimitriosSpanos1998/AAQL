/**
 * REST API Integration Tests
 * 
 * Tests all 9 REST API endpoints with real queries and data
 */

const request = require('supertest');
const express = require('express');
const { MongoClient } = require('mongodb');
const { createRouter } = require('../routes');

// Mock MongoDB connection for tests
let testApp;
let mongoClient;
let testDb;

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/asyncapi_catalog_test';
const DB_NAME = 'asyncapi_catalog_test';

beforeAll(async () => {
  // Connect to test database
  mongoClient = new MongoClient(MONGO_URI);
  await mongoClient.connect();
  testDb = mongoClient.db(); // Use default database from connection string

  // Clear any existing test data from single collection
  await testDb.collection('asyncapi_metadata').deleteMany({});

  // Insert test data matching metadata document structure
  await testDb.collection('asyncapi_metadata').insertMany([
    {
      serviceId: 'svc1',
      Service: [
        {
          id: 'svc1',
          title: 'Test API',
          version: '1.0',
          description: 'Test service',
          Broker: [
            { serviceId: 'svc1', name: 'mqtt-broker', protocol: 'mqtt', host: 'localhost', port: 1883 }
          ],
          Channel: [
            {
              serviceId: 'svc1',
              name: 'user/created',
              hasPub: true,
              hasSub: false,
              Message: [
                {
                  serviceId: 'svc1',
                  channelName: 'user/created',
                  operation: 'publish',
                  name: 'UserCreatedEvent',
                  contentType: 'application/json'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      serviceId: 'svc2',
      Service: [
        {
          id: 'svc2',
          title: 'User API',
          version: '2.0',
          description: 'User management',
          Broker: [
            { serviceId: 'svc2', name: 'kafka-broker', protocol: 'kafka', host: 'localhost', port: 9092 }
          ],
          Channel: [
            {
              serviceId: 'svc2',
              name: 'user/updated',
              hasPub: false,
              hasSub: true,
              Message: [
                {
                  serviceId: 'svc2',
                  channelName: 'user/updated',
                  operation: 'subscribe',
                  name: 'UserUpdatedEvent',
                  contentType: 'application/json'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      serviceId: 'svc3',
      Service: [
        {
          id: 'svc3',
          title: 'Notification API',
          version: '1.5',
          description: 'Notification service',
          Broker: [
            { serviceId: 'svc3', name: 'amqp-broker', protocol: 'amqp', host: 'localhost', port: 5672 }
          ]
        }
      ]
    }
  ]);

  // Create express app for testing
  const router = createRouter(mongoClient);
  testApp = express();
  testApp.use(express.json());
  testApp.use(router); // Router includes /api prefix in route paths
});

afterAll(async () => {
  // Clean up test data from single collection
  await testDb.collection('asyncapi_metadata').deleteMany({});

  await mongoClient.close();
});

describe('API Integration Tests', () => {
  describe('GET / - API Documentation', () => {
    test('should return API documentation', async () => {
      const response = await request(testApp).get('/');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('service', 'AsyncAPI Query Language (AAQL) API');
      expect(response.body).toHaveProperty('version');
      expect(response.body).toHaveProperty('endpoints');
      expect(typeof response.body.endpoints).toBe('object');
    });

    test('should include all 9 endpoints', async () => {
      const response = await request(testApp).get('/');

      const endpoints = response.body.endpoints;

      expect(endpoints).toHaveProperty('POST /api/query');
      expect(endpoints).toHaveProperty('POST /api/query/batch');
      expect(endpoints).toHaveProperty('GET /api/tables');
      expect(endpoints).toHaveProperty('GET /api/table/:name');
      expect(endpoints).toHaveProperty('GET /api/descriptions');
      expect(endpoints).toHaveProperty('GET /api/validate');
      expect(endpoints).toHaveProperty('GET /api/stats');
      expect(endpoints).toHaveProperty('GET /api/metrics');
      expect(endpoints).toHaveProperty('POST /api/metrics/clear');
    });
  });

  describe('POST /api/query - Execute Query', () => {
    test('should execute simple SELECT query', async () => {
      const response = await request(testApp)
        .post('/api/query')
        .send({ query: 'SELECT * FROM Service' });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('data');
      expect(response.body.data).toHaveProperty('results');
      expect(response.body.data).toHaveProperty('count');
      expect(response.body.data).toHaveProperty('executionTime');
      expect(response.body.data.results).toBeInstanceOf(Array);
      expect(response.body.data.count).toBeGreaterThanOrEqual(2);
    });

    test('should execute query with WHERE clause', async () => {
      const response = await request(testApp)
        .post('/api/query')
        .send({ query: 'SELECT * FROM Service WHERE title = "Test API"' });

      expect(response.status).toBe(200);
      expect(response.body.data.count).toBeGreaterThanOrEqual(1);
      const hasSvc1 = response.body.data.results.some(result =>
        result.id === 'svc1' && result.title === 'Test API' && result.version === '1.0'
      );
      expect(hasSvc1).toBe(true);
    });

    test('should execute query with JOIN', async () => {
      const response = await request(testApp)
        .post('/api/query')
        .send({
          query: 'SELECT s.title, b.protocol FROM Service s JOIN Broker b ON s WHERE b.protocol = "mqtt"'
        });

      expect(response.status).toBe(200);
      expect(response.body.data.count).toBeGreaterThanOrEqual(1);
    });

    test('should handle LIKE operator', async () => {
      const response = await request(testApp)
        .post('/api/query')
        .send({ query: 'SELECT * FROM Service WHERE title LIKE "%API%"' });

      expect(response.status).toBe(200);
      expect(response.body.data.count).toBeGreaterThanOrEqual(2);
    });

    test('should handle ORDER BY', async () => {
      const response = await request(testApp)
        .post('/api/query')
        .send({ query: 'SELECT title, version FROM Service ORDER BY title ASC' });

      expect(response.status).toBe(200);
      expect(response.body.data.results).toBeInstanceOf(Array);

      // Verify ordering
      const titles = response.body.data.results.map(r => r.title);
      const sortedTitles = [...titles].sort();
      expect(titles).toEqual(sortedTitles);
    });

    test('should return 400 for invalid query', async () => {
      const response = await request(testApp)
        .post('/api/query')
        .send({ query: 'INVALID QUERY SYNTAX' });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
    });

    test('should return 400 for missing query parameter', async () => {
      const response = await request(testApp)
        .post('/api/query')
        .send({});

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
    });
  });

  describe('POST /api/query/batch - Batch Queries', () => {
    test('should execute multiple queries', async () => {
      const response = await request(testApp)
        .post('/api/query/batch')
        .send({
          queries: [
            { query: 'SELECT * FROM Service', label: 'services' },
            { query: 'SELECT * FROM Broker', label: 'brokers' },
            { query: 'SELECT * FROM Channel', label: 'channels' }
          ]
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('results');
      expect(response.body.results).toBeInstanceOf(Array);
      expect(response.body.results.length).toBeGreaterThan(0);

      // Verify each result has correct structure
      response.body.results.forEach(result => {
        expect(result).toHaveProperty('label');
        expect(result).toHaveProperty('success');

        if (result.success) {
          expect(result).toHaveProperty('results');
          expect(result).toHaveProperty('count');
        }
      });
    });

    test('should handle mix of valid and invalid queries', async () => {
      const response = await request(testApp)
        .post('/api/query/batch')
        .send({
          queries: [
            { query: 'SELECT * FROM Service', label: 'valid1' },
            { query: 'INVALID QUERY', label: 'invalid' },
            { query: 'SELECT * FROM Broker', label: 'valid2' }
          ]
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('success', false); // Has errors
      expect(response.body).toHaveProperty('successful');
      expect(response.body).toHaveProperty('failed');
      expect(response.body.successful).toBeGreaterThan(0);
      expect(response.body.failed).toBeGreaterThan(0);
    });
  });

  test('should reject more than 10 queries', async () => {
    const manyQueries = Array(11).fill(0).map((_, i) => ({
      query: 'SELECT * FROM Service',
      label: `query_${i}`
    }));

    const response = await request(testApp)
      .post('/api/query/batch')
      .send({ queries: manyQueries });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Maximum 10');
  });

  test('should return 400 for missing queries parameter', async () => {
    const response = await request(testApp)
      .post('/api/query/batch')
      .send({});

    expect(response.status).toBe(400);
  });

  test('should return 400 for non-array queries', async () => {
    const response = await request(testApp)
      .post('/api/query/batch')
      .send({ queries: 'not an array' });

    expect(response.status).toBe(400);
  });
});

describe('GET /api/validate - Validate Query', () => {
  test('should validate correct query', async () => {
    const response = await request(testApp)
      .get('/api/validate')
      .query({ query: 'SELECT * FROM Service WHERE title = "Test"' });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('success', true);
    expect(response.body).toHaveProperty('valid', true);
    expect(response.body).toHaveProperty('query');
  });

  test('should reject invalid query', async () => {
    const response = await request(testApp)
      .get('/api/validate')
      .query({ query: 'SELECT FROM WHERE' });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('valid', false);
    expect(response.body).toHaveProperty('errors');
    expect(response.body.errors).toBeInstanceOf(Array);
  });

  test('should provide detailed error for syntax error', async () => {
    const response = await request(testApp)
      .get('/api/validate')
      .query({ query: 'SELECT * FROM NonExistentTable' });

    expect(response.status).toBe(200);
    if (!response.body.valid) {
      expect(response.body).toHaveProperty('errors');
      expect(response.body.errors).toBeInstanceOf(Array);
    }
  });
});

describe('GET /api/tables - List Tables', () => {
  test('should return all 12 AAQL tables', async () => {
    const response = await request(testApp).get('/api/tables');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('success', true);
    expect(response.body).toHaveProperty('tables');
    expect(response.body.tables).toBeInstanceOf(Array);
    expect(response.body.tables).toHaveLength(12);

    // tables is already an array of strings (table names)
    expect(response.body.tables).toContain('Service');
    expect(response.body.tables).toContain('Broker');
    expect(response.body.tables).toContain('Channel');
    expect(response.body.tables).toContain('Message');
    expect(response.body.tables).toContain('MessageContent');
    expect(response.body.tables).toContain('SchemaDefinition');
    expect(response.body.tables).toContain('SchemaProperty');
    expect(response.body.tables).toContain('SchemaItem');
    expect(response.body.tables).toContain('Parameter');
    expect(response.body.tables).toContain('Tag');
    expect(response.body.tables).toContain('Security');
    expect(response.body.tables).toContain('SecurityScope');
  });

  test('should have count property', async () => {
    const response = await request(testApp).get('/api/tables');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('count', 12);
  });
});

describe('GET /api/tables/:tableName - Get Table Schema', () => {
  test('should return Service table schema', async () => {
    const response = await request(testApp).get('/api/table/Service');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('schema');
    expect(response.body.schema).toHaveProperty('table', 'Service');
    expect(response.body.schema).toHaveProperty('fields');
    expect(response.body.schema).toHaveProperty('mongodb');
    expect(response.body.schema.mongodb.collection).toBe('asyncapi_metadata');

    // Check fields is an array
    expect(Array.isArray(response.body.schema.fields)).toBe(true);

    // Check specific fields exist
    const fieldNames = response.body.schema.fields.map(f => f.name);
    expect(fieldNames).toContain('id');
    expect(fieldNames).toContain('title');
    expect(fieldNames).toContain('version');
  });

  test('should return Broker table schema', async () => {
    const response = await request(testApp).get('/api/table/Broker');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('schema');
    expect(response.body.schema.table).toBe('Broker');

    // Check fields is an array
    expect(Array.isArray(response.body.schema.fields)).toBe(true);

    // Check specific fields exist
    const fieldNames = response.body.schema.fields.map(f => f.name);
    expect(fieldNames).toContain('protocol');
    expect(fieldNames).toContain('host');
  });

  test('should return 404 for non-existent table', async () => {
    const response = await request(testApp).get('/api/table/NonExistent');

    expect(response.status).toBe(404);
    expect(response.body).toHaveProperty('error');
  });
});

describe('GET /api/descriptions - Field Descriptions', () => {
  test('should return all field descriptions', async () => {
    const response = await request(testApp).get('/api/descriptions');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('success', true);
    expect(response.body).toHaveProperty('tables');
    expect(response.body.tables).toBeInstanceOf(Array);

    // Should have descriptions for all 12 tables
    expect(response.body.totalTables).toBe(12);
    expect(response.body.tables).toHaveLength(12);
  });

  test('should return descriptions for specific table', async () => {
    const response = await request(testApp).get('/api/descriptions?table=Service');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('table', 'Service');
    expect(response.body).toHaveProperty('fields');
    expect(response.body.fields).toBeInstanceOf(Array);

    // Check specific field descriptions
    const titleField = response.body.fields.find(f => f.name === 'title');
    expect(titleField).toBeDefined();
    expect(titleField).toHaveProperty('type');
    expect(titleField).toHaveProperty('description');
  });

  test('should return 404 for non-existent table', async () => {
    const response = await request(testApp).get('/api/descriptions?table=NonExistent');

    expect(response.status).toBe(404);
  });
});

describe('GET /api/metrics - Query Metrics', () => {
  beforeEach(async () => {
    // Execute a few queries to generate metrics
    await request(testApp)
      .post('/api/query')
      .send({ query: 'SELECT * FROM Service' });

    await request(testApp)
      .post('/api/query')
      .send({ query: 'SELECT * FROM Broker WHERE protocol = "mqtt"' });
  });

  test('should return overall metrics', async () => {
    const response = await request(testApp).get('/api/metrics');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('success', true);
    expect(response.body).toHaveProperty('metrics');
    expect(response.body.metrics).toHaveProperty('summary');
    expect(response.body.metrics.summary).toHaveProperty('count');
    expect(response.body.metrics.summary).toHaveProperty('avgTime');
    expect(response.body.metrics.summary).toHaveProperty('minTime');
    expect(response.body.metrics.summary).toHaveProperty('maxTime');
  });

  test('should return by-collection metrics', async () => {
    const response = await request(testApp).get('/api/metrics');

    expect(response.body).toHaveProperty('success', true);
    expect(response.body.metrics).toHaveProperty('byCollection');
    expect(response.body.metrics.byCollection).toBeInstanceOf(Object);
  });

  test('should return recommendations', async () => {
    const response = await request(testApp).get('/api/metrics');

    expect(response.body).toHaveProperty('success', true);
    expect(response.body.metrics).toHaveProperty('recommendations');
    expect(response.body.metrics.recommendations).toBeInstanceOf(Array);
  });
});

describe('POST /api/metrics/clear - Clear Metrics', () => {
  beforeEach(async () => {
    // Generate some metrics
    await request(testApp)
      .post('/api/query')
      .send({ query: 'SELECT * FROM Service' });
  });

  test('should clear all metrics', async () => {
    const response = await request(testApp).post('/api/metrics/clear');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('message');
    expect(response.body.message).toContain('cleared');
  });

  test('should have zero metrics after clearing', async () => {
    await request(testApp).post('/api/metrics/clear');

    const metricsResponse = await request(testApp).get('/api/metrics');
    expect(metricsResponse.body.metrics.summary.count).toBe(0);
  });
});

describe('Error Handling', () => {
  test('should handle malformed JSON', async () => {
    const response = await request(testApp)
      .post('/api/query')
      .set('Content-Type', 'application/json')
      .send('{ invalid json }');

    expect(response.status).toBe(400);
  });

  test('should handle large query results gracefully', async () => {
    // This assumes there's enough data in the test database
    const response = await request(testApp)
      .post('/api/query')
      .send({ query: 'SELECT * FROM Service' });

    expect(response.status).toBe(200);
    expect(response.body.data).toBeInstanceOf(Object);
    expect(response.body.data.results).toBeInstanceOf(Array);
  });
});

describe('Content-Type Headers', () => {
  test('should return JSON for all endpoints', async () => {
    const response = await request(testApp).get('/');

    expect(response.headers['content-type']).toMatch(/application\/json/);
  });

  test('should accept JSON POST requests', async () => {
    const response = await request(testApp)
      .post('/api/query')
      .set('Content-Type', 'application/json')
      .send({ query: 'SELECT * FROM Service' });

    expect(response.status).toBe(200);
  });
});
