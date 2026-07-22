#!/usr/bin/env node

/**
 * AAQL REST API Server
 * 
 * Starts an Express.js server exposing AAQL query capabilities
 * via REST endpoints.
 */

require('dotenv').config();
const express = require('express');
const { MongoClient } = require('mongodb');
const path = require('path');

const { createRouter } = require('./api/routes');
const { QueryEngine } = require('./engine/query-engine');
const { MetadataExtractor } = require('./processors/metadata-extractor');

class AAQLServer {
  constructor() {
    this.app = express();
    this.mongoClient = null;
    this.queryEngine = null;
    this.metadataExtractor = new MetadataExtractor();
  }

  /**
   * Initialize express middleware
   */
  setupMiddleware() {
    // Body parser
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ limit: '10mb', extended: true }));

    // CORS headers
    this.app.use((req, res, next) => {
      res.header('Access-Control-Allow-Origin', '*');
      res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
      }
      next();
    });

    // Request logging
    this.app.use((req, res, next) => {
      const start = Date.now();
      res.on('finish', () => {
        const duration = Date.now() - start;
        console.log(`[${new Date().toISOString()}] ${req.method} ${req.path} - ${res.statusCode} (${duration}ms)`);
      });
      next();
    });
  }

  /**
   * Setup routes
   */
  setupRoutes() {
    const router = createRouter(this.mongoClient, this.dbName);
    this.app.use(router);

    // 404 handler
    this.app.use((req, res) => {
      res.status(404).json({
        error: 'Not found',
        path: req.path,
        availableEndpoints: {
          'GET /': 'API information',
          'POST /insertDescription': 'Insert AsyncAPI description',
          'POST /api/query': 'Execute AAQL query',
          'GET /api/tables': 'List tables',
          'GET /api/table/:name': 'Get table schema',
          'GET /api/validate': 'Validate query',
          'GET /api/stats': 'Get statistics',
          'GET /description/:id': 'Get original AsyncAPI description',
          'GET /health': 'Health check',
        },
      });
    });

    // Error handler
    this.app.use((err, req, res, next) => {
      console.error('❌ Server error:', err);
      res.status(500).json({
        error: 'Internal server error',
        message: process.env.NODE_ENV === 'development' ? err.message : 'An error occurred',
      });
    });
  }

  /**
   * Connect to MongoDB
   */
  async connectMongoDB() {
    try {
      const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017';
      this.dbName = process.env.DB_NAME || 'asyncapi-lab';

      this.mongoClient = new MongoClient(mongoUri);

      await this.mongoClient.connect();
      console.log(`✅ Connected to MongoDB: ${this.dbName}`);

      // Initialize query engine (uses same dbName for queries)
      this.queryEngine = new QueryEngine(this.mongoClient, this.dbName);

      // Initialize indexes
      try {
        await this.queryEngine.initializeIndexes();
      } catch (error) {
        console.warn('⚠️ Index initialization skipped:', error.message);
      }

      return true;
    } catch (error) {
      console.error('❌ MongoDB connection failed:', error.message);
      throw error;
    }
  }

  /**
   * Load sample AsyncAPI data into database
   */
  async loadSampleData() {
    try {
      const fs = require('fs-extra');
      const db = this.mongoClient.db(this.dbName || process.env.DB_NAME || 'asyncapi-lab');

      const examplesDir = path.join(__dirname, 'examples');
      const files = await fs.readdir(examplesDir);
      const asyncApiFiles = files.filter(f => f.endsWith('.json') || f.endsWith('.yaml'));

      let loadedCount = 0;

      for (const file of asyncApiFiles) {
        try {
          const filePath = path.join(examplesDir, file);
          const content = await fs.readFile(filePath, 'utf8');

          let asyncApiDoc;
          if (file.endsWith('.yaml')) {
            const yaml = require('yaml');
            asyncApiDoc = yaml.parse(content);
          } else {
            asyncApiDoc = JSON.parse(content);
          }

          // Extract metadata and build single-document nested structure
          const metadata = this.metadataExtractor.extract(asyncApiDoc);
          const metadataDocument = this.metadataExtractor.buildMetadataDocument(metadata);

          // Single collection: one document per AsyncAPI with nested Service/Broker/Channel/Message etc.
          // AAQL joins run inside this collection via $unwind/$addFields.
          if (metadataDocument) {
            const metadataCollectionName = process.env.METADATA_COLLECTION_NAME || 'asyncapi_metadata';
            const metaCol = db.collection(metadataCollectionName);
            try {
              await metaCol.insertOne({
                Service: metadataDocument.Service,
              });
            } catch (err) {
              // Ignore duplicate-key errors when re-seeding; surface anything else
              if (!String(err.message).includes('E11000')) throw err;
            }
          }

          loadedCount++;
        } catch (error) {
          console.warn(`  ⚠️ Could not load ${file}:`, error.message);
        }
      }

      if (loadedCount > 0) {
        console.log(`✅ Loaded sample data from ${loadedCount} AsyncAPI file(s)`);
      }
    } catch (error) {
      console.warn('⚠️ Sample data loading skipped:', error.message);
    }
  }

  /**
   * Start the server
   */
  async start(port = 3000) {
    try {
      // Setup middleware
      this.setupMiddleware();

      // Connect to MongoDB
      await this.connectMongoDB();

      // Setup routes (requires mongoClient)
      this.setupRoutes();

      // Load sample data (optional)
      if (process.env.LOAD_SAMPLE_DATA !== 'false') {
        console.log('\n📚 Loading sample AsyncAPI data...');
        await this.loadSampleData();
      }

      // Start listening
      this.app.listen(port, () => {
        console.log(`\n🚀 AAQL API Server started on http://localhost:${port}`);
        console.log(`📖 API Docs: http://localhost:${port}`);
        console.log(`🔍 Query Example: http://localhost:${port}/api/tables`);
      });
    } catch (error) {
      console.error('❌ Failed to start server:', error.message);
      process.exit(1);
    }
  }

  /**
   * Shutdown gracefully
   */
  async shutdown() {
    try {
      if (this.mongoClient) {
        await this.mongoClient.close();
        console.log('✅ MongoDB connection closed');
      }
    } catch (error) {
      console.error('Error during shutdown:', error);
    }
  }
}

// Start the server
if (require.main === module) {
  const server = new AAQLServer();
  const port = parseInt(process.env.PORT || '3000', 10);

  server.start(port);

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    console.log('\n⏹️  Shutting down...');
    await server.shutdown();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    console.log('\n⏹️  Shutting down...');
    await server.shutdown();
    process.exit(0);
  });
}

module.exports = AAQLServer;
