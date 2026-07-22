require('dotenv').config();

const { MongoClient } = require('mongodb');
const { spawnSync } = require('child_process');
const path = require('path');

const MONGODB_URI = process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://localhost:27017';
const DB_NAME = process.env.DB_NAME || 'asyncapi-lab';
const METADATA_COLLECTION_NAME = process.env.METADATA_COLLECTION_NAME || 'asyncapi_metadata';
const AAQL_TEST_DB_NAME = process.env.AAQL_TEST_DB_NAME || 'aaql-test';

async function ensureSampleData() {
  const client = new MongoClient(MONGODB_URI);

  try {
    console.log('[bootstrap] Connecting to MongoDB...');
    await client.connect();

    const db = client.db(DB_NAME);
    const collection = db.collection(METADATA_COLLECTION_NAME);

    const count = await collection.countDocuments();
    console.log(`[bootstrap] Existing documents in ${METADATA_COLLECTION_NAME}: ${count}`);

    if (count > 0) {
      console.log('[bootstrap] Sample data already present. Skipping seeding.');
      return;
    }

    console.log('[bootstrap] No sample data found. Seeding database...');

    runScript('generate-test-data.js', ['100']);
    runScript('load-test-data.js');
    runScript('setup-indexes.js');

    console.log('[bootstrap] Sample data seeding completed.');
  } finally {
    await client.close().catch(() => {});
  }
}

async function ensureAaqlTestDatabase() {
  const client = new MongoClient(process.env.AAQL_TEST_MONGODB_URI || MONGODB_URI);

  try {
    console.log('[bootstrap] Ensuring aaql-test database exists...');
    await client.connect();

    const db = client.db(AAQL_TEST_DB_NAME);

    // Touch a lightweight collection so the database is created and usable.
    const health = db.collection('healthcheck');
    await health.updateOne(
      { _id: 'bootstrap' },
      { $set: { updatedAt: new Date() } },
      { upsert: true },
    );

    console.log('[bootstrap] aaql-test database is ready.');
  } finally {
    await client.close().catch(() => {});
  }
}

function runScript(scriptName, args = []) {
  const scriptPath = path.join(__dirname, scriptName);

  console.log(`[bootstrap] Running ${scriptName}...`);
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    stdio: 'inherit',
  });

  if (result.status !== 0) {
    throw new Error(`Script ${scriptName} failed with exit code ${result.status}`);
  }
}

function startServer() {
  console.log('[bootstrap] Starting API server...');
  // Requiring server will start Express based on existing entrypoint
  // eslint-disable-next-line global-require
  require('../src/server');
}

(async () => {
  try {
    await ensureSampleData();
    await ensureAaqlTestDatabase();
    startServer();
  } catch (err) {
    console.error('[bootstrap] Failed to bootstrap data or start server:', err);
    process.exit(1);
  }
})();

