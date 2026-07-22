# AAQL - AsyncAPI Query Language

**A SQL-like query language for AsyncAPI documents with MongoDB backend**

[![Tests](https://img.shields.io/badge/tests-101%20passing-brightgreen)]() [![Coverage](https://img.shields.io/badge/coverage-87%25%20indexes-blue)]() [![Performance](https://img.shields.io/badge/performance-1.2ms%20avg-success)]()

AAQL (AsyncAPI Query Language) provides a familiar SQL interface for querying event-driven API specifications. Query AsyncAPI documents using standard SQL syntax while leveraging MongoDB's aggregation framework for optimal performance.

## 🎯 Key Features

- **SQL-like Syntax**: Write familiar `SELECT`, `WHERE`, `JOIN`, `ORDER BY` queries
- **12 Queryable Tables**: Service, Broker, Channel, Message, SchemaDefinition, and more
- **Semantic Reasoning**: Query by concept using Schema.org ontology (e.g., "find all Person schemas")
- **Advanced Optimization**: Automatic index selection, pre-match optimization, wildcard expansion
- **REST API**: 9 endpoints for querying, validation, metrics, and schema introspection
- **High Performance**: Average 1.2ms query execution, 87% index usage
- **Production Ready**: 101 tests passing, comprehensive error handling

## 🚀 Quick Start

### Prerequisites

- **Node.js** v16+ 
- **MongoDB** v4.4+ (local or Atlas)
- **npm** or **yarn**

### Installation

```bash
# Clone repository
git clone <repository-url>
cd asyncapi-mongo-lab

# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env with your MongoDB connection string

# Start REST API server with auto-seeded sample data
npm start
```

### Manual data setup (optional)

If you prefer to manage data explicitly instead of using `npm start`:

```bash
# Generate test data
npm run generate-test-data 100

# Load data into MongoDB
npm run load-test-data

# Create indexes for optimal performance
npm run setup-indexes

# Start REST API server
npm run server
```

### Your First Query

```bash
# Using REST API
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{"query": "SELECT * FROM Service WHERE title LIKE \"%api%\""}'

# Or use the QueryEngine programmatically
const { QueryEngine } = require('./src/engine/query-engine');
const engine = new QueryEngine();
const results = await engine.execute('SELECT * FROM Service');
```

## 📖 Quick Examples

### Basic Queries

```sql
-- Get all services
SELECT * FROM Service

-- Filter by version
SELECT title, version FROM Service WHERE version >= "1.0"

-- Search by name
SELECT * FROM Channel WHERE name LIKE "%user%"

-- Multiple conditions
SELECT * FROM Message 
WHERE operation = "publish" AND contentType = "application/json"
```

### JOIN Queries

```sql
-- 2-table JOIN
SELECT s.title, b.protocol 
FROM Service s 
JOIN Broker b ON s 
WHERE b.protocol = "mqtt"

-- 3-table JOIN
SELECT s.title, c.name, m.name
FROM Service s
JOIN Channel c ON s
JOIN Message m ON c
WHERE m.operation = "publish"
ORDER BY s.title ASC
```

### Semantic Queries

```sql
-- Find all schemas referring to "Person" concept
SELECT schemaName, "x-refersTo" 
FROM SchemaDefinition 
WHERE "x-refersTo" = "http://schema.org/Person"

-- Automatically includes Employee, Patient, Student (subclasses)
```

## 📚 Documentation

- **[Query Translation Examples](docs/QUERY_TRANSLATION_EXAMPLES.md)** - How AAQL translates to MongoDB
- **[Query Patterns Cookbook](docs/QUERY_PATTERNS.md)** - Common query patterns and recipes
- **[AAQL Metadata Format](docs/AAQL_METADATA_FORMAT.md)** - Table schemas and field descriptions
- **[API Reference](docs/API_REFERENCE.md)** - REST API endpoints

## 🗂️ AAQL Tables

AAQL provides 12 queryable tables extracted from AsyncAPI documents:

| Table | Description | Key Fields |
|-------|-------------|------------|
| **Service** | AsyncAPI document metadata | id, title, version, description |
| **Broker** | Server/broker connections | serviceId, protocol, host, port |
| **Channel** | Pub/sub channels/topics | serviceId, name, hasPub, hasSub |
| **Message** | Message definitions | serviceId, channelName, operation, contentType |
| **MessageContent** | Content encoding details | contentType, contentEncoding |
| **SchemaDefinition** | JSON Schema definitions | schemaName, type, x-refersTo |
| **SchemaProperty** | Schema object properties | schemaName, propertyName, type, required |
| **SchemaItem** | Array item schemas | schemaName, type |
| **Parameter** | Channel parameters | channelName, parameterName, type |
| **Tag** | Service tags | serviceId, name |
| **Security** | Security schemes | serviceId, name, type |
| **SecurityScope** | OAuth2/OIDC scopes | securitySchemeName, name |

See [AAQL_METADATA_FORMAT.md](docs/AAQL_METADATA_FORMAT.md) for complete schema definitions.

## 📁 Project Structure

```
asyncapi-mongo-lab/
├── src/
│   ├── lexer/
│   │   ├── aaql-lexer.js           # Tokenizer for AAQL syntax
│   │   └── lexer.test.js           # Lexer tests
│   ├── parser/
│   │   ├── aaql-parser.js          # AAQL grammar parser
│   │   └── parser.test.js          # Parser tests
│   ├── translator/
│   │   ├── query-translator.js      # AAQL → MongoDB pipeline
│   │   ├── translator.test.js       # Translator tests
│   │   └── __tests__/
│   │       └── translation-validation.test.js  # 37 translation tests
│   ├── engine/
│   │   └── query-engine.js          # Main query execution engine
│   ├── processors/
│   │   ├── asyncapi-processor.js    # AsyncAPI document processing
│   │   └── metadata-extractor.js    # Extract AAQL tables from AsyncAPI
│   ├── schema/
│   │   ├── aaql-tables.js           # 12 AAQL table definitions
│   │   └── aaql-tables.md           # Table documentation
│   ├── utils/
│   │   ├── semantic-reasoner.js     # Schema.org reasoning
│   │   ├── logger.js                # Logging utility
│   │   └── query-metrics.js         # Performance metrics (320+ lines)
│   ├── config/
│   │   ├── database.js              # MongoDB connection
│   │   ├── indexes.js               # 65 index definitions
│   │   ├── status-code-ranges.js    # HTTP status code expansion
│   │   └── media-type-ranges.js     # Content-Type wildcards
│   ├── api/
│   │   ├── routes.js                # REST API endpoints (9 total)
│   │   └── __tests__/
│   │       └── routes.test.js       # API integration tests
│   └── server.js                    # Express server
├── scripts/
│   ├── bootstrap-and-start.js       # Seed data (if needed) and start the server
│   ├── generate-test-data.js        # Generate AsyncAPI test docs
│   ├── load-test-data.js            # Load data into MongoDB
│   ├── setup-indexes.js             # Create performance indexes
│   └── clean-db.js                  # Database cleanup
├── test-data/
│   └── asyncapi-test-*.json         # Generated test documents
└── package.json
```

## 🛠️ Available Scripts

### Production

```bash
npm start              # Start application
npm run server         # Start REST API server (port 3000)
```

### Development & Testing

```bash
npm test               # Run all tests
npm run dev            # Start server with nodemon (auto-reload)
npm run query          # Open the AAQL query CLI
```

### Data Management

```bash
npm run generate-test-data [count]  # Generate N AsyncAPI documents (default: 100)
npm run load-test-data             # Load generated data into MongoDB
npm run setup-indexes              # Create performance indexes
npm run clean-db                   # Clean all collections
npm run setup-data                 # Generate + load + index in one step
```

### Complete Workflow

```bash
# Set up from scratch with automatic seeding
npm start                         # Seeds data if needed and starts API server
npm test                          # Run the test suite
```

## 🔧 Configuration

### Environment Variables

Create a `.env` file:

```env
# MongoDB Connection
MONGO_URI=mongodb://localhost:27017
DB_NAME=asyncapi-lab

# Server Configuration
PORT=3000
NODE_ENV=development

# Logging
LOG_LEVEL=info
```

### MongoDB Atlas Setup

```env
MONGO_URI=mongodb+srv://username:password@cluster.mongodb.net/?retryWrites=true&w=majority
DB_NAME=asyncapi-lab
```

## ⚡ Advanced Features

### 1. Content-Type Wildcard Expansion

Queries for specific content types automatically expand to include wildcards:

```sql
SELECT * FROM Message WHERE contentType = "application/json"
```

Matches messages with:
- `application/json` (exact)
- `application/*` (type wildcard)
- `*/*` (universal wildcard)

### 2. Pre-Match Optimization

The translator automatically reorders filter conditions to use indexed fields first:

```javascript
// Your query
WHERE name LIKE "%test%" AND operation = "publish"

// Optimized execution (indexed field first)
$match: {
  $and: [
    { operation: "publish" },      // Indexed - executes first
    { name: { $regex: ".*test.*" } } // Non-indexed - executes last
  ]
}
```

### 3. Semantic Reasoning with Schema.org

Query by concept, not just exact matches:

```sql
SELECT * FROM SchemaDefinition 
WHERE "x-refersTo" = "http://schema.org/Person"
```

Automatically finds schemas annotated with:
- Person (exact)
- Employee, Patient, Student (subclasses via `rdfs:subClassOf`)
- All transitive subclasses in Schema.org ontology

Supported annotations:
- `x-refersTo`: References a semantic concept
- `x-kindOf`: Specialization of a concept  
- `x-mapsTo`: Maps to another schema

### 4. Performance Metrics

Query execution is automatically tracked:

```javascript
const metrics = await queryMetrics.getStatistics();
console.log(metrics.overall);
// {
//   totalQueries: 87,
//   avgTime: 3,
//   minTime: 1,
//   maxTime: 7,
//   p50: 2,
//   p95: 5,
//   p99: 7
// }
```

Access via REST API:
```bash
curl http://localhost:3000/api/metrics
```

## 🌐 REST API

Start the server:
```bash
npm run server
```

### Endpoints

#### 1. GET /api/
API documentation and endpoint list

#### 2. POST /api/query
Execute AAQL query

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "query": "SELECT title, version FROM Service WHERE version >= \"1.0\""
  }'
```

Response:
```json
{
  "results": [...],
  "count": 42,
  "executionTime": 3,
  "collection": "services"
}
```

#### 3. POST /api/query/batch
Execute up to 10 queries in one request

```bash
curl -X POST http://localhost:3000/api/query/batch \
  -H "Content-Type: application/json" \
  -d '{
    "queries": [
      "SELECT * FROM Service",
      "SELECT * FROM Broker WHERE protocol = \"mqtt\"",
      "SELECT * FROM Channel"
    ]
  }'
```

#### 4. POST /api/query/validate
Validate query syntax without execution

```bash
curl -X POST http://localhost:3000/api/query/validate \
  -H "Content-Type: application/json" \
  -d '{"query": "SELECT * FROM Service WHERE title = \"API\""}'
```

#### 5. GET /api/tables
List all 12 AAQL tables with schemas

#### 6. GET /api/tables/:tableName
Get detailed schema for specific table

```bash
curl http://localhost:3000/api/tables/Service
```

#### 7. GET /api/descriptions
Get field descriptions for all tables or specific table

```bash
curl http://localhost:3000/api/descriptions?table=Message
```

#### 8. GET /api/metrics
Get query performance metrics and recommendations

#### 9. POST /api/metrics/clear
Clear collected metrics

## 📊 Performance

Queries run against a single nested `asyncapi_metadata` collection. Dotted-path
indexes are generated from the AAQL table definitions so that `WHERE` predicates
can be served by index scans instead of collection scans.

### Indexed Fields

**Critical Indexes:**
- `serviceId` - JOIN performance
- `protocol`, `contentType`, `operation` - Filter performance
- `x-refersTo`, `x-kindOf` - Semantic queries

Create the indexes with:
```bash
npm run setup-indexes
```

## 🧪 Testing

### Test Suite

```bash
npm test
```

**Test Coverage:**
- ✅ 177 tests passing
- ✅ 8 test suites
- ✅ ~1 second execution time

**Test Files:**
- `src/lexer/lexer.test.js` - Tokenizer tests
- `src/parser/parser.test.js` - Parser tests
- `src/translator/translator.test.js` - Translation tests
- `src/translator/__tests__/translation-validation.test.js` - Validation tests
- `src/processors/metadata-extractor.test.js` - Metadata extraction
- `src/utils/semantic-reasoner.test.js` - Semantic reasoning
- `src/__tests__/integration.test.js` - End-to-end tests
- `src/api/__tests__/routes.test.js` - API integration tests

### Running Specific Tests

```bash
npx jest lexer        # Lexer only
npx jest parser       # Parser only
npx jest translator   # Translator only
npx jest integration  # Integration tests only
```

## 💻 Development

### Programmatic Usage

```javascript
const { QueryEngine } = require('./src/engine/query-engine');
const engine = new QueryEngine();

// Execute query
const results = await engine.execute(
  'SELECT s.title, b.protocol FROM Service s JOIN Broker b ON s'
);

console.log(results);
// {
//   results: [...],
//   count: 42,
//   executionTime: 3,
//   collection: 'services'
// }

// Validate query
const validation = await engine.validate(
  'SELECT * FROM Service WHERE title = "API"'
);

if (!validation.valid) {
  console.error(validation.error);
}

// Get translation (without execution)
const { collection, pipeline } = engine.translate(
  'SELECT * FROM Message WHERE operation = "publish"'
);

console.log(pipeline);
// [
//   { $match: { operation: 'publish' } },
//   { $project: { ... } }
// ]
```

### Direct Component Usage

```javascript
// Tokenize
const { Lexer } = require('./src/lexer/aaql-lexer');
const lexer = new Lexer('SELECT * FROM Service');
const tokens = lexer.tokenize();

// Parse
const { Parser } = require('./src/parser/aaql-parser');
const parser = new Parser();
const ast = parser.parse(tokens);

// Translate
const { QueryTranslator } = require('./src/translator/query-translator');
const translator = new QueryTranslator();
const { collection, pipeline } = translator.translate(ast);

// Execute with MongoDB
const { MongoClient } = require('mongodb');
const client = new MongoClient('mongodb://localhost:27017');
await client.connect();
const db = client.db('asyncapi-lab');
const results = await db.collection(collection).aggregate(pipeline).toArray();
```

### Extending AAQL

#### Add Custom Function

```javascript
// In query-translator.js
translateCustomFunction(fn) {
  if (fn.name === 'UPPER') {
    return { $toUpper: this.translateExpression(fn.args[0]) };
  }
  if (fn.name === 'CONCAT') {
    return { 
      $concat: fn.args.map(arg => this.translateExpression(arg))
    };
  }
}
```

#### Add Custom Operators

```javascript
// In parser.js
parseCustomOperator() {
  if (this.match('CONTAINS')) {
    return {
      type: 'BinaryExpression',
      operator: 'CONTAINS',
      left: this.parseExpression(),
      right: this.parseExpression()
    };
  }
}
```

## 🏗️ Architecture

### Query Pipeline

```
AAQL Query String
    ↓
Lexer (Tokenization)
    ↓ tokens[]
Parser (AST Generation)
    ↓ AST
QueryTranslator (MongoDB Pipeline)
    ↓ { collection, pipeline }
MongoDB Aggregation
    ↓
Results
```

### Key Components

1. **Lexer** (`src/lexer/aaql-lexer.js`)
   - Tokenizes AAQL query strings
   - Handles keywords, identifiers, operators, literals
   - 200+ lines

2. **Parser** (`src/parser/aaql-parser.js`)
   - Builds Abstract Syntax Tree (AST)
   - Recursive descent parser
   - Supports SELECT, WHERE, JOIN, ORDER BY
   - 600+ lines

3. **QueryTranslator** (`src/translator/query-translator.js`)
   - Translates AST to MongoDB aggregation pipeline
   - Handles optimization (pre-match, index selection)
   - Wildcard expansion (content-type, status codes)
   - 750+ lines

4. **QueryEngine** (`src/engine/query-engine.js`)
   - Orchestrates: lex → parse → translate → execute
   - Integrates metrics tracking
   - Provides validation
   - 265 lines

5. **MetadataExtractor** (`src/processors/metadata-extractor.js`)
   - Extracts 12 AAQL tables from AsyncAPI documents
   - Normalizes data for querying
   - 585 lines

6. **SemanticReasoner** (`src/utils/semantic-reasoner.js`)
   - Schema.org ontology reasoning
   - Transitive `rdfs:subClassOf` closure
   - 200+ lines

## 🤝 Contributing

### Development Setup

```bash
# Fork and clone
git clone https://github.com/your-username/asyncapi-mongo-lab.git
cd asyncapi-mongo-lab

# Install dependencies  
npm install

# Run tests
npm test

# Start development server
npm run server
```

### Pull Request Process

1. Create a feature branch (`git checkout -b feature/amazing-feature`)
2. Make your changes
3. Add tests for new functionality
4. Ensure all tests pass (`npm test`)
5. Commit your changes (`git commit -m 'Add amazing feature'`)
6. Push to branch (`git push origin feature/amazing-feature`)
7. Open a Pull Request

### Code Style

- Use ES6+ features
- Follow existing code structure
- Add JSDoc comments for public APIs
- Keep functions focused and testable
- Use meaningful variable names

### Adding Tests

```javascript
// Example test
describe('My Feature', () => {
  test('should do something', () => {
    const result = myFunction('input');
    expect(result).toBe('expected');
  });
});
```

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- **AsyncAPI Initiative** - AsyncAPI specification
- **MongoDB** - Database platform
- **Schema.org** - Semantic web ontology
- Inspired by OAQL (OpenAPI Query Language)

## 📞 Support

- **Issues**: [GitHub Issues](https://github.com/your-username/asyncapi-mongo-lab/issues)
- **Discussions**: [GitHub Discussions](https://github.com/your-username/asyncapi-mongo-lab/discussions)
- **Email**: your-email@example.com

## 🗺️ Roadmap

- [ ] GraphQL API endpoint
- [ ] Query result caching
- [ ] Real-time query subscriptions
- [ ] Support for AsyncAPI 3.0
- [ ] Query builder UI
- [ ] More semantic annotation types
- [ ] Distributed query execution
- [ ] Query optimization hints

---

**Built with ❤️ for the AsyncAPI community**

### 1. AsyncAPI Processing

The `AsyncAPIProcessor` class handles:
- Loading AsyncAPI files (YAML/JSON)
- Parsing and validation
- Format conversion
- Data normalization for MongoDB

```javascript
const processor = new AsyncAPIProcessor();
const result = await processor.processAsyncAPIFile('path/to/asyncapi.yaml');
```

### 2. MongoDB Operations

The `MongoService` class provides:
- Document insertion
- Query operations
- Updates and deletions
- Search functionality
- Statistics and aggregations

```javascript
const mongoService = new MongoService();
await mongoService.connect();

// Insert document across normalized and original collections
const result = await mongoService.insertAsyncAPIDocument({
  original: JSON.stringify(asyncAPISpec, null, 2),
  normalized: normalizedData
});

// Find documents
const docs = await mongoService.findDocumentsByProtocol('mqtt');

// Search
const results = await mongoService.searchAsyncAPIDocuments('user');
```

### 3. CRUD Operations

**Create (Insert)**
```javascript
const insertResult = await mongoService.insertAsyncAPIDocument({
  original: asyncAPIContentAsString,
  normalized: asyncAPIData
});
```

**Read (Find)**
```javascript
// Find all
const allDocs = await mongoService.getAllAsyncAPIDocuments();

// Find by criteria
const mqttDocs = await mongoService.findDocumentsByProtocol('mqtt');

// Search by text
const userDocs = await mongoService.searchAsyncAPIDocuments('user');
```

**Update**
```javascript
const updateResult = await mongoService.updateAsyncAPIDocument(
  documentId,
  { 'summary.description': 'Updated description' }
);
```

**Delete**
```javascript
const deleteResult = await mongoService.deleteAsyncAPIDocument(documentId);
```

## 🔍 Query Examples

### Basic Queries

```javascript
// Find by protocol
const wsDocs = await mongoService.findDocumentsByProtocol('ws');

// Find by version
const v1Docs = await mongoService.findDocumentsByVersion('1.0.0');

// Search by text
const searchResults = await mongoService.searchAsyncAPIDocuments('sensor');
```

### Advanced Queries

```javascript
// Complex criteria
const complexDocs = await mongoService.findAsyncAPIDocuments({
  'summary.channelsCount': { $gt: 2 },
  'summary.serversCount': { $gte: 1 }
});

// Date range
const recentDocs = await mongoService.findAsyncAPIDocuments({
  'summary.createdAt': { $gte: new Date('2023-01-01') }
});
```

### Aggregation Examples

```javascript
// Group by protocol
const protocolStats = await collection.aggregate([
  {
    $group: {
      _id: '$summary.protocol',
      count: { $sum: 1 },
      avgChannels: { $avg: '$summary.channelsCount' }
    }
  },
  { $sort: { count: -1 } }
]).toArray();
```

## 📊 Sample Data

The project includes two sample AsyncAPI specifications:

1. **User Service API** (`sample-asyncapi.yaml`)
   - WebSocket protocol
   - User management operations
   - Real-time notifications

2. **MQTT Broker API** (`sample-asyncapi.json`)
   - MQTT protocol
   - IoT device communication
   - Sensor data handling

## 🧪 Testing

Run the test suite:
```bash
npm test
```

The tests cover:
- AsyncAPI processing functionality
- MongoDB service operations
- Error handling scenarios

## 🚨 Troubleshooting

### Common Issues

**MongoDB Connection Error**
```
❌ MongoDB connection error: connect ECONNREFUSED 127.0.0.1:27017
```
- Ensure MongoDB is running locally
- Check your connection string in `.env`
- Verify MongoDB service status

**AsyncAPI Parsing Error**
```
❌ Error parsing AsyncAPI: Invalid AsyncAPI document
```
- Check AsyncAPI file format
- Ensure file is valid YAML/JSON
- Verify AsyncAPI version compatibility

**Permission Errors**
```
❌ Error: EACCES permission denied
```
- Check file permissions
- Ensure MongoDB user has proper access
- Verify database connection credentials

### Debug Mode

Enable debug logging:
```bash
LOG_LEVEL=debug npm start
```

## 📈 Performance Tips

1. **Use Indexes**: The setup script creates indexes for common query patterns
2. **Limit Results**: Use `limit` option for large result sets
3. **Project Fields**: Use projection to return only needed fields
4. **Batch Operations**: Use bulk operations for multiple documents

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests for new functionality
5. Submit a pull request

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

## 🙏 Acknowledgments

- [AsyncAPI](https://www.asyncapi.com/) for the specification standard
- [MongoDB](https://www.mongodb.com/) for the database technology
- [Node.js](https://nodejs.org/) for the runtime environment

## 📞 Support

If you encounter any issues or have questions:
1. Check the troubleshooting section
2. Review the code examples
3. Open an issue on GitHub
4. Check the AsyncAPI and MongoDB documentation

---

**Happy Learning! 🎉**

This lab provides a solid foundation for understanding both AsyncAPI processing and MongoDB operations. Experiment with the code, modify the sample data, and explore different query patterns to deepen your understanding.
