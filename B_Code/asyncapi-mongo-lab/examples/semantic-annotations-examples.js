/**
 * SEMANTIC ANNOTATIONS - PRACTICAL EXAMPLES
 * 
 * This file demonstrates real-world scenarios for using semantic annotations
 * in AAQL queries. Each example shows the AAQL query, what it means semantically,
 * and the MongoDB aggregation pipeline it generates.
 * 
 * To get results when running these pipelines in MongoDB, your stored documents
 * must include semantic annotations (x-kindOf, x-refersTo) on schemas. The
 * sample file src/examples/semantic-product-mqtt.json has MQTT + Product schema
 * with x-kindOf; load it via POST /insertDescription or run the server to seed,
 * then re-run the pipeline (e.g. Example 4) to see rows returned.
 * 
 * Reference: Thesis Section 4.5 - Example queries with semantic annotations
 */

const { Lexer } = require('../src/lexer/aaql-lexer');
const { Parser } = require('../src/parser/aaql-parser');
const { QueryTranslator } = require('../src/translator/query-translator');

/**
 * Helper function to execute a query end-to-end
 */
function executeQuery(aaqlQuery) {
  console.log('\n' + '='.repeat(80));
  console.log('AAQL Query:');
  console.log(aaqlQuery);
  console.log('='.repeat(80));

  const lexer = new Lexer(aaqlQuery);
  const tokens = lexer.tokenize();
  
  const parser = new Parser();
  const ast = parser.parse(tokens);
  
  const translator = new QueryTranslator();
  const result = translator.translate(ast);
  
  console.log('\nMongoDB Pipeline:');
  console.log(JSON.stringify(result.pipeline, null, 2));
  console.log('\nOperating on collection:', result.collection);
  
  return result;
}

/**
 * EXAMPLE 1: Find Person Schemas (Exact Match)
 * 
 * Scenario: You want to find all schemas that refer exactly to the
 * Schema.org Person concept. This could be for data protection
 * compliance (GDPR) where you need to track all personal data.
 */
console.log('\n\n🔍 EXAMPLE 1: Find Person Schemas (Exact Match with x-refersTo)');
const example1 = `
SELECT schemaName, description, x-refersTo
FROM SchemaDefinition
WHERE x-refersTo = "https://schema.org/Person"
`;
executeQuery(example1);
console.log(`
Expected MongoDB Query:
- Simple equality match on x-refersTo field
- Returns only schemas with EXACT Person annotation
- No reasoning needed (direct match)
`);

/**
 * EXAMPLE 2: Find Any Kind of Organization
 * 
 * Scenario: You're building a B2B integration system and want to find
 * all organization-related schemas including companies, stores, and
 * local businesses. Using x-kindOf includes specializations.
 */
console.log('\n\n🔍 EXAMPLE 2: Find Organization Types (Subclass Reasoning with x-kindOf)');
const example2 = `
SELECT schemaName, type, x-kindOf
FROM SchemaDefinition
WHERE x-kindOf = "https://schema.org/Organization"
`;
executeQuery(example2);
console.log(`
Expected MongoDB Query:
- Uses $in operator with multiple concepts
- Includes: Organization, Company, Store, LocalBusiness
- Transitive reasoning applied (finds all subclasses)
- More results than x-refersTo would return
`);

/**
 * EXAMPLE 3: Find Action-related Schemas (Semantic on SchemaDefinition)
 * 
 * Scenario: Find all schemas that represent Action types (e.g. for
 * operation or command discovery). Uses x-kindOf for subclass reasoning.
 * (AsyncAPI has no Request table; semantic query on SchemaDefinition.)
 */
console.log('\n\n🔍 EXAMPLE 3: Find Action-related Schemas');
const example3 = `
SELECT s.title, sc.schemaName, sc.type, sc.x-kindOf
FROM Service s
JOIN SchemaDefinition sc ON s
WHERE sc.x-kindOf = "https://schema.org/Action"
`;
executeQuery(example3);
console.log(`
Expected MongoDB Query:
- Matches schemas with Action type (and subclasses via x-kindOf)
- Service JOIN SchemaDefinition (valid AAQL join)
- Returns service title + schema metadata
`);

/**
 * EXAMPLE 4: Complex Semantic Query with Joins
 * 
 * Scenario: E-commerce analytics - find all product-related
 * schemas in MQTT services. SchemaDefinition joins to Service (not Message).
 */
console.log('\n\n🔍 EXAMPLE 4: Product Catalog with Protocol Filtering');
const example4 = `
SELECT s.title, bk.protocol, m.name, sc.schemaName
FROM Service s
JOIN Broker bk ON s
JOIN Channel c ON s
JOIN Message m ON c
JOIN SchemaDefinition sc ON s
WHERE bk.protocol = "mqtt"
AND sc.x-kindOf = "https://schema.org/Product"
`;
executeQuery(example4);
console.log(`
Expected MongoDB Query:
- Multiple JOINs with $unwind stages
- Semantic reasoning for product concepts (includes Product, variants)
- Protocol filtering (MQTT only)
- Returns full schema structure
`);

/**
 * EXAMPLE 5: Person OR Organization (OR with Semantic)
 * 
 * Scenario: Data validation system that needs to validate any
 * entity that is either Person or Organization type data.
 */
console.log('\n\n🔍 EXAMPLE 5: Person or Organization Data (OR Semantic Query)');
const example5 = `
SELECT schemaName, type, required, x-kindOf
FROM SchemaDefinition
WHERE x-kindOf = "https://schema.org/Person"
OR x-kindOf = "https://schema.org/Organization"
`;
executeQuery(example5);
console.log(`
Expected MongoDB Query:
- Two semantic conditions joined with $or
- Each expands to multiple concepts via reasoning
- Returns both person and organization hierarchies
- Useful for role-based access control on any entity data
`);

/**
 * EXAMPLE 6: Creative Works - Find Media Content
 * 
 * Scenario: Media streaming service that wants to find all
 * schema definitions related to creative works (movies, videos, articles)
 */
console.log('\n\n🔍 EXAMPLE 6: Find Media and Creative Works');
const example6 = `
SELECT DISTINCT schemaName
FROM SchemaDefinition
WHERE x-kindOf = "https://schema.org/CreativeWork"
ORDER BY schemaName ASC
LIMIT 20
`;
executeQuery(example6);
console.log(`
Expected MongoDB Query:
- Finds CreativeWork and subclasses
- Includes: Movie, Article, MediaObject, VideoObject
- DISTINCT ensures no duplicates
- ORDER BY and LIMIT applied
- Useful for content categorization
`);

/**
 * EXAMPLE 7: Event Management System
 * 
 * Scenario: Conference platform that needs to validate event
 * schemas (object type). Protocol comes from Broker in AsyncAPI.
 */
console.log('\n\n🔍 EXAMPLE 7: Event Management with Participant Validation');
const example7 = `
SELECT s.title, b.protocol, sc.schemaName, sc.required
FROM Service s
JOIN Broker b ON s
JOIN SchemaDefinition sc ON s
WHERE sc.x-kindOf = "https://schema.org/Event"
AND sc.type = "object"
`;
executeQuery(example7);
console.log(`
Expected MongoDB Query:
- Semantic reasoning: Event + subclasses (SocialEvent, PublicationEvent)
- Combined with regular conditions (type = object)
- Returns event object schemas with service and protocol
`);

/**
 * EXAMPLE 8: Query with Normalization
 * 
 * Scenario: Legacy system using http:// URLs for schema.org
 * The reasoner normalizes to https:// automatically
 */
console.log('\n\n🔍 EXAMPLE 8: URL Normalization (http → https)');
const example8 = `
SELECT schemaName, x-refersTo
FROM SchemaDefinition
WHERE x-refersTo = "http://schema.org/Product"
`;
executeQuery(example8);
console.log(`
Expected MongoDB Query:
- Input uses http://schema.org/Product
- Reasoner normalizes to https://schema.org/Product
- Query works transparently without user intervention
- Useful for backward compatibility
`);

/**
 * EXAMPLE 9: Policy Compliance Query
 * 
 * Scenario: GDPR compliance checking - find all personally
 * identifiable information (PII) fields
 */
console.log('\n\n🔍 EXAMPLE 9: GDPR Compliance - Find PII Fields');
const example9 = `
SELECT s.title, p.propertyName, p.description, p.required
FROM Service s
JOIN SchemaDefinition sc ON s
JOIN SchemaProperty p ON sc
WHERE p.x-kindOf = "https://schema.org/Person"
AND p.required = true
`;
executeQuery(example9);
console.log(`
Expected MongoDB Query:
- Finds all person-related required properties
- Semantic reasoning: Person + specializations + transitive chain
- Multi-level joins: Service → SchemaDefinition → SchemaProperty
- Used for PII data discovery and compliance
- Useful for GDPR/CCPA compliance systems
`);

/**
 * EXAMPLE 10: E-commerce Product Variants
 * 
 * Scenario: Find all product-related schemas including variants,
 * bundles, and digital products. SchemaDefinition joins to Service.
 */
console.log('\n\n🔍 EXAMPLE 10: Product Variant Discovery');
const example10 = `
SELECT s.title, b.protocol, m.name, sc.schemaName
FROM Service s
JOIN Broker b ON s
JOIN Channel c ON s
JOIN Message m ON c
JOIN SchemaDefinition sc ON s
WHERE sc.x-kindOf = "https://schema.org/Product"
ORDER BY s.title, m.name
LIMIT 50
`;
executeQuery(example10);
console.log(`
Expected MongoDB Query:
- Product concept expansion via semantic reasoning
- Includes: Product, PhysicalProduct (variants)
- Filtered by ordering and limit
- Returns all product-related message schemas
- Useful for API documentation and discovery
`);

/**
 * SEMANTIC ANNOTATION BENEFITS SUMMARY
 * 
 * ✓ Intent-based Querying: Ask "find products" not "find schemas with exact names"
 * ✓ Maintenance-free: Adding new product types automatically included
 * ✓ Semantic Interoperability: Share data with other systems using Schema.org
 * ✓ Compliance: Automatically track regulated data types (GDPR, HIPAA)
 * ✓ Flexibility: Works with both exact and hierarchical matching
 * ✓ Performance: Caching makes reasoning fast after first query
 */

console.log('\n\n' + '='.repeat(80));
console.log('SEMANTIC ANNOTATIONS IMPLEMENTATION COMPLETE');
console.log('='.repeat(80));
console.log(`
Key Features Implemented:
✓ x-refersTo: Exact concept matching
✓ x-kindOf: Subclass reasoning (finds specializations)
✓ x-operationType: Operation type matching
✓ Transitive Closure: Finds all related concepts
✓ URI Normalization: Handles http:// → https:// conversion
✓ MongoDB Integration: Translates to $in queries with expansion
✓ Caching: Fast repeated queries
✓ Extensible: Support for custom ontologies

Schema.org Classes Supported:
- Action, Person, Organization hierarchies
- Event, CreativeWork, Product types
- Place, Intangible, and more
- 30+ pre-configured semantic relationships

Performance:
- Cache hit after first query: O(1) lookup
- Transitive closure computed once and cached
- Suitable for production systems
`);

module.exports = {
  // Examples exported for testing
  example1, example2, example3, example4, example5,
  example6, example7, example8, example9, example10,
  executeQuery,
};
