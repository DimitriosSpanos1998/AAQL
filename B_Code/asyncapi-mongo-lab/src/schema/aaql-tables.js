/**
 * AAQL Table Schema Definitions
 * 
 * Defines the 12 tables of the AsyncAPI Query Language (AAQL),
 * adapted from OAQL2 concepts for event-driven AsyncAPI documents.
 * 
 * These tables map AsyncAPI structures to queryable, normalized fields.
 */

/**
 * Service Table
 * Contains general metadata about the AsyncAPI service
 * Maps: info, externalDocs, defaultContentType
 */
const Service = {
  name: 'Service',
  fields: {
    // Service identification
    id: { type: 'string', description: 'Unique service document ID (auto-generated)', indexed: true },
    title: { type: 'string', description: 'Service title from info.title' },
    version: { type: 'string', description: 'Service version from info.version' },

     // Core metadata – aligned with AsyncAPI Explorer view
    description: { type: 'string', description: 'Service description' },
    defaultContentType: { type: 'string', description: 'Default content type for all messages' },
    asyncapiVersion: { type: 'string', description: 'AsyncAPI specification version' },
    termsOfService: { type: 'string', description: 'Terms of service URL' },

    // Contact info
    contactName: { type: 'string', description: 'Contact name from info.contact' },
    contactEmail: { type: 'string', description: 'Contact email' },
    contactUrl: { type: 'string', description: 'Contact URL' },

    // License info
    licenseName: { type: 'string', description: 'License name' },
    licenseUrl: { type: 'string', description: 'License URL' },

    // External docs (from spec.externalDocs)
    extDocsDescription: { type: 'string', description: 'External documentation description' },
    extDocsUrl: { type: 'string', description: 'External documentation URL' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['id', 'title', 'version', 'asyncapiVersion'],
  },
  count: 1, // One entry per AsyncAPI document
};

/**
 * Broker Table
 * Contains broker/server connection information
 * Maps: servers object
 */
const Broker = {
  name: 'Broker',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    name: { type: 'string', description: 'Broker/server name/key' },
    url: { type: 'string', description: 'Broker URL (v2.x full URL or synthesised from host in v3)' },
    host: { type: 'string', description: 'Broker host extracted from URL (or host field in v3)', indexed: true },
    port: { type: 'number', description: 'Broker port extracted from URL' },
    protocol: { type: 'string', description: 'Protocol: mqtt, kafka, amqp, ws, wss, etc.', indexed: true },
    protocolVersion: { type: 'string', description: 'Protocol version' },
    description: { type: 'string', description: 'Broker description' },

    // Security & variables – aligned with AsyncAPI Explorer Server view
    security: { type: 'any[]', description: 'Security requirement objects applied to this server' },
    securitySchemes: { type: 'any[]', description: 'Resolved security schemes for this server' },
    variables: { type: 'any', description: 'URL variables for broker connection' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'protocol', 'host', 'name'],
  },
};

/**
 * Channel Table
 * Represents message channels (pub/sub topics/subjects)
 * Maps: channels object
 */
const Channel = {
  name: 'Channel',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    name: { type: 'string', description: 'Channel name/topic', indexed: true },
    description: { type: 'string', description: 'Channel description' },

    // AsyncAPI Explorer-aligned fields
    servers: { type: 'any', description: 'Servers associated with this channel' },
    parameters: { type: 'string[]', description: 'Parameter names used in channel' },
    bindings: { type: 'any', description: 'Protocol-specific channel bindings' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'name', 'tags'],
  },
};

/**
 * Message Table
 * Represents individual messages (payload definitions)
 * One entry per publish/subscribe operation in a channel
 */
const Message = {
  name: 'Message',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    channelName: { type: 'string', description: 'Parent channel name', indexed: true },
    operation: { type: 'string', description: 'Operation: publish or subscribe', indexed: true },

    // OAQL2-style: method maps from operation (publish→post, subscribe→get) for Request-style queries
    method: { type: 'string', description: 'HTTP-style method: post (publish), get (subscribe)' },

    // Message view – aligned with AsyncAPI Explorer
    title: { type: 'string', description: 'Message title' },
    name: { type: 'string', description: 'Message name' },
    summary: { type: 'string', description: 'Message summary' },
    contentType: { type: 'string', description: 'Message content type' },
    schemaFormat: { type: 'string', description: 'Schema format for the payload' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'channelName', 'operation', 'name', 'contentType'],
  },
};

/**
 * MessageContent Table
 * Detailed content encoding and serialization info for messages
 * One entry per message content definition
 */
const MessageContent = {
  name: 'MessageContent',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    channelName: { type: 'string', description: 'Parent channel name' },
    operation: { type: 'string', description: 'publish or subscribe' },
    messageName: { type: 'string', description: 'Parent message name' },

    // Content encoding
    contentType: { type: 'string', description: 'MIME type' },
    contentEncoding: { type: 'string', description: 'Encoding: base64, etc.' },
    contentMediaType: { type: 'string', description: 'Media type for contentSchema' },
    contentSchema: { type: 'any', description: 'Schema for encoded content' },

    // Headers
    headers: { type: 'string[]', description: 'Header names in message' },

    // Custom extensions
    'x-.*': { type: 'any', description: 'Custom extension properties' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'channelName', 'contentType'],
  },
};

/**
 * SchemaDefinition Table
 * Schema objects describing data structures
 * Maps JSON Schema definitions used in messages, parameters, etc.
 */
const SchemaDefinition = {
  name: 'SchemaDefinition',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    schemaName: { type: 'string', description: 'Schema name/title', indexed: true },
    schemaRef: { type: 'string', description: 'Reference path (e.g., #/components/schemas/PetSchema)' },

    // Type info
    type: { type: 'string', description: 'JSON Schema type: object, array, string, number, boolean, etc.' },
    format: { type: 'string', description: 'Format: date, date-time, uuid, email, etc.' },

    // Value constraints
    const: { type: 'any', description: 'Constant value' },
    enum: { type: 'any[]', description: 'Enumerated values' },
    default: { type: 'any', description: 'Default value' },
    examples: { type: 'any[]', description: 'Example values' },

    // Numeric constraints
    minimum: { type: 'number', description: 'Minimum value (for numbers)' },
    maximum: { type: 'number', description: 'Maximum value' },
    exclusiveMinimum: { type: 'number', description: 'Exclusive minimum' },
    exclusiveMaximum: { type: 'number', description: 'Exclusive maximum' },
    multipleOf: { type: 'number', description: 'Value must be multiple of' },

    // String constraints
    minLength: { type: 'number', description: 'Minimum string length' },
    maxLength: { type: 'number', description: 'Maximum string length' },
    pattern: { type: 'string', description: 'Regex pattern' },

    // Array constraints
    minItems: { type: 'number', description: 'Minimum array length' },
    maxItems: { type: 'number', description: 'Maximum array length' },
    uniqueItems: { type: 'boolean', description: 'Array items must be unique' },

    // Object constraints
    minProperties: { type: 'number', description: 'Minimum object properties' },
    maxProperties: { type: 'number', description: 'Maximum object properties' },
    required: { type: 'string[]', description: 'Required property names' },

    // Metadata
    title: { type: 'string', description: 'Schema title' },
    description: { type: 'string', description: 'Schema description' },
    extDocsDescription: { type: 'string', description: 'External documentation description' },
    extDocsUrl: { type: 'string', description: 'External documentation URL' },
    deprecated: { type: 'boolean', description: 'Schema is deprecated' },
    readOnly: { type: 'boolean', description: 'Read-only schema' },
    writeOnly: { type: 'boolean', description: 'Write-only schema' },
    contentEncoding: { type: 'string', description: 'Content encoding' },
    contentMediaType: { type: 'string', description: 'Content media type' },
    contentType: { type: 'string', description: 'Content type' },
    xml: { type: 'any', description: 'XML metadata' },
    encoding: { type: 'any', description: 'Encoding metadata' },
    'x-collectionOn': { type: 'string', description: 'Collection property hint' },

    // Custom extensions (semantic annotations)
    'x-refersTo': { type: 'string', description: 'Semantic annotation: refers to concept URI' },
    'x-kindOf': { type: 'string', description: 'Semantic annotation: specialization of concept' },
    'x-mapsTo': { type: 'string', description: 'Semantic annotation: maps to another schema' },
    'x-.*': { type: 'any', description: 'Other custom extension properties' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'schemaName', 'schemaRef', 'type'],
  },
};

/**
 * SchemaProperty Table
 * Individual properties within object schemas
 * Maps: properties, patternProperties, etc. in Schema objects
 */
const SchemaProperty = {
  name: 'SchemaProperty',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    schemaName: { type: 'string', description: 'Parent schema name', indexed: true },
    propertyName: { type: 'string', description: 'Property name', indexed: true },

    // Type info
    type: { type: 'string', description: 'Property type' },
    format: { type: 'string', description: 'Property format' },

    // Constraints (same as SchemaDefinition)
    minimum: { type: 'number', description: 'Minimum value' },
    maximum: { type: 'number', description: 'Maximum value' },
    minLength: { type: 'number', description: 'Min length' },
    maxLength: { type: 'number', description: 'Max length' },
    pattern: { type: 'string', description: 'Regex pattern' },
    enum: { type: 'any[]', description: 'Enumerated values' },
    const: { type: 'any', description: 'Constant value' },
    default: { type: 'any', description: 'Default value' },
    examples: { type: 'any[]', description: 'Examples' },

    // Metadata
    title: { type: 'string', description: 'Property title' },
    description: { type: 'string', description: 'Property description' },
    extDocsDescription: { type: 'string', description: 'External documentation description' },
    extDocsUrl: { type: 'string', description: 'External documentation URL' },
    required: { type: 'boolean', description: 'Property is required' },
    deprecated: { type: 'boolean', description: 'Property is deprecated' },
    readOnly: { type: 'boolean', description: 'Read-only property' },
    writeOnly: { type: 'boolean', description: 'Write-only property' },
    contentEncoding: { type: 'string', description: 'Content encoding' },
    contentMediaType: { type: 'string', description: 'Content media type' },
    contentType: { type: 'string', description: 'Content type' },
    xml: { type: 'any', description: 'XML metadata' },
    encoding: { type: 'any', description: 'Encoding metadata' },
    'x-collectionOn': { type: 'string', description: 'Collection property hint' },

    // Custom extensions
    'x-refersTo': { type: 'string', description: 'Semantic annotation' },
    'x-kindOf': { type: 'string', description: 'Semantic annotation' },
    'x-.*': { type: 'any', description: 'Custom extension properties' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'schemaName', 'propertyName'],
  },
};

/**
 * SchemaItem Table
 * Array item schemas
 * Maps: items in Schema objects
 */
const SchemaItem = {
  name: 'SchemaItem',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    schemaName: { type: 'string', description: 'Parent array schema name', indexed: true },

    // Type info
    type: { type: 'string', description: 'Item type' },
    format: { type: 'string', description: 'Item format' },

    // Constraints
    minimum: { type: 'number', description: 'Minimum value' },
    maximum: { type: 'number', description: 'Maximum value' },
    minLength: { type: 'number', description: 'Min length' },
    maxLength: { type: 'number', description: 'Max length' },
    pattern: { type: 'string', description: 'Regex pattern' },
    enum: { type: 'any[]', description: 'Enumerated values' },
    default: { type: 'any', description: 'Default value' },

    // Metadata
    title: { type: 'string', description: 'Item title' },
    description: { type: 'string', description: 'Item description' },
    extDocsDescription: { type: 'string', description: 'External documentation description' },
    extDocsUrl: { type: 'string', description: 'External documentation URL' },
    deprecated: { type: 'boolean', description: 'Item is deprecated' },
    contentEncoding: { type: 'string', description: 'Content encoding' },
    contentMediaType: { type: 'string', description: 'Content media type' },
    contentType: { type: 'string', description: 'Content type' },
    xml: { type: 'any', description: 'XML metadata' },
    encoding: { type: 'any', description: 'Encoding metadata' },
    'x-collectionOn': { type: 'string', description: 'Collection property hint' },

    // Custom extensions
    'x-refersTo': { type: 'string', description: 'Semantic annotation' },
    'x-kindOf': { type: 'string', description: 'Semantic annotation' },
    'x-.*': { type: 'any', description: 'Custom extension properties' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'schemaName'],
  },
};

/**
 * Parameter Table
 * Channel parameters (variables in topic names)
 * Maps: channels.*.parameters
 */
const Parameter = {
  name: 'Parameter',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    channelName: { type: 'string', description: 'Parent channel name', indexed: true },
    parameterName: { type: 'string', description: 'Parameter name', indexed: true },

    // Type & constraints
    type: { type: 'string', description: 'Parameter type' },
    format: { type: 'string', description: 'Parameter format' },
    pattern: { type: 'string', description: 'Pattern constraint' },
    enum: { type: 'any[]', description: 'Allowed values' },

    // Metadata
    description: { type: 'string', description: 'Parameter description' },
    deprecated: { type: 'boolean', description: 'Parameter is deprecated' },

    // Schema reference
    schemaRef: { type: 'string', description: 'Reference to schema definition' },

    // Custom extensions
    'x-.*': { type: 'any', description: 'Custom extension properties' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'channelName', 'parameterName'],
  },
};

/**
 * Tag Table
 * Tags for categorizing channels and messages
 * Maps: tags array
 */
const Tag = {
  name: 'Tag',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    name: { type: 'string', description: 'Tag name', indexed: true },
    description: { type: 'string', description: 'Tag description' },

    // External docs
    extDocsDescription: { type: 'string', description: 'External documentation' },
    extDocsUrl: { type: 'string', description: 'External documentation URL' },

    // Custom extensions
    'x-.*': { type: 'any', description: 'Custom extension properties' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'name'],
  },
};

/**
 * Security Table
 * Security schemes and requirements
 * Maps: securitySchemes, security requirements
 */
const Security = {
  name: 'Security',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    name: { type: 'string', description: 'Security scheme name', indexed: true },
    type: { type: 'string', description: 'Security scheme type' },
    description: { type: 'string', description: 'Scheme description' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'name', 'type'],
  },
};

/**
 * SecurityScope Table
 * Individual OAuth2/OIDC scopes
 * Maps: referenced scopes in security schemes
 */
const SecurityScope = {
  name: 'SecurityScope',
  fields: {
    serviceId: { type: 'string', description: 'Reference to Service.id', indexed: true },
    securitySchemeName: { type: 'string', description: 'Parent security scheme name', indexed: true },
    name: { type: 'string', description: 'Scope name', indexed: true },
    description: { type: 'string', description: 'Scope description' },
  },
  mongodb: {
    collection: 'asyncapi_metadata',
    indexes: ['serviceId', 'securitySchemeName', 'name'],
  },
};

/**
 * All AAQL Tables
 */
const AAQL_TABLES = {
  Service,
  Broker,
  Channel,
  Message,
  MessageContent,
  SchemaDefinition,
  SchemaProperty,
  SchemaItem,
  Parameter,
  Tag,
  Security,
  SecurityScope,
};

/**
 * PREDEFINED JOIN CONDITIONS (Section 4.2 of Thesis)
 * Maps all valid table relationship pairs for AAQL
 * Each entry defines parent→child relationships and join paths
 * These eliminate the need for explicit join conditions in queries
 */
const JOIN_CONDITIONS = {
  // Service→Children (root level)
  'Service:Broker': {
    parent: 'Service',
    child: 'Broker',
    relation: 'one-to-many',
    path: 'Broker',
    leftJoin: true,
  },
  'Service:Channel': {
    parent: 'Service',
    child: 'Channel',
    relation: 'one-to-many',
    path: 'Channel',
    leftJoin: true,
  },
  'Service:Tag': {
    parent: 'Service',
    child: 'Tag',
    relation: 'one-to-many',
    path: 'Tag',
    leftJoin: true,
  },
  'Service:Security': {
    parent: 'Service',
    child: 'Security',
    relation: 'one-to-many',
    path: 'Security',
    leftJoin: true,
  },
  'Service:SchemaDefinition': {
    parent: 'Service',
    child: 'SchemaDefinition',
    relation: 'one-to-many',
    path: 'SchemaDefinition',
    leftJoin: true,
  },

  // Service→Message/MessageContent (OAQL2-style: Request/Response without explicit Channel)
  // Path goes through Channel so multi-segment path is used in translator
  'Service:Message': {
    parent: 'Service',
    child: 'Message',
    relation: 'one-to-many',
    path: 'Channel.Message',
    leftJoin: true,
  },
  'Service:MessageContent': {
    parent: 'Service',
    child: 'MessageContent',
    relation: 'one-to-many',
    path: 'Channel.Message.MessageContent',
    leftJoin: true,
  },

  // Channel→Children
  'Channel:Message': {
    parent: 'Channel',
    child: 'Message',
    relation: 'one-to-many',
    path: 'Message',
    leftJoin: true,
  },
  'Channel:Parameter': {
    parent: 'Channel',
    child: 'Parameter',
    relation: 'one-to-many',
    path: 'Parameter',
    leftJoin: true,
  },

  // Message→Children
  'Message:MessageContent': {
    parent: 'Message',
    child: 'MessageContent',
    relation: 'one-to-many',
    path: 'MessageContent',
    leftJoin: true,
  },
  'Message:SchemaDefinition': {
    parent: 'Message',
    child: 'SchemaDefinition',
    relation: 'one-to-many',
    path: 'SchemaDefinition',
    leftJoin: true,
  },
  'MessageContent:SchemaDefinition': {
    parent: 'MessageContent',
    child: 'SchemaDefinition',
    relation: 'one-to-many',
    path: 'SchemaDefinition',
    leftJoin: true,
  },

  // SchemaDefinition→Children
  'SchemaDefinition:SchemaProperty': {
    parent: 'SchemaDefinition',
    child: 'SchemaProperty',
    relation: 'one-to-many',
    path: 'SchemaProperty',
    leftJoin: true,
  },
  'SchemaDefinition:SchemaItem': {
    parent: 'SchemaDefinition',
    child: 'SchemaItem',
    relation: 'one-to-many',
    path: 'SchemaItem',
    leftJoin: true,
  },
  'Tag:SchemaDefinition': {
    parent: 'Tag',
    child: 'SchemaDefinition',
    relation: 'one-to-many',
    path: 'SchemaDefinition',
    leftJoin: true,
  },
  'Security:SecurityScope': {
    parent: 'Security',
    child: 'SecurityScope',
    relation: 'one-to-many',
    path: 'SecurityScope',
    leftJoin: true,
  },

  // SchemaProperty↔SchemaProperty (self-join with property keyword, Section 4.2)
  'SchemaProperty:SchemaProperty': {
    parent: 'SchemaProperty',
    child: 'SchemaProperty',
    relation: 'one-to-many',
    selfJoinType: 'property',
    leftJoin: true,
  },

  // SchemaItem↔SchemaItem (self-join with item keyword, Section 4.2)
  'SchemaItem:SchemaItem': {
    parent: 'SchemaItem',
    child: 'SchemaItem',
    relation: 'one-to-many',
    selfJoinType: 'item',
    leftJoin: true,
  },

};

module.exports = {
  AAQL_TABLES,
  Service,
  Broker,
  Channel,
  Message,
  MessageContent,
  SchemaDefinition,
  SchemaProperty,
  SchemaItem,
  Parameter,
  Tag,
  Security,
  SecurityScope,
  JOIN_CONDITIONS,
};
