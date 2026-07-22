# AAQL — Installation & Run Guide

Οδηγίες εγκατάστασης και εκτέλεσης του συστήματος AAQL (AsyncAPI Query Language),
για όποιον θέλει να συνεχίσει την εργασία.

## Προαπαιτούμενα

- **Node.js** ≥ 16 — https://nodejs.org
- **MongoDB** ≥ 6.0, να τρέχει τοπικά στη default θύρα 27017 — https://www.mongodb.com/try/download/community

## 1. Εγκατάσταση

```bash
cd asyncapi-mongo-lab
npm install
```

Προαιρετικά, δημιουργήστε αρχείο `.env` στη ρίζα του project (υπάρχουν defaults για όλα):

```env
MONGODB_URI=mongodb://localhost:27017
DB_NAME=asyncapi-lab
PORT=3000
METADATA_COLLECTION_NAME=asyncapi_metadata
```

## 2. Φόρτωση δεδομένων δοκιμής

```bash
# Παραγωγή συνθετικών περιγραφών AsyncAPI (π.χ. 5000)
node scripts/generate-test-data.js 5000     # -> test-data/asyncapi-test-5000.json

# Φόρτωση στη βάση
npm run load-test-data

# Δημιουργία ευρετηρίων
npm run setup-indexes
```

Ή όλα μαζί: `npm run setup-data`

Σημείωση: στο test-data/ περιλαμβάνεται μόνο ένα μικρό δείγμα
(asyncapi-test-100.json). Τα μεγαλύτερα σύνολα (1.000 / 10.000 / 20.000+
έγγραφα) αναπαράγονται με τον generator, όπως παραπάνω.

## 3. Εκκίνηση του server

```bash
npm start          # bootstrap + server (προτεινόμενο για πρώτη φορά)
# ή
npm run server     # μόνο ο server
```

Έλεγχος: http://localhost:3000/health και http://localhost:3000/api/tables

## 4. Εκτέλεση ερωτημάτων AAQL

Μέσω REST:

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{"query":"SELECT s.title, b.url FROM Service s JOIN Broker b ON s WHERE b.protocol = \"mqtt\" LIMIT 5"}'
```

Μέσω CLI:

```bash
npm run query -- "SELECT title, version FROM Service LIMIT 5"
```

Εισαγωγή περιγραφής: `POST /insertDescription` με σώμα ένα έγκυρο έγγραφο AsyncAPI
(JSON ή YAML). Ανάκτηση πρωτοτύπου: `GET /description/:id`.

## 5. Tests & Benchmarks

```bash
npm test                                        # Jest test suite (lexer, parser, translator, routes)

# Benchmark σύγκρισης με OAQL2 σε συλλογή σταθερού μεγέθους (ξεχωριστή βάση,
# δεν πειράζει τα δεδομένα σας):
node scripts/generate-test-data.js 10000
BENCH_DB=asyncapi-lab-10k node scripts/benchmark-oaql2-comparison.js test-data/asyncapi-test-10000.json
```

## Δομή του κώδικα

| Φάκελος | Περιεχόμενο |
|---|---|
| `src/lexer/` | Lexer της AAQL (tokens) |
| `src/parser/` | Parser (AST) |
| `src/translator/` | Μετάφραση AST σε MongoDB aggregation pipeline (4 βήματα, early match) |
| `src/engine/` | QueryEngine: εκτέλεση, ευρετήρια (39 nested-path indexes) |
| `src/processors/` | MetadataExtractor: εξαγωγή/κατασκευή metadata εγγράφου |
| `src/schema/` | Ορισμοί των 12 πινάκων AAQL + predefined JOIN conditions |
| `src/config/` | Σύνδεση MongoDB, semantic model (Schema.org subset) |
| `src/api/` | REST endpoints (Express) |
| `scripts/` | generate/load test data, setup indexes, benchmarks |

Περισσότερα: `README.md`, `PROJECT_RUN_GUIDE.md`, `TESTING.md` μέσα στο project.
