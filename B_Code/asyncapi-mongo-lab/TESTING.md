# AAQL Testing Guide

This guide covers how to validate AAQL locally using unit/integration tests, API smoke tests, and CLI checks.

## Prerequisites

- Node.js 16+
- MongoDB running locally or reachable via connection string
- Dependencies installed:

```bash
npm install
```

Optional `.env` values:

```env
MONGODB_URI=mongodb://localhost:27017
DB_NAME=asyncapi-lab
PORT=3000
NODE_ENV=development
```

## 1) Run Jest Test Suite

Run all tests:

```bash
npm test
```

Run a single test file:

```bash
npx jest src/lexer/lexer.test.js
npx jest src/parser/parser.test.js
npx jest src/translator/translator.test.js
npx jest src/api/__tests__/routes.test.js
```

## 2) Start API for Manual Testing

```bash
npm run server
```

When server is up, verify:

```bash
curl http://localhost:3000/health
curl http://localhost:3000/
curl http://localhost:3000/api/tables
```

## 3) Query Endpoint Smoke Tests

Single query:

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{"query":"SELECT title, version FROM Service LIMIT 5"}'
```

Batch query:

```bash
curl -X POST http://localhost:3000/api/query/batch \
  -H "Content-Type: application/json" \
  -d '{"queries":[{"query":"SELECT * FROM Service LIMIT 2","label":"services"},{"query":"SELECT * FROM Broker LIMIT 2","label":"brokers"}]}'
```

Validation endpoint:

```bash
curl "http://localhost:3000/api/validate?query=SELECT%20*%20FROM%20Service"
```

## 4) CLI Testing

Interactive mode:

```bash
npm run query
```

One-shot mode:

```bash
npm run query -- "SELECT * FROM Service LIMIT 5"
```

Useful interactive commands: `tables`, `help`, `exit`.

## 5) Core Endpoints Checklist

Verify these endpoints return success responses:

- `GET /`
- `POST /insertDescription`
- `POST /api/query`
- `POST /api/query/batch`
- `GET /api/tables`
- `GET /api/table/:name`
- `GET /api/descriptions`
- `GET /api/validate`
- `GET /api/stats`
- `GET /api/metrics`
- `POST /api/metrics/clear`
- `GET /description/:id`
- `GET /health`

## 6) Troubleshooting

### MongoDB connection errors

- Check MongoDB is running.
- Confirm `MONGODB_URI` is correct.
- If using Atlas/auth, include credentials in URI.

### Empty query results

- Confirm data has been inserted (`POST /insertDescription` or sample load on startup).
- Run `GET /api/tables` and test with `SELECT * FROM Service LIMIT 5` first.

### Port conflicts

- Change `PORT` in `.env` and restart server.
- Use updated port in all `curl` commands.

## 7) Recommended Local Flow

```bash
npm install
npm test
npm run server
```

Then run smoke checks (`/health`, `/api/tables`, `/api/query`) and CLI one-shot query.