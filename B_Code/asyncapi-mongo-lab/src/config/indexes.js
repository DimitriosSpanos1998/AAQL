/**
 * MongoDB Index Configuration
 * 
 * Defines comprehensive indexing strategy for all AAQL collections
 * Based on:
 * - AAQL table schema definitions (src/schema/aaql-tables.js)
 * - Common query patterns from thesis Section 5.5
 * - Advanced features (statusCode ranges, contentType wildcards)
 * 
 * Reference: Thesis lines 2300-2500 (Database Optimization)
 */

/**
 * Index definitions for all collections
 * Each index includes:
 * - fields: field names and sort order (1=ascending, -1=descending)
 * - options: MongoDB index options (unique, sparse, etc.)
 * - purpose: Why this index exists (for documentation)
 */
const INDEX_DEFINITIONS = {
  // Service Collection Indexes
  services: [
    {
      fields: { id: 1 },
      options: { unique: true },
      purpose: 'Unique service identifier lookup',
    },
    {
      fields: { title: 1 },
      options: {},
      purpose: 'Service discovery by title (WHERE title = ...)',
    },
    {
      fields: { version: 1 },
      options: {},
      purpose: 'Version filtering',
    },
    {
      fields: { title: 1, version: 1 },
      options: {},
      purpose: 'Compound index for title+version queries',
    },
    {
      fields: { asyncapiVersion: 1 },
      options: {},
      purpose: 'AsyncAPI spec version filtering',
    },
  ],

  // Broker Collection Indexes
  brokers: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with Broker (most common join)',
    },
    {
      fields: { protocol: 1 },
      options: {},
      purpose: 'Filter by protocol (mqtt, kafka, amqp, etc.)',
    },
    {
      fields: { host: 1 },
      options: {},
      purpose: 'Filter by broker host',
    },
    {
      fields: { serviceId: 1, protocol: 1 },
      options: {},
      purpose: 'Compound: service + protocol queries',
    },
    {
      fields: { name: 1 },
      options: {},
      purpose: 'Broker name lookup',
    },
  ],

  // Channel Collection Indexes
  channels: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with Channel',
    },
    {
      fields: { name: 1 },
      options: {},
      purpose: 'Channel name lookup (WHERE name = ...)',
    },
    {
      fields: { serviceId: 1, name: 1 },
      options: { unique: true },
      purpose: 'Unique channel per service',
    },
    {
      fields: { hasPub: 1 },
      options: { sparse: true },
      purpose: 'Find channels supporting publish',
    },
    {
      fields: { hasSub: 1 },
      options: { sparse: true },
      purpose: 'Find channels supporting subscribe',
    },
    {
      fields: { tags: 1 },
      options: {},
      purpose: 'Filter by channel tags',
    },
  ],

  // Message Collection Indexes
  messages: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with Message',
    },
    {
      fields: { channelName: 1 },
      options: {},
      purpose: 'JOIN Channel with Message',
    },
    {
      fields: { operation: 1 },
      options: {},
      purpose: 'Filter by operation (pub/sub)',
    },
    {
      fields: { serviceId: 1, channelName: 1 },
      options: {},
      purpose: 'Compound: service + channel',
    },
    {
      fields: { serviceId: 1, operation: 1 },
      options: {},
      purpose: 'Compound: service + operation',
    },
    {
      fields: { contentType: 1 },
      options: {},
      purpose: 'Filter by content type (with wildcard expansion)',
    },
    {
      fields: { statusCode: 1 },
      options: { sparse: true },
      purpose: 'Filter by status code (with range expansion)',
    },
    {
      fields: { name: 1 },
      options: {},
      purpose: 'Message name lookup',
    },
  ],

  // MessageContent Collection Indexes
  message_contents: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with MessageContent',
    },
    {
      fields: { channelName: 1 },
      options: {},
      purpose: 'JOIN Channel with MessageContent',
    },
    {
      fields: { contentType: 1 },
      options: {},
      purpose: 'Content type filtering (with wildcard expansion)',
    },
    {
      fields: { serviceId: 1, channelName: 1, contentType: 1 },
      options: {},
      purpose: 'Compound: full message content lookup',
    },
  ],

  // SchemaDefinition Collection Indexes
  schema_definitions: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with SchemaDefinition',
    },
    {
      fields: { schemaName: 1 },
      options: {},
      purpose: 'Schema name lookup',
    },
    {
      fields: { serviceId: 1, schemaName: 1 },
      options: {},
      purpose: 'Compound: service + schema name',
    },
    {
      fields: { type: 1 },
      options: {},
      purpose: 'Filter by JSON Schema type (object, array, string, etc.)',
    },
    {
      fields: { 'x-refersTo': 1 },
      options: { sparse: true },
      purpose: 'Semantic annotation queries (with reasoning)',
    },
    {
      fields: { 'x-kindOf': 1 },
      options: { sparse: true },
      purpose: 'Semantic annotation queries (with reasoning)',
    },
    {
      fields: { schemaRef: 1 },
      options: { sparse: true },
      purpose: 'Schema reference lookups',
    },
  ],

  // SchemaProperty Collection Indexes
  schema_properties: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with SchemaProperty',
    },
    {
      fields: { schemaName: 1 },
      options: {},
      purpose: 'JOIN SchemaDefinition with SchemaProperty',
    },
    {
      fields: { propertyName: 1 },
      options: {},
      purpose: 'Property name lookup',
    },
    {
      fields: { serviceId: 1, schemaName: 1 },
      options: {},
      purpose: 'Compound: service + schema',
    },
    {
      fields: { serviceId: 1, schemaName: 1, propertyName: 1 },
      options: {},
      purpose: 'Compound: full property path',
    },
    {
      fields: { type: 1 },
      options: {},
      purpose: 'Filter by property type',
    },
    {
      fields: { required: 1 },
      options: { sparse: true },
      purpose: 'Find required properties',
    },
    {
      fields: { 'x-refersTo': 1 },
      options: { sparse: true },
      purpose: 'Semantic annotation queries',
    },
    {
      fields: { 'x-kindOf': 1 },
      options: { sparse: true },
      purpose: 'Semantic annotation queries',
    },
  ],

  // SchemaItem Collection Indexes
  schema_items: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with SchemaItem',
    },
    {
      fields: { schemaName: 1 },
      options: {},
      purpose: 'JOIN SchemaDefinition with SchemaItem',
    },
    {
      fields: { serviceId: 1, schemaName: 1 },
      options: {},
      purpose: 'Compound: service + schema for array items',
    },
    {
      fields: { type: 1 },
      options: {},
      purpose: 'Filter by item type',
    },
  ],

  // Parameter Collection Indexes
  parameters: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with Parameter',
    },
    {
      fields: { channelName: 1 },
      options: {},
      purpose: 'JOIN Channel with Parameter',
    },
    {
      fields: { parameterName: 1 },
      options: {},
      purpose: 'Parameter name lookup',
    },
    {
      fields: { serviceId: 1, channelName: 1 },
      options: {},
      purpose: 'Compound: service + channel',
    },
    {
      fields: { type: 1 },
      options: {},
      purpose: 'Filter by parameter type',
    },
  ],

  // Tag Collection Indexes
  tags: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with Tag',
    },
    {
      fields: { name: 1 },
      options: {},
      purpose: 'Tag name lookup',
    },
    {
      fields: { serviceId: 1, name: 1 },
      options: { unique: true },
      purpose: 'Unique tag per service',
    },
  ],

  // Security Collection Indexes
  security: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with Security',
    },
    {
      fields: { name: 1 },
      options: {},
      purpose: 'Security scheme name lookup',
    },
    {
      fields: { type: 1 },
      options: {},
      purpose: 'Filter by security type (apiKey, http, oauth2, etc.)',
    },
    {
      fields: { serviceId: 1, name: 1 },
      options: { unique: true },
      purpose: 'Unique security scheme per service',
    },
  ],

  // SecurityScope Collection Indexes
  security_scopes: [
    {
      fields: { serviceId: 1 },
      options: {},
      purpose: 'JOIN Service with SecurityScope',
    },
    {
      fields: { securitySchemeName: 1 },
      options: {},
      purpose: 'JOIN Security with SecurityScope',
    },
    {
      fields: { name: 1 },
      options: {},
      purpose: 'Scope name lookup',
    },
    {
      fields: { serviceId: 1, securitySchemeName: 1 },
      options: {},
      purpose: 'Compound: service + scheme',
    },
    {
      fields: { serviceId: 1, securitySchemeName: 1, name: 1 },
      options: { unique: true },
      purpose: 'Unique scope per scheme',
    },
  ],
};

/**
 * Get all indexes for a specific collection
 */
function getIndexesForCollection(collectionName) {
  return INDEX_DEFINITIONS[collectionName] || [];
}

/**
 * Get all collection names with indexes
 */
function getAllCollections() {
  return Object.keys(INDEX_DEFINITIONS);
}

/**
 * Count total number of indexes across all collections
 */
function getTotalIndexCount() {
  return Object.values(INDEX_DEFINITIONS).reduce((sum, indexes) => sum + indexes.length, 0);
}

module.exports = {
  INDEX_DEFINITIONS,
  getIndexesForCollection,
  getAllCollections,
  getTotalIndexCount,
};
