#!/usr/bin/env node

/**
 * OAQL2-comparable benchmark on a fixed-size collection (default 1,000 docs).
 *
 * Loads a generated test-data file into a SEPARATE database (default
 * asyncapi-lab-1k, so the main database is never touched), annotates every
 * 10th document with x-refersTo = https://schema.org/Person on its first
 * component schema (so the semantic-annotation query has matches, mirroring
 * the ~10% annotation rate of the 20,332-document dataset), builds the 39
 * nested-path indexes, and runs the five queries of the OAQL2 comparison
 * table three times each, reporting the average execution time.
 *
 * Usage:
 *   node scripts/benchmark-oaql2-comparison.js [test-data-file.json]
 * Env:
 *   MONGO_URI  (default mongodb://localhost:27017)
 *   BENCH_DB   (default asyncapi-lab-1k)
 */

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const { MetadataExtractor } = require('../src/processors/metadata-extractor');
const { QueryEngine, METADATA_COLLECTION } = require('../src/engine/query-engine');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017';
const DB_NAME = process.env.BENCH_DB || 'asyncapi-lab-1k';

const QUERIES = [
  ['Simple field query (rare value)',
   'SELECT s.title FROM Service s JOIN Broker b ON s WHERE b.protocol = "amqp"'],
  ['Simple field query (common value)',
   'SELECT s.title FROM Service s JOIN Broker b ON s WHERE b.protocol = "mqtt"'],
  ['Multi-table JOIN (3 tables)',
   'SELECT s.title, c.name, m.name FROM Service s JOIN Channel c ON s JOIN Message m ON c'],
  ['Semantic annotation (x-refersTo)',
   'SELECT sc.schemaName FROM SchemaDefinition sc WHERE sc.x-refersTo = "https://schema.org/Person"'],
  ['ORDER BY',
   'SELECT s.title FROM Service s ORDER BY s.title ASC'],
];

function annotateEveryTenth(documents) {
  let annotated = 0;
  documents.forEach((doc, i) => {
    if (i % 10 !== 0) return;
    const schemas = doc.components && doc.components.schemas;
    if (!schemas) return;
    const first = Object.keys(schemas)[0];
    if (first && schemas[first] && typeof schemas[first] === 'object') {
      schemas[first]['x-refersTo'] = 'https://schema.org/Person';
      annotated++;
    }
  });
  return annotated;
}

async function main() {
  const dataFile = process.argv[2] ||
    path.join(__dirname, '../test-data/asyncapi-test-1000.json');
  const documents = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  console.log(`Loaded ${documents.length} documents from ${dataFile}`);

  const annotated = annotateEveryTenth(documents);
  console.log(`Annotated ${annotated} documents with x-refersTo = https://schema.org/Person`);

  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db(DB_NAME);
  const coll = db.collection(METADATA_COLLECTION);
  await coll.deleteMany({});
  console.log(`Cleared ${DB_NAME}.${METADATA_COLLECTION}`);

  let loaded = 0;
  let failed = 0;
  const t0 = Date.now();
  for (const doc of documents) {
    try {
      const extractor = new MetadataExtractor();
      const metadata = extractor.extract(doc);
      const metadataDocument = extractor.buildMetadataDocument(metadata);
      if (metadataDocument) {
        await coll.insertOne(metadataDocument);
        loaded++;
      } else {
        failed++;
      }
    } catch (e) {
      failed++;
    }
  }
  console.log(`Inserted ${loaded} metadata documents (${failed} failures) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  const engine = new QueryEngine(client, DB_NAME);
  await engine.initializeIndexes();

  console.log('\nBenchmark (1 warm-up + 3 measured runs per query):\n');
  for (const [label, q] of QUERIES) {
    await engine.execute(q, { quiet: true }); // warm-up, not counted
    const times = [];
    let count = 0;
    for (let r = 0; r < 3; r++) {
      const res = await engine.execute(q, { quiet: true });
      times.push(res.executionTime);
      count = res.count;
    }
    const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
    console.log(`${label.padEnd(36)} avg ${String(avg).padStart(6)} ms   runs: [${times.join(', ')}]   results: ${count}`);
  }

  await client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
