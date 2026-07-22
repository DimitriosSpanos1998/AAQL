#!/usr/bin/env node

/**
 * Load AsyncAPI Test Data into MongoDB
 * 
 * Loads generated test documents and processes them through the metadata extractor
 * 
 * Usage:
 *   node scripts/load-test-data.js [test-data-file.json]
 */

require('dotenv').config();
const { MongoClient } = require('mongodb');
const fs = require('fs');
const path = require('path');
const { MetadataExtractor } = require('../src/processors/metadata-extractor');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017';
const DB_NAME = process.env.DB_NAME || 'asyncapi-lab';

async function loadTestData(dataFile) {
  console.log(`\n${'='.repeat(70)}`);
  console.log('📥 LOADING ASYNCAPI TEST DATA');
  console.log('='.repeat(70));
  
  // Read test data
  console.log(`\nReading: ${dataFile}`);
  const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  const documents = Array.isArray(data) ? data : [data];
  
  console.log(`✓ Loaded ${documents.length} AsyncAPI documents`);
  console.log(`  File size: ${(fs.statSync(dataFile).size / 1024 / 1024).toFixed(2)} MB`);
  
  const client = new MongoClient(MONGO_URI);
  
  try {
    await client.connect();
    console.log('\n✓ Connected to MongoDB');
    
    const db = client.db(DB_NAME);
    
    // Clear existing data
    console.log('\n🗑️  Clearing existing data...');
    const collections = await db.listCollections().toArray();
    const collectionNames = collections.map(c => c.name);
    
    const targetCollections = [
      'services', 'brokers', 'channels', 'messages', 'message_contents',
      'schema_definitions', 'schema_properties', 'schema_items',
      'parameters', 'tags', 'security', 'security_scopes'
    ];
    
    for (const collName of targetCollections) {
      if (collectionNames.includes(collName)) {
        await db.collection(collName).deleteMany({});
        console.log(`  ✓ Cleared: ${collName}`);
      }
    }
    
    // Process and load documents
    console.log(`\n⚙️  Processing ${documents.length} documents...`);
    
    const startTime = Date.now();
    let successCount = 0;
    let errorCount = 0;
    const errors = [];
    
    for (let i = 0; i < documents.length; i++) {
      try {
        const doc = documents[i];
        const extractor = new MetadataExtractor();
        const metadata = extractor.extract(doc);
        
        // Insert into MongoDB collections
        if (metadata.services && metadata.services.length > 0) {
          await db.collection('services').insertMany(metadata.services);
        }
        if (metadata.brokers && metadata.brokers.length > 0) {
          await db.collection('brokers').insertMany(metadata.brokers);
        }
        if (metadata.channels && metadata.channels.length > 0) {
          await db.collection('channels').insertMany(metadata.channels);
        }
        if (metadata.messages && metadata.messages.length > 0) {
          await db.collection('messages').insertMany(metadata.messages);
        }
        if (metadata.message_contents && metadata.message_contents.length > 0) {
          await db.collection('message_contents').insertMany(metadata.message_contents);
        }
        if (metadata.schema_definitions && metadata.schema_definitions.length > 0) {
          await db.collection('schema_definitions').insertMany(metadata.schema_definitions);
        }
        if (metadata.schema_properties && metadata.schema_properties.length > 0) {
          await db.collection('schema_properties').insertMany(metadata.schema_properties);
        }
        if (metadata.parameters && metadata.parameters.length > 0) {
          await db.collection('parameters').insertMany(metadata.parameters);
        }
        if (metadata.tags && metadata.tags.length > 0) {
          await db.collection('tags').insertMany(metadata.tags);
        }
        
        successCount++;
        
        if ((i + 1) % 20 === 0) {
          process.stdout.write(`\r  Progress: ${i + 1}/${documents.length} (${Math.round((i+1)/documents.length*100)}%)`);
        }
      } catch (error) {
        errorCount++;
        errors.push({ index: i, error: error.message, stack: error.stack });
        if (errorCount <= 3) {
          console.log(`\n  ⚠️  Error processing document ${i}: ${error.message}`);
        }
      }
    }
    
    const elapsedTime = Date.now() - startTime;
    
    console.log(`\n\n✅ Processing complete!`);
    console.log(`   Time: ${(elapsedTime / 1000).toFixed(2)}s`);
    console.log(`   Success: ${successCount}`);
    console.log(`   Errors: ${errorCount}`);
    
    if (errors.length > 0 && errors.length <= 5) {
      console.log('\n⚠️  Errors:');
      errors.forEach(e => console.log(`   - Document ${e.index}: ${e.error}`));
    }
    
    // Statistics
    console.log(`\n${'='.repeat(70)}`);
    console.log('📊 DATABASE STATISTICS');
    console.log('='.repeat(70));
    
    for (const collName of targetCollections) {
      try {
        const count = await db.collection(collName).countDocuments();
        if (count > 0) {
          console.log(`  ${collName.padEnd(25)}: ${count.toLocaleString()} documents`);
        }
      } catch (err) {
        // Collection doesn't exist, skip
      }
    }
    
    // Index status
    console.log(`\n${'='.repeat(70)}`);
    console.log('🔍 INDEX STATUS');
    console.log('='.repeat(70));
    
    let totalIndexes = 0;
    for (const collName of targetCollections) {
      try {
        const indexes = await db.collection(collName).indexes();
        if (indexes.length > 1) { // More than just _id
          totalIndexes += indexes.length - 1;
          console.log(`  ${collName.padEnd(25)}: ${indexes.length - 1} indexes`);
        }
      } catch (err) {
        // Collection doesn't exist, skip
      }
    }
    
    if (totalIndexes === 0) {
      console.log('\n⚠️  No indexes created. Run "npm run setup-indexes" to create them.');
    } else {
      console.log(`\n✓ Total indexes: ${totalIndexes}`);
    }
    
    console.log(`\n${'='.repeat(70)}`);
    console.log('✨ DATA LOADED');
    console.log('='.repeat(70));
    console.log('\nNext steps:');
    console.log('  1. npm run setup-indexes    # Create performance indexes');
    console.log('  2. npm run server           # Start REST API server\n');
    
  } catch (error) {
    console.error('\n❌ Error loading data:', error);
    process.exit(1);
  } finally {
    await client.close();
    console.log('✓ Disconnected from MongoDB\n');
  }
}

async function main() {
  const dataFile = process.argv[2];
  
  if (!dataFile) {
    // Look for test data in test-data directory
    const testDataDir = path.join(__dirname, '../test-data');
    if (!fs.existsSync(testDataDir)) {
      console.error('\n❌ No test data found.');
      console.error('Run: npm run generate-test-data [count]\n');
      process.exit(1);
    }
    
    const files = fs.readdirSync(testDataDir).filter(f => f.endsWith('.json'));
    if (files.length === 0) {
      console.error('\n❌ No JSON files in test-data directory.');
      console.error('Run: npm run generate-test-data [count]\n');
      process.exit(1);
    }
    
    // Use the largest file (most documents)
    const latestFile = files.sort().pop();
    const filePath = path.join(testDataDir, latestFile);
    await loadTestData(filePath);
  } else {
    if (!fs.existsSync(dataFile)) {
      console.error(`\n❌ File not found: ${dataFile}\n`);
      process.exit(1);
    }
    await loadTestData(dataFile);
  }
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = { loadTestData };
