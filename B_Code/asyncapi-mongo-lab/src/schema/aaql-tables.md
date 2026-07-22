# AAQL Table Schema Documentation

**AsyncAPI Query Language (AAQL)** Table Definitions  
Adapted from OAQL2 concepts for event-driven AsyncAPI documents

---

## Overview

AAQL defines **12 tables** that normalize AsyncAPI specifications into queryable entities. Unlike OAQL2 which targets REST/OpenAPI, AAQL targets event-driven APIs (MQTT, Kafka, WebSocket, AMQP, etc.).

| # | Table | Purpose | Entries per Document |
|---|-------|---------|----------------------|
| 1 | **Service** | Service metadata (title, version, contact) | 1 per AsyncAPI doc |
| 2 | **Broker** | Server/broker definitions | N (one per broker) |
| 3 | **Channel** | Message channels/topics | N (one per channel) |
| 4 | **Message** | Individual messages (pub/sub) | N (one per operation) |
| 5 | **MessageContent** | Message encoding details | N (one per content type) |
| 6 | **SchemaDefinition** | Root schema objects | N (one per schema) |
| 7 | **SchemaProperty** | Properties within object schemas | N (one per property) |
| 8 | **SchemaItem** | Array item schemas | N (one per array) |
| 9 | **Parameter** | Channel parameter definitions | N (one per parameter) |
| 10 | **Tag** | Tags for organization | N (one per tag) |
| 11 | **Security** | Security schemes | N (one per scheme) |
| 12 | **SecurityScope** | OAuth2/OIDC scopes | N (one per scope) |

---

## Table Schemas

### 1. Service Table

Maps service-level metadata from AsyncAPI info object.

**Key Fields:**
- `id` *(string, indexed)* – Auto-generated unique service ID
- `title` *(string)* – Service title
- `version` *(string)* – Service version
- `asyncapiVersion` *(string)* – AsyncAPI spec version (e.g., "2.6.0")
- `description` *(string)* – Service description
- `defaultContentType` *(string)* – Default MIME type for messages
- `contactName`, `contactEmail`, `contactUrl` *(string)* – Contact information
- `licenseName`, `licenseUrl` *(string)* – License info
- `termsOfService` *(string)* – Terms URL
- `extDocsUrl`, `extDocsDescription` *(string)* – External documentation

**MongoDB Collection:** `services`  
**Indexes:** `id`, `title`, `version`, `asyncapiVersion`

**Example Entry:**
```javascript
{
  id: "625186c88b441f42012f7dfd",
  title: "MQTT Broker API",
  version: "2.1.0",
  asyncapiVersion: "2.6.0",
  description: "This is a sample AsyncAPI specification for an MQTT broker",
  defaultContentType: "application/json",
  contactName: "IoT Team",
  contactEmail: "iot@example.com",
  // ...
}
```

---

### 2. Broker Table

Server/broker connection endpoints. Maps `servers` object.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `name` *(string, indexed)* – Broker name (e.g., "production", "development")
- `url` *(string)* – Full broker URL
- `protocol` *(string, indexed)* – Protocol: mqtt, kafka, amqp, ws, wss, http, etc.
- `protocolVersion` *(string)* – Protocol version (e.g., "5.0")
- `description` *(string)* – Broker description
- `host` *(string, indexed)* – Extracted host (e.g., "broker.example.com")
- `port` *(number)* – Extracted port (e.g., 1883)
- `securitySchemes` *(string[])* – Security scheme names
- `variables` *(any)* – URL variable values

**MongoDB Collection:** `brokers`  
**Indexes:** `serviceId`, `protocol`, `host`, `name`

**Example Entries:**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  name: "production",
  url: "mqtt://broker.example.com:1883",
  protocol: "mqtt",
  protocolVersion: "3.1.1",
  description: "Production MQTT broker",
  host: "broker.example.com",
  port: 1883
},
{
  serviceId: "625186c88b441f42012f7dfd",
  name: "secure",
  url: "mqtts://broker.example.com:8883",
  protocol: "mqtts",
  host: "broker.example.com",
  port: 8883
}
```

---

### 3. Channel Table

Message channels/topics in the AsyncAPI. Maps `channels` object.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `name` *(string, indexed)* – Channel name/topic (e.g., "sensors/{sensorId}/temperature")
- `description` *(string)* – Channel description
- `hasPub` *(boolean)* – Has publish operation
- `hasSub` *(boolean)* – Has subscribe operation
- `parameters` *(string[])* – Parameter names used in channel
- `tags` *(string[])* – Associated tags
- `extDocsUrl`, `extDocsDescription` *(string)* – External documentation

**MongoDB Collection:** `channels`  
**Indexes:** `serviceId`, `name`, `tags`

**Example Entry:**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  name: "sensors/{sensorId}/temperature",
  description: "Channel for temperature sensor data",
  hasPub: true,
  hasSub: false,
  parameters: ["sensorId"],
  tags: ["sensor", "iot"]
}
```

---

### 4. Message Table

Individual messages within publish/subscribe operations.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `channelName` *(string, indexed)* – Parent channel name
- `operation` *(string, indexed)* – "publish" or "subscribe"
- `name` *(string)* – Message name
- `messageId` *(string)* – Message ID
- `description` *(string)* – Message description
- `contentType` *(string, indexed)* – MIME type (e.g., "application/json")
- `schemaRef` *(string)* – Reference to schema (e.g., "#/components/schemas/TemperatureData")
- `tags` *(string[])* – Message tags
- `examples` *(any[])* – Example payloads

**MongoDB Collection:** `messages`  
**Indexes:** `serviceId`, `channelName`, `operation`, `name`, `contentType`

**Example Entry:**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  channelName: "sensors/{sensorId}/temperature",
  operation: "publish",
  name: "TemperatureData",
  description: "Temperature measurement from a sensor",
  contentType: "application/json",
  schemaRef: "#/components/schemas/TemperatureData",
  tags: ["sensor", "measurement"]
}
```

---

### 5. MessageContent Table

Detailed encoding and header information for message content.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `channelName` *(string)* – Parent channel name
- `operation` *(string)* – "publish" or "subscribe"
- `messageName` *(string)* – Parent message name
- `contentType` *(string, indexed)* – MIME type
- `contentEncoding` *(string)* – Encoding (e.g., "base64")
- `headers` *(string[])* – Header names

**MongoDB Collection:** `message_contents`  
**Indexes:** `serviceId`, `channelName`, `contentType`

---

### 6. SchemaDefinition Table

Schema objects describing data types and structures. Maps JSON Schema definitions.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `schemaName` *(string, indexed)* – Schema name (e.g., "TemperatureData")
- `schemaRef` *(string)* – Reference path (e.g., "#/components/schemas/TemperatureData")
- `type` *(string, indexed)* – JSON Schema type: object, array, string, number, boolean
- `format` *(string)* – Format: date, date-time, uuid, email, largeNumber, int32, int64, float, double
- `description` *(string)* – Schema description
- `title` *(string)* – Schema title
- `deprecated` *(boolean)* – Is deprecated
- `readOnly` *(boolean)* – Read-only schema
- `writeOnly` *(boolean)* – Write-only schema
- `required` *(string[])* – Required property names
- `enum` *(any[])* – Enumerated values
- `default` *(any)* – Default value
- `examples` *(any[])* – Example values
- `minimum`, `maximum` *(number)* – Numeric bounds
- `minLength`, `maxLength` *(number)* – String bounds
- `minItems`, `maxItems` *(number)* – Array bounds
- `pattern` *(string)* – Regex pattern
- `x-refersTo` *(string)* – **Semantic annotation**: refers to concept URI (for reasoning)
- `x-kindOf` *(string)* – **Semantic annotation**: specialization of concept
- `x-mapsTo` *(string)* – **Semantic annotation**: maps to another schema

**MongoDB Collection:** `schema_definitions`  
**Indexes:** `serviceId`, `schemaName`, `schemaRef`, `type`

**Example Entry:**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  schemaName: "TemperatureData",
  schemaRef: "#/components/schemas/TemperatureData",
  type: "object",
  description: "Temperature measurement with timestamp",
  title: "Temperature Measurement",
  required: ["temperature", "timestamp"],
  examples: [
    { temperature: 23.5, timestamp: "2026-02-11T10:30:00Z", unit: "Celsius" }
  ]
}
```

---

### 7. SchemaProperty Table

Properties within object schemas. One entry per property in `properties`, `patternProperties`, etc.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `schemaName` *(string, indexed)* – Parent schema name
- `propertyName` *(string, indexed)* – Property name
- `type` *(string)* – Property type
- `format` *(string)* – Property format
- `description` *(string)* – Property description
- `title` *(string)* – Property title
- `required` *(boolean)* – Is required
- `deprecated` *(boolean)* – Is deprecated
- `readOnly` *(boolean)* – Read-only
- `writeOnly` *(boolean)* – Write-only
- `enum` *(any[])* – Enumerated values
- `default` *(any)* – Default value
- `minimum`, `maximum` *(number)* – Numeric bounds
- `minLength`, `maxLength` *(number)* – String bounds
- `pattern` *(string)* – Regex pattern
- `x-refersTo`, `x-kindOf` *(string)* – Semantic annotations

**MongoDB Collection:** `schema_properties`  
**Indexes:** `serviceId`, `schemaName`, `propertyName`

**Example Entries (from TemperatureData):**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  schemaName: "TemperatureData",
  propertyName: "temperature",
  type: "number",
  description: "Temperature value",
  minimum: -273.15,
  required: true
},
{
  serviceId: "625186c88b441f42012f7dfd",
  schemaName: "TemperatureData",
  propertyName: "unit",
  type: "string",
  enum: ["Celsius", "Fahrenheit", "Kelvin"],
  default: "Celsius",
  required: false
}
```

---

### 8. SchemaItem Table

Array item schemas. One entry per array schema's `items` definition.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `schemaName` *(string, indexed)* – Parent array schema name
- `type` *(string)* – Item type
- `format` *(string)* – Item format
- `description` *(string)* – Item description
- `minimum`, `maximum` *(number)* – Numeric bounds
- `minLength`, `maxLength` *(number)* – String bounds
- `pattern` *(string)* – Regex pattern
- `enum` *(any[])* – Enumerated values

**MongoDB Collection:** `schema_items`  
**Indexes:** `serviceId`, `schemaName`

**Example Entry (for array of temperatures):**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  schemaName: "TemperatureReadings",  // array schema
  type: "number",
  description: "A single temperature reading",
  minimum: -273.15,
  maximum: 1000
}
```

---

### 9. Parameter Table

Channel parameters (variables in topic paths).

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `channelName` *(string, indexed)* – Parent channel name
- `parameterName` *(string, indexed)* – Parameter name (e.g., "sensorId")
- `description` *(string)* – Parameter description
- `type` *(string)* – Parameter type
- `pattern` *(string)* – Regex pattern constraint
- `enum` *(any[])* – Allowed values
- `deprecated` *(boolean)* – Is deprecated
- `schemaRef` *(string)* – Reference to schema

**MongoDB Collection:** `parameters`  
**Indexes:** `serviceId`, `channelName`, `parameterName`

**Example Entry:**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  channelName: "sensors/{sensorId}/temperature",
  parameterName: "sensorId",
  description: "The sensor ID",
  type: "string",
  pattern: "^sensor_[0-9]+$"
}
```

---

### 10. Tag Table

Tags for organizing channels and messages.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `name` *(string, indexed)* – Tag name
- `description` *(string)* – Tag description
- `extDocsUrl` *(string)* – External documentation
- `extDocsDescription` *(string)* – Documentation description

**MongoDB Collection:** `tags`  
**Indexes:** `serviceId`, `name`

**Example Entry:**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  name: "sensor",
  description: "Sensor data operations"
}
```

---

### 11. Security Table

Security schemes and mechanisms.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `name` *(string, indexed)* – Scheme name
- `type` *(string, indexed)* – Type: `apiKey`, `http`, `oauth2`, `openIdConnect`, `asymmetricEncryption`, `symmetricEncryption`, `gssapi`, `saslscram512`, `saslplain`, etc.
- `description` *(string)* – Scheme description
- `apiKeyIn` *(string)* – API Key location: user, password, header, cookie, query
- `apiKeyName` *(string)* – API Key name/header
- `httpScheme` *(string)* – HTTP scheme: basic, bearer, digest
- `httpBearerFormat` *(string)* – Bearer format: JWT, etc.
- `openIdConnectUrl` *(string)* – OpenID Connect discovery URL
- `oauth2ImplAuthUrl`, others *(string)* – OAuth2 Flow URLs
- `scopes` *(string[])* – Defined scope names

**MongoDB Collection:** `security`  
**Indexes:** `serviceId`, `name`, `type`

**Example Entry:**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  name: "exampleScheme",
  type: "oauth2",
  oauth2ImplAuthUrl: "https://example.com/api/oauth/dialog",
  scopes: ["read:pets", "write:pets"]
}
```

---

### 12. SecurityScope Table

OAuth2/OIDC scope definitions.

**Key Fields:**
- `serviceId` *(string, indexed)* – Reference to Service.id
- `securitySchemeName` *(string, indexed)* – Parent security scheme name
- `name` *(string, indexed)* – Scope name (e.g., "read:pets")
- `description` *(string)* – Scope description

**MongoDB Collection:** `security_scopes`  
**Indexes:** `serviceId`, `securitySchemeName`, `name`

**Example Entry:**
```javascript
{
  serviceId: "625186c88b441f42012f7dfd",
  securitySchemeName: "exampleScheme",
  name: "read:pets",
  description: "read your pets"
}
```

---

## MongoDB Collection Summary

| Collection | Document Count | Typical Indexes |
|------------|-----------------|-----------------|
| `services` | 1 per AsyncAPI | id, title, version |
| `brokers` | N per service | serviceId, protocol, host |
| `channels` | N per service | serviceId, name, tags |
| `messages` | N per service | serviceId, channelName, operation, contentType |
| `message_contents` | N per service | serviceId, channelName, contentType |
| `schema_definitions` | N per service | serviceId, schemaName, type |
| `schema_properties` | N per service | serviceId, schemaName, propertyName |
| `schema_items` | N per service | serviceId, schemaName |
| `parameters` | N per service | serviceId, channelName, parameterName |
| `tags` | N per service | serviceId, name |
| `security` | N per service | serviceId, name, type |
| `security_scopes` | N per service | serviceId, securitySchemeName, name |

---

## Comparison: OAQL2 vs AAQL

| OAQL2 (REST/OpenAPI) | AAQL (Event/AsyncAPI) | Purpose |
|----------------------|----------------------|---------|
| Service | Service | Service metadata |
| Request | Message | Operations/events |
| Response | MessageContent | Response/payload structure |
| Parameter | Parameter | Path/query parameters |
| Header | (in MessageContent) | Headers |
| Schema | SchemaDefinition | Data type definitions |
| Property | SchemaProperty | Object properties |
| Item | SchemaItem | Array items |
| Tag | Tag | Organization |
| Security | Security | Authentication |
| SecurityScope | SecurityScope | OAuth/OIDC scopes |
| Server | Broker | Connection endpoints |
| (Callback, Webhook, Link, etc.) | (Simplified for event model) | Event-specific features |

---

## Example Query Patterns

Once the parser and translator are implemented, AAQL will support queries like:

```sql
-- Find all MQTT brokers
SELECT name, protocol, host FROM Broker WHERE protocol = 'mqtt'

-- Find temperature-related messages
SELECT channelName, operation, contentType FROM Message 
WHERE name LIKE '%temperature%' OR tags CONTAINS 'sensor'

-- Find schemas with enumerated values
SELECT schemaName, type, description FROM SchemaDefinition 
WHERE enum IS NOT NULL

-- Find properties required in all requests
SELECT schemaName, propertyName, type FROM SchemaProperty 
WHERE required = true ORDER BY schemaName

-- Find security schemes requiring OAuth2
SELECT name, type, scopes FROM Security 
WHERE type = 'oauth2'

-- Find all channels using the 'device' tag
SELECT name, hasPublish, hasSubscribe FROM Channel 
WHERE tags CONTAINS 'device'
```

---

## Next Steps

1. **Metadata Extraction** – Extract AsyncAPI documents into these tables
2. **Lexer Extension** – Add AAQL token definitions
3. **Parser** – Build AST generator for AAQL queries
4. **Translator** – Convert AAQL AST to MongoDB aggregation pipelines
5. **REST API** – Expose query execution via HTTP endpoints

