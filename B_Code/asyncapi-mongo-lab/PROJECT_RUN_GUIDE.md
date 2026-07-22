# Project Run Guide (Setup + Run + Test)

This project is a Node.js + MongoDB lab that provides **AAQL (AsyncAPI Query Language)** and a REST API to run SQL-like queries against AsyncAPI-derived metadata stored in MongoDB.

## Requirements

- Node.js **v16+**
- MongoDB **v4.4+** (local or Atlas)

## Environment (.env)

All runtime configuration is managed via `.env`.

Example `.env`:

```env
MONGODB_URI=mongodb://localhost:27017
DB_NAME=asyncapi-lab
METADATA_COLLECTION_NAME=asyncapi_metadata
ORIGINAL_COLLECTION_NAME=asyncapi_originals
NORMALIZED_COLLECTION_NAME=asyncapi_normalized

AAQL_TEST_MONGODB_URI=mongodb://localhost:27017
AAQL_TEST_DB_NAME=aaql-test

PORT=3000
NODE_ENV=development
LOG_LEVEL=info
```

## Quick start (recommended)

From the `asyncapi-mongo-lab/` directory:

```bash
npm install
npm start
```

### What `npm start` does

- Connects to MongoDB using `.env`.
- If the main DB is empty, it **auto-seeds sample data** by running:
  - `generate-test-data` (defaults to 100)
  - `load-test-data`
  - `setup-indexes`
- Ensures the **`aaql-test` database exists** (controlled by `AAQL_TEST_MONGODB_URI` and `AAQL_TEST_DB_NAME`).
- Starts the REST API server on `PORT` (default `3000`).

## REST API testing (curl)

Start the server first:

```bash
npm start
```

### Health/docs

```bash
curl http://localhost:3000/api/
```

### Run AAQL queries (5 examples)

All requests use:
- `POST /api/query`
- `Content-Type: application/json`

1) All services

```bash
curl -X POST http://localhost:3000/api/query ^
  -H "Content-Type: application/json" ^
  -d "{\"query\":\"SELECT * FROM Service\"}"
```

2) Channels filtered by name

```bash
curl -X POST http://localhost:3000/api/query ^
  -H "Content-Type: application/json" ^
  -d "{\"query\":\"SELECT * FROM Channel WHERE name LIKE \\\"%user%\\\"\"}"
```

3) JOIN: service + broker

```bash
curl -X POST http://localhost:3000/api/query ^
  -H "Content-Type: application/json" ^
  -d "{\"query\":\"SELECT s.title, s.version, b.protocol, b.host, b.port FROM Service s JOIN Broker b ON s\"}"
```

4) JOIN: service + channel + message

```bash
curl -X POST http://localhost:3000/api/query ^
  -H "Content-Type: application/json" ^
  -d "{\"query\":\"SELECT s.title, c.name AS channelName, m.name AS messageName, m.operation, m.contentType FROM Service s JOIN Channel c ON s JOIN Message m ON c\"}"
```

5) Semantic query (Schema.org Person)

```bash
curl -X POST http://localhost:3000/api/query ^
  -H "Content-Type: application/json" ^
  -d "{\"query\":\"SELECT schemaName, \\\"x-refersTo\\\" FROM SchemaDefinition WHERE \\\"x-refersTo\\\" = \\\"http://schema.org/Person\\\"\"}"
```

### Validate a query (syntax only)

```bash
curl -X POST http://localhost:3000/api/query/validate ^
  -H "Content-Type: application/json" ^
  -d "{\"query\":\"SELECT * FROM Service\"}"
```

### Tables and metrics

```bash
curl http://localhost:3000/api/tables
curl http://localhost:3000/api/tables/Service
curl http://localhost:3000/api/metrics
```

## Terminal query CLI

```bash
npm run query
```

If the CLI expects arguments or interactive input, run it once and follow the prompt.

## Data scripts (manual)

You can run the data pipeline manually:

```bash
npm run generate-test-data -- 100
npm run load-test-data
npm run setup-indexes
```

Convenience command:

```bash
npm run setup-data
```

Clean all collections:

```bash
npm run clean-db
```

## Run all tests (all cases)

```bash
npm test
```

Notes:
- Integration tests use `AAQL_TEST_MONGODB_URI` and `AAQL_TEST_DB_NAME` from `.env`.
- Tests will populate and clean the test DB as part of the run.

## Common issues

- **MongoDB connection error** (`ECONNREFUSED`): start MongoDB or fix `MONGODB_URI` / `AAQL_TEST_MONGODB_URI`.
- **No query results**: run `npm run clean-db` then `npm start` (it will seed again).
- **Port already in use**: change `PORT` in `.env`.

