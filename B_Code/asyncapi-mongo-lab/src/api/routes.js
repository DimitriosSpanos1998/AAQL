/**
 * AAQL REST API Routes
 * 
 * Endpoints:
 * POST   /insertDescription     - Insert AsyncAPI description
 * POST   /api/query              - Execute AAQL query
 * POST   /api/query/batch        - Execute multiple queries
 * GET    /api/tables             - List available tables
 * GET    /api/table/:name        - Get table schema
 * GET    /api/descriptions       - Get field descriptions
 * GET    /api/validate           - Validate query syntax
 * GET    /api/stats              - Get engine statistics
 * GET    /api/metrics            - Get performance metrics
 * GET    /description/:id        - Retrieve original AsyncAPI description
 * GET    /health                 - Health check
 */

const express = require('express');
const { QueryEngine } = require('../engine/query-engine');
const { MetadataExtractor } = require('../processors/metadata-extractor');
const { AAQL_TABLES } = require('../schema/aaql-tables');
const databaseConfig = require('../config/database');
const { metrics } = require('../utils/query-metrics');

/**
 * Shape a table's field definitions for API responses.
 */
function describeFields(tableObj) {
  return Object.entries(tableObj.fields).map(([name, def]) => ({
    name,
    type: def.type,
    description: def.description,
    indexed: def.indexed || false,
  }));
}

/**
 * Wrap a route handler so any uncaught error becomes a JSON error response.
 */
function handle(fn, errorStatus = 500) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      res.status(errorStatus).json({
        success: false,
        error: error.message || String(error),
      });
    }
  };
}

function createRouter(mongoClient, dbName) {
  const router = express.Router();
  const queryEngine = new QueryEngine(mongoClient, dbName);
  const metadataExtractor = new MetadataExtractor();

  /**
   * POST /api/query
   * Execute AAQL query
   * 
   * Request body:
   * {
   *   "query": "SELECT title FROM Service WHERE title LIKE '%mqtt%'",
   *   "options": { "maxResults": 100, "explain": false }
   * }
   */
  router.post('/api/query', async (req, res) => {
    try {
      const { query, options = {} } = req.body;

      if (!query) {
        return res.status(400).json({
          error: 'Missing query parameter',
          code: 'MISSING_QUERY',
        });
      }

      const result = await queryEngine.execute(query, options);

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        error: error.error || error.message,
        query: error.query,
        executionTime: error.executionTime,
        timestamp: error.timestamp,
      });
    }
  });

  /**
   * POST /insertDescription
   * Insert AsyncAPI description and extract metadata
   */
  router.post('/insertDescription', handle(async (req, res) => {
    const asyncApiDoc = req.body;

    if (!asyncApiDoc || typeof asyncApiDoc !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Request body must be a valid AsyncAPI document',
      });
    }

    const metadata = metadataExtractor.extract(asyncApiDoc);
    const metadataDocument = metadataExtractor.buildMetadataDocument(metadata);
    const serviceId = metadata.services?.[0]?.id;

    if (!serviceId) {
      return res.status(400).json({
        success: false,
        error: 'Failed to extract Service.id from AsyncAPI document',
      });
    }

    if (!metadataDocument) {
      return res.status(400).json({
        success: false,
        error: 'Failed to build metadata document for storage',
      });
    }

    // Use the same logical database name as the rest of the app
    // so that asyncapi_originals and asyncapi_metadata live together.
    const db = mongoClient.db(process.env.DB_NAME || 'asyncapi-lab');

    // Single collection: store only Service tree (no extra keys).
    await db.collection(databaseConfig.getCollectionName('metadata')).insertOne({
      Service: metadataDocument.Service,
    });

    await db.collection(databaseConfig.getCollectionName('original')).insertOne({
      serviceId,
      document: asyncApiDoc,
    });

    res.status(201).json({
      success: true,
      serviceId,
    });
  }, 400));

  /**
   * GET /api/tables
   * List all available AAQL tables
   */
  router.get('/api/tables', handle((req, res) => {
    const tables = queryEngine.getAvailableTables();

    res.json({
      success: true,
      tables,
      count: tables.length,
    });
  }));

  /**
   * GET /api/table/:name
   * Get schema for a specific table
   * 
   * Returns field definitions, types, and MongoDB collection info
   */
  router.get('/api/table/:name', handle((req, res) => {
    const { name } = req.params;
    const schema = queryEngine.getTableSchema(name);

    if (!schema) {
      return res.status(404).json({
        success: false,
        error: `Table not found: ${name}`,
        code: 'TABLE_NOT_FOUND',
      });
    }

    res.json({
      success: true,
      schema,
    });
  }));

  /**
   * GET /api/validate/:query
   * Validate query syntax without executing
   * 
   * Query parameter: ?query=SELECT title FROM Service
   */
  router.get('/api/validate', handle((req, res) => {
    const { query } = req.query;

    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'Missing query parameter',
      });
    }

    const validation = queryEngine.validate(query);

    res.json({
      success: true,
      ...validation,
      query,
    });
  }));

  /**
   * GET /api/stats
   * Get query execution statistics
   */
  router.get('/api/stats', handle((req, res) => {
    res.json({
      success: true,
      stats: queryEngine.getStats(),
    });
  }));

  /**
   * GET /description/:id
   * Retrieve original AsyncAPI description by Service.id
   */
  router.get('/description/:id', handle(async (req, res) => {
    const { id } = req.params;

    // Use the same explicit database name as the write side (POST /insertDescription)
    // so reads hit 'asyncapi-lab' and not the driver's default db.
    const db = mongoClient.db(process.env.DB_NAME || 'asyncapi-lab');
    const originalCollection = db.collection(databaseConfig.getCollectionName('original'));

    const record = await originalCollection.findOne({ serviceId: id });

    if (!record) {
      return res.status(404).json({
        success: false,
        error: `No AsyncAPI description found for id ${id}`,
      });
    }

    res.json({
      success: true,
      serviceId: id,
      document: record.document,
    });
  }));

  /**
   * GET /health
   * Health check endpoint
   */
  router.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'AAQL API',
      timestamp: new Date().toISOString(),
    });
  });

  /**
   * GET /api/metrics
   * Get detailed performance metrics
   */
  router.get('/api/metrics', handle((req, res) => {
    res.json({
      success: true,
      metrics: metrics.generateReport(),
    });
  }));

  /**
   * POST /api/metrics/clear
   * Clear all collected metrics
   */
  router.post('/api/metrics/clear', handle((req, res) => {
    metrics.clear();

    res.json({
      success: true,
      message: 'Metrics cleared successfully',
    });
  }));

  /**
   * GET /api/descriptions
   * Get field descriptions and documentation for all tables
   */
  router.get('/api/descriptions', handle((req, res) => {
    const { table } = req.query;

    // If specific table requested
    if (table) {
      const tableObj = Object.values(AAQL_TABLES).find(t => t.name === table);
      if (!tableObj) {
        return res.status(404).json({
          success: false,
          error: `Table not found: ${table}`,
        });
      }

      return res.json({
        success: true,
        table: tableObj.name,
        fields: describeFields(tableObj),
        collection: tableObj.mongodb.collection,
        indexes: tableObj.mongodb.indexes,
      });
    }

    // Return all tables' descriptions
    const descriptions = Object.values(AAQL_TABLES).map(tableObj => ({
      table: tableObj.name,
      collection: tableObj.mongodb.collection,
      fieldCount: Object.keys(tableObj.fields).length,
      indexCount: tableObj.mongodb.indexes?.length || 0,
      fields: describeFields(tableObj),
    }));

    res.json({
      success: true,
      tables: descriptions,
      totalTables: descriptions.length,
    });
  }));

  /**
   * POST /api/query/batch
   * Execute multiple queries in a single request
   * 
   * Request body:
   * {
   *   "queries": [
   *     { "query": "SELECT title FROM Service", "label": "all_services" },
   *     { "query": "SELECT name FROM Channel WHERE hasPub = true", "label": "pub_channels" }
   *   ],
   *   "options": { "maxResults": 100 }
   * }
   */
  router.post('/api/query/batch', handle(async (req, res) => {
    const { queries, options = {} } = req.body;

    if (!queries || !Array.isArray(queries) || queries.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Missing or invalid queries array',
      });
    }

    if (queries.length > 10) {
      return res.status(400).json({
        success: false,
        error: 'Maximum 10 queries allowed per batch request',
      });
    }

    const results = [];
    const errors = [];

    // Execute queries sequentially (could be parallelized if needed)
    for (const queryItem of queries) {
      try {
        const result = await queryEngine.execute(queryItem.query, options);
        results.push({
          label: queryItem.label || `query_${results.length + 1}`,
          success: true,
          ...result,
        });
      } catch (error) {
        errors.push({
          label: queryItem.label || `query_${results.length + errors.length + 1}`,
          success: false,
          error: error.error || error.message,
          query: error.query || queryItem.query,
        });
      }
    }

    res.json({
      success: errors.length === 0,
      total: queries.length,
      successful: results.length,
      failed: errors.length,
      results,
      errors: errors.length > 0 ? errors : undefined,
    });
  }));

  /**
   * GET /
   * Welcome endpoint with API documentation
   */
  router.get('/', (req, res) => {
    res.json({
      service: 'AsyncAPI Query Language (AAQL) API',
      version: '1.0.0',
      description: 'SQL-like query language for AsyncAPI documents with MongoDB backend',
      endpoints: {
        'POST /insertDescription': 'Insert AsyncAPI description',
        'POST /api/query': 'Execute single AAQL query',
        'POST /api/query/batch': 'Execute multiple queries in one request',
        'GET /api/tables': 'List all available AAQL tables',
        'GET /api/table/:name': 'Get detailed schema for a specific table',
        'GET /api/descriptions': 'Get field descriptions and documentation',
        'GET /api/validate': 'Validate query syntax without executing',
        'GET /api/stats': 'Get query execution statistics',
        'GET /api/metrics': 'Get detailed performance metrics',
        'POST /api/metrics/clear': 'Clear collected performance metrics',
        'GET /description/:id': 'Get original AsyncAPI description by id',
        'GET /health': 'Health check endpoint',
      },
      features: [
        'SQL-like syntax for AsyncAPI queries',
        'Semantic reasoning with Schema.org ontology',
        'Status code range expansion (1XX-5XX)',
        'Content-Type wildcard expansion',
        'Pre-match query optimization',
        'Comprehensive indexing strategy',
        'Real-time performance metrics',
      ],
      examples: {
        simple: 'SELECT title, version FROM Service',
        filter: 'SELECT * FROM Channel WHERE protocol = "mqtt"',
        join: 'SELECT s.title, m.name FROM Service s JOIN Message m ON s',
        semantic: 'SELECT * FROM SchemaDefinition WHERE x-kindOf = "https://schema.org/Person"',
      },
      documentation: 'https://github.com/DimitriosSpanos1998/My_version',
    });
  });

  return router;
}

module.exports = {
  createRouter,
};
