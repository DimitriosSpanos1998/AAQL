#!/usr/bin/env node

/**
 * AAQL Query CLI
 *
 * Run AAQL queries from the terminal:
 *   One-shot:    npm run query -- "SELECT title FROM Service"
 *   Interactive: npm run query
 *
 * Environment: same as server (MONGODB_URI, DB_NAME). Uses .env if present.
 */

require('dotenv').config();
const readline = require('readline');
const { MongoClient } = require('mongodb');
const { QueryEngine } = require('./engine/query-engine');

const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017';
const dbName = process.env.DB_NAME || 'asyncapi-lab';

function printResult(response, verbose = false) {
  if (response.results && response.results.length > 0) {
    console.log('\n--- Results ---');
    if (verbose) {
      console.log(JSON.stringify(response.results, null, 2));
    } else {
      const keys = Object.keys(response.results[0]);
      const header = keys.join('\t');
      console.log(header);
      console.log(header.replace(/./g, '-'));
      response.results.forEach((row) => {
        console.log(keys.map((k) => (row[k] != null ? String(row[k]) : '')).join('\t'));
      });
    }
  }
  console.log(`\nCount: ${response.count}  |  Time: ${response.executionTime}ms\n`);
}

async function runQuery(queryEngine, queryString, options = {}) {
  const trimmed = queryString.trim();
  if (!trimmed) return null;

  try {
    const response = await queryEngine.execute(trimmed, {
      ...options,
      quiet: true,
    });
    printResult(response, options.verbose);
    return response;
  } catch (err) {
    const msg = err.error || err.message || String(err);
    console.error('\n❌ Error:', msg);
    if (err.query) console.error('   Query:', err.query);
    console.log('');
    return null;
  }
}

async function interactiveMode(queryEngine) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  console.log('AAQL Query CLI (interactive)');
  console.log('  Enter an AAQL query and press Enter. Commands: exit, quit, tables, help\n');

  const prompt = () => rl.question('aaql> ', async (line) => {
    const input = (line || '').trim();
    if (!input) {
      prompt();
      return;
    }

    const lower = input.toLowerCase();
    if (lower === 'exit' || lower === 'quit') {
      rl.close();
      if (queryEngine.mongoClient) {
        queryEngine.mongoClient.close().then(() => process.exit(0));
      } else process.exit(0);
      return;
    }
    if (lower === 'tables') {
      try {
        const tables = queryEngine.getAvailableTables();
        console.log('\nTables:', tables.join(', '), '\n');
      } catch (e) {
        console.error('Error:', e.message, '\n');
      }
      prompt();
      return;
    }
    if (lower === 'help') {
      console.log(`
  Type an AAQL query and press Enter.
  Examples:
    SELECT title, version FROM Service
    SELECT name FROM Channel WHERE protocol = "mqtt"
    SELECT * FROM Service LIMIT 5
  Commands: tables, help, exit
`);
      prompt();
      return;
    }

    await runQuery(queryEngine, input);
    prompt();
  });

  prompt();
}

async function main() {
  const args = process.argv.slice(2);
  const queryFromArg = args.find((a) => !a.startsWith('--'));
  const verbose = args.includes('--verbose') || args.includes('-v');

  let client;
  try {
    client = new MongoClient(mongoUri);
    await client.connect();
    console.log(`✅ Connected to MongoDB: ${dbName}\n`);
  } catch (err) {
    console.error('❌ MongoDB connection failed:', err.message);
    process.exit(1);
  }

  const queryEngine = new QueryEngine(client, dbName);
  try {
    await queryEngine.initializeIndexes();
  } catch (err) {
    console.warn('⚠️ Index init skipped:', err.message);
  }

  if (queryFromArg) {
    await runQuery(queryEngine, queryFromArg, { verbose });
    await client.close();
    process.exit(0);
  }

  await interactiveMode(queryEngine);

  process.on('SIGINT', async () => {
    console.log('\nBye.');
    await client.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
