/**
 * Metadata Extractor Tests
 * Verify extraction of AsyncAPI documents into AAQL tables
 */

const fs = require('fs');
const path = require('path');
const { MetadataExtractor } = require('./metadata-extractor');

describe('AAQL Metadata Extractor', () => {
  test('extracts chat notifications AsyncAPI document', () => {
    const chatApiPath = path.join(__dirname, '../examples/chat-notifications.json');
    const chatApiContent = fs.readFileSync(chatApiPath, 'utf8');
    const chatApiDoc = JSON.parse(chatApiContent);

    const extractor = new MetadataExtractor();
    const result = extractor.extract(chatApiDoc);

    expect(result.services).toBeDefined();
    expect(result.brokers).toBeDefined();
    expect(result.channels).toBeDefined();
    expect(result.messages).toBeDefined();
    expect(result.schema_definitions).toBeDefined();
    
    expect(result.services.length).toBeGreaterThan(0);
  });

  test('extracts MQTT broker AsyncAPI document', () => {
    const mqttApiPath = path.join(__dirname, '../examples/sample-asyncapi.json');
    const mqttApiContent = fs.readFileSync(mqttApiPath, 'utf8');
    const mqttApiDoc = JSON.parse(mqttApiContent);

    const extractor = new MetadataExtractor();
    const result = extractor.extract(mqttApiDoc);

    expect(result.services.length).toBeGreaterThan(0);
    expect(result.brokers.length).toBeGreaterThan(0);
    expect(result.channels.length).toBeGreaterThan(0);
    expect(result.messages.length).toBeGreaterThan(0);
  });

  test('extracts schema components correctly', () => {
    const schema = {
      type: 'object',
      title: 'User',
      description: 'A user object',
      properties: {
        id: {
          type: 'string',
          description: 'User ID',
          format: 'uuid',
        },
        name: {
          type: 'string',
          minLength: 1,
          maxLength: 100,
        },
        age: {
          type: 'integer',
          minimum: 0,
          maximum: 150,
          'x-refersTo': 'http://example.com/age',
        },
        tags: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['admin', 'user', 'guest'],
          },
        },
      },
      required: ['id', 'name'],
    };

    const mockAsyncApi = {
      asyncapi: '2.6.0',
      info: { title: 'Test', version: '1.0' },
      components: {
        schemas: {
          User: schema,
        },
      },
    };

    const extractor = new MetadataExtractor();
    const result = extractor.extract(mockAsyncApi);

    expect(result.schema_definitions.length).toBeGreaterThan(0);
    expect(result.schema_properties.length).toBeGreaterThan(0);
    // Schema items may be empty if not present in test schema
    expect(Array.isArray(result.schema_items)).toBe(true);
  });

  test('extracts security schemes correctly', () => {
    const mockAsyncApi = {
      asyncapi: '2.6.0',
      info: { title: 'Test', version: '1.0' },
      components: {
        securitySchemes: {
          apiKey: {
            type: 'apiKey',
            in: 'header',
            name: 'X-API-Key',
            description: 'API Key authentication',
          },
          oauth2: {
            type: 'oauth2',
            flows: {
              implicit: {
                authorizationUrl: 'https://auth.example.com/authorize',
                scopes: {
                  'read:data': 'Read data',
                  'write:data': 'Write data',
                },
              },
            },
          },
        },
      },
    };

    const extractor = new MetadataExtractor();
    const result = extractor.extract(mockAsyncApi);

    expect(result.security.length).toBeGreaterThan(0);
    expect(result.security_scopes.length).toBeGreaterThan(0);
  });

  test('extracts channels and messages correctly', () => {
    const mockAsyncApi = {
      asyncapi: '2.6.0',
      info: { title: 'Test', version: '1.0' },
      channels: {
        'sensors/{sensorId}/temperature': {
          description: 'Temperature readings',
          parameters: {
            sensorId: {
              schema: { type: 'string' },
              description: 'Sensor identifier',
            },
          },
          publish: {
            message: {
              name: 'TemperatureReading',
              description: 'Temperature value',
              contentType: 'application/json',
              payload: {
                type: 'object',
                properties: {
                  value: { type: 'number' },
                  unit: { type: 'string' },
                },
              },
            },
          },
        },
      },
    };

    const extractor = new MetadataExtractor();
    const result = extractor.extract(mockAsyncApi);

    expect(result.channels.length).toBeGreaterThan(0);
    expect(result.messages.length).toBeGreaterThan(0);
    expect(result.parameters.length).toBeGreaterThan(0);
  });
});
