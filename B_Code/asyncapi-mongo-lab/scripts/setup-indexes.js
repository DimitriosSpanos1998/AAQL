/**
 * Setup Database Indexes Script
 * 
 * Creates all indexes defined in src/config/indexes.js
 * Run this after loading AsyncAPI documents to optimize query performance
 * 
 * Usage:
 *   node scripts/setup-indexes.js
 */

const { MongoClient } = require('mongodb');
const { INDEX_DEFINITIONS, getTotalIndexCount } = require('../src/config/indexes');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017';
const DB_NAME = process.env.DB_NAME || 'asyncapi-lab';

async function setupIndexes() {
  const client = new MongoClient(MONGO_URI);
  
  try {
    console.log('Connecting to MongoDB...');
    await client.connect();
    console.log('✓ Connected to MongoDB\n');
    
    const db = client.db(DB_NAME);
    
    const totalIndexes = getTotalIndexCount();
    console.log(`Creating ${totalIndexes} indexes across ${Object.keys(INDEX_DEFINITIONS).length} collections...\n`);
    
    let successCount = 0;
    let errorCount = 0;
    const errors = [];
    
    // Create indexes for each collection
    for (const [collectionName, indexes] of Object.entries(INDEX_DEFINITIONS)) {
      console.log(`\n📋 Collection: ${collectionName} (${indexes.length} indexes)`);
      
      const collection = db.collection(collectionName);
      
      for (const indexDef of indexes) {
        try {
          const indexName = await collection.createIndex(indexDef.fields, indexDef.options);
          console.log(`  ✓ Created: ${indexName}`);
          console.log(`    Fields: ${JSON.stringify(indexDef.fields)}`);
          console.log(`    Purpose: ${indexDef.purpose}`);
          successCount++;
        } catch (error) {
          console.error(`  ✗ Failed to create index on ${JSON.stringify(indexDef.fields)}`);
          console.error(`    Error: ${error.message}`);
          errorCount++;
          errors.push({
            collection: collectionName,
            fields: indexDef.fields,
            error: error.message,
          });
        }
      }
    }
    
    // Summary report
    console.log('\n' + '='.repeat(60));
    console.log('📊 INDEX CREATION SUMMARY');
    console.log('='.repeat(60));
    console.log(`✓ Successfully created: ${successCount} indexes`);
    console.log(`✗ Failed: ${errorCount} indexes`);
    console.log(`📁 Total collections: ${Object.keys(INDEX_DEFINITIONS).length}`);
    
    if (errors.length > 0) {
      console.log('\n⚠️  Errors:');
      errors.forEach((err, idx) => {
        console.log(`  ${idx + 1}. ${err.collection}: ${err.error}`);
      });
    }
    
    // List existing indexes for verification
    console.log('\n' + '='.repeat(60));
    console.log('🔍 VERIFICATION: Existing Indexes');
    console.log('='.repeat(60));
    
    for (const collectionName of Object.keys(INDEX_DEFINITIONS)) {
      const collection = db.collection(collectionName);
      const existingIndexes = await collection.indexes();
      console.log(`\n${collectionName}: ${existingIndexes.length} total indexes`);
      existingIndexes.forEach(idx => {
        console.log(`  - ${idx.name}: ${JSON.stringify(idx.key)}`);
      });
    }
    
    console.log('\n✅ Index setup complete!');
    
  } catch (error) {
    console.error('\n❌ Fatal error during index setup:');
    console.error(error);
    process.exit(1);
  } finally {
    await client.close();
    console.log('\n🔌 Disconnected from MongoDB');
  }
}

// Run the setup
if (require.main === module) {
  setupIndexes()
    .then(() => {
      console.log('\n✨ Done!');
      process.exit(0);
    })
    .catch(error => {
      console.error('\n💥 Setup failed:', error);
      process.exit(1);
    });
}

module.exports = { setupIndexes };
