/**
 * AsyncAPI Metadata Extractor
 * 
 * Extracts data from AsyncAPI documents and normalizes them into AAQL tables
 * for storage in MongoDB.
 * 
 * Produces documents for:
 * - services, brokers, channels, messages, message_contents
 * - schema_definitions, schema_properties, schema_items
 * - parameters, tags, security, security_scopes
 */

const { AAQL_TABLES } = require('../schema/aaql-tables');

// Schema keywords copied verbatim into extracted records.
// Defaults use `?? null` so falsy values like `minimum: 0` are preserved.
const SCHEMA_COMMON_FIELDS = [
  'type', 'format', 'description', 'title',
  'contentEncoding', 'contentMediaType', 'contentType', 'xml', 'encoding',
  'x-collectionOn',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum',
  'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern',
  'enum', 'const', 'default',
  'x-refersTo', 'x-kindOf', 'x-mapsTo',
];

const SCHEMA_DEF_FIELDS = [
  ...SCHEMA_COMMON_FIELDS,
  'examples', 'multipleOf', 'uniqueItems', 'minProperties', 'maxProperties', 'required',
];

const SCHEMA_PROPERTY_FIELDS = [...SCHEMA_COMMON_FIELDS, 'examples'];

// JSON Schema keywords handled explicitly; anything else (except x-*) is
// copied onto the record as a custom extension by addSchemaExtensions.
const SCHEMA_KNOWN_KEYS = new Set([
  '$ref', '$id', '$schema', '$defs',
  'type', 'format', 'const', 'enum', 'default', 'examples',
  'description', 'title', 'deprecated', 'readOnly', 'writeOnly',
  'contentEncoding', 'contentMediaType', 'contentType', 'xml', 'encoding',
  'externalDocs', 'x-collectionOn', 'x-refersTo', 'x-kindOf', 'x-mapsTo',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
  'minLength', 'maxLength', 'pattern',
  'minItems', 'maxItems', 'uniqueItems',
  'minProperties', 'maxProperties', 'required',
  'properties', 'patternProperties', 'additionalProperties', 'unevaluatedProperties',
  'items', 'prefixItems', 'contains', 'unevaluatedItems', 'propertyNames',
  'dependentSchemas', 'dependentRequired',
  'allOf', 'anyOf', 'oneOf', 'not', 'if', 'then', 'else',
]);

class MetadataExtractor {
  constructor() {
    this.originalDoc = null;
    this.MAX_RECURSION_DEPTH = 12; // Supports up to Level 6 joins while guard prevents bloat
    this.resetData();
  }

  /**
   * Resets the internal data structures for a new extraction.
   */
  resetData() {
    this.data = {
      services: [],
      brokers: [],
      channels: [],
      messages: [],
      message_contents: [],
      parameters: [],
      schema_definitions: [],
      schema_properties: [],
      schema_items: [],
      tags: [],
      security: [],
      security_scopes: [],
    };
    this.refCache = new Map();
    this.seenRefsInDoc = new Set(); // Document-level cache to prevent repeated expansion
  }

  /**
   * Main extraction method
   * Takes AsyncAPI document (v2 or v3) and returns normalized data
   */
  extract(asyncApiDoc) {
    this.originalDoc = asyncApiDoc;
    this.resetData();

    const serviceId = this.generateId();
    const isV3 = typeof asyncApiDoc.asyncapi === 'string' && asyncApiDoc.asyncapi.startsWith('3.');

    // 1. Extract Service metadata
    this.extractService(asyncApiDoc, serviceId);

    // 2. Extract Brokers/Servers
    if (asyncApiDoc.servers) {
      this.extractBrokers(asyncApiDoc.servers, serviceId, isV3);
    }

    // 3. Extract Security Schemes
    if (asyncApiDoc.components?.securitySchemes) {
      this.extractSecuritySchemes(asyncApiDoc.components.securitySchemes, serviceId);
    }

    // 4. Extract Tags (spec-level)
    const specTags = Array.isArray(asyncApiDoc.tags) ? asyncApiDoc.tags
      : Array.isArray(asyncApiDoc.info?.tags) ? asyncApiDoc.info.tags
      : [];
    if (specTags.length > 0) {
      this.extractTags(specTags, serviceId);
    }

    // 5. Extract Channels and Messages
    if (asyncApiDoc.channels) {
      if (isV3) {
        this.extractChannelsV3(asyncApiDoc.channels, asyncApiDoc.operations || {}, asyncApiDoc.components || {}, serviceId);
      } else {
        this.extractChannels(asyncApiDoc.channels, serviceId);
      }
    }

    // 6. Extract Schema Components
    const schemas = asyncApiDoc.components?.schemas;
    if (schemas) {
      this.extractSchemas(schemas, serviceId);
    }

    return this.data;
  }

  /**
   * Extract Service table data
   */
  extractService(doc, serviceId) {
    const info = doc.info || {};
    const contact = info.contact || {};
    const license = info.license || {};
    const externalDocs = info.externalDocs || doc.externalDocs || {};

    const service = {
      // Core identification
      id: serviceId,
      title: info.title || '',
      version: info.version || '',
      description: info.description || '',
      asyncapiVersion: doc.asyncapi || '',
      defaultContentType: doc.defaultContentType || 'application/json',

      // Contact
      contactName: contact.name || null,
      contactUrl: contact.url || null,
      contactEmail: contact.email || null,

      // License
      licenseName: license.name || null,
      licenseUrl: license.url || null,

      // Terms
      termsOfService: info.termsOfService || null,

      // External docs
      extDocsUrl: externalDocs.url || null,
      extDocsDescription: externalDocs.description || null,

      // Metadata
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Add custom extensions (x-*)
    Object.keys(doc).forEach(key => {
      if (key.startsWith('x-')) {
        service[key] = doc[key];
      }
    });

    this.data.services.push(service);
  }

  /**
   * Extract Broker/Server table data (v2 and v3)
   *
   * v2 servers have a `url` field; v3 servers use `host` (no scheme) + `protocol`.
   */
  extractBrokers(servers, serviceId, isV3 = false) {
    Object.entries(servers).forEach(([name, server]) => {
      // In v3 the server has `host` (e.g. "broker.example.com:9092") instead of `url`
      const rawUrl = server.url || (server.host ? `${server.protocol}://${server.host}` : null);
      const urlObj = rawUrl ? this.parseUrl(rawUrl) : { host: server.host || null, port: null };

      const broker = {
        serviceId,
        name,
        url: rawUrl,
        host: server.host || urlObj.host,
        port: urlObj.port,
        protocol: server.protocol || 'unknown',
        protocolVersion: server.protocolVersion || null,
        description: server.description || null,
        securitySchemes: server.security ? this.flattenSecurityRequirements(server.security) : [],
        variables: server.variables || null,
      };

      Object.keys(server).forEach(key => {
        if (key.startsWith('x-')) broker[key] = server[key];
      });

      this.data.brokers.push(broker);
    });
  }

  /**
   * Extract Channel and Message data from AsyncAPI 3.0 documents.
   *
   * In v3:
   *  - channels[name].messages  = { msgKey: { $ref } | inline }
   *  - operations[opKey].action = 'send' | 'receive'
   *  - operations[opKey].channel.$ref points to a channel
   */
  extractChannelsV3(channels, operations, components, serviceId) {
    // Build reverse map: channelKey → list of operations that reference it
    const channelOps = {};
    Object.entries(operations).forEach(([opKey, op]) => {
      const chRef = op?.channel?.$ref || '';
      // Resolve "#/channels/foo" → "foo"
      const chKey = chRef.startsWith('#/channels/') ? chRef.slice('#/channels/'.length) : null;
      if (chKey) {
        if (!channelOps[chKey]) channelOps[chKey] = [];
        channelOps[chKey].push({ opKey, op });
      }
    });

    Object.entries(channels).forEach(([channelKey, channel]) => {
      const resolvedChannel = this.derefObject(channel);
      const channelAddress = resolvedChannel.address || channelKey;
      const channelParams = resolvedChannel.parameters || {};

      const ops = channelOps[channelKey] || [];
      const hasSend    = ops.some(({ op }) => op?.action === 'send');
      const hasReceive = ops.some(({ op }) => op?.action === 'receive');

      const channelData = {
        serviceId,
        name: channelAddress,
        description: resolvedChannel.description || null,
        // Map v3 actions to v2-compatible flags for query compatibility
        hasPub: hasSend,
        hasSub: hasReceive,
        parameters: Object.keys(channelParams),
        tags: this.flattenTags(resolvedChannel, 'tags'),
        extDocsUrl: resolvedChannel.externalDocs?.url || null,
        extDocsDescription: resolvedChannel.externalDocs?.description || null,
      };

      Object.keys(resolvedChannel).forEach(key => {
        if (key.startsWith('x-')) channelData[key] = resolvedChannel[key];
      });

      this.data.channels.push(channelData);

      // Extract parameters
      Object.entries(channelParams).forEach(([paramName, param]) => {
        const resolvedParam = this.derefObject(param);
        const paramSchema = resolvedParam.schema ? this.derefSchema(resolvedParam.schema) : {};
        this.data.parameters.push({
          serviceId,
          channelName: channelAddress,
          parameterName: paramName,
          description: resolvedParam.description || null,
          type: paramSchema.type || null,
          format: paramSchema.format || null,
          pattern: paramSchema.pattern || null,
          enum: paramSchema.enum || null,
          schemaRef: param?.$ref || null,
        });
      });

      // Extract messages from channel.messages (v3)
      const channelMessages = resolvedChannel.messages || {};
      Object.entries(channelMessages).forEach(([msgKey, msgRef]) => {
        const resolvedMsg = this.derefV3Message(msgRef, components);
        if (!resolvedMsg) return;

        // Determine the action for this message by looking up matching operation
        const matchingOp = ops.find(({ op }) => {
          const opMsgs = op?.messages || [];
          return opMsgs.some(m => {
            const ref = m?.$ref || '';
            return ref.endsWith(msgKey);
          });
        });
        const action = matchingOp?.op?.action === 'receive' ? 'subscribe' : 'publish';
        const method  = action === 'publish' ? 'post' : 'get';

        const messageName = resolvedMsg.name || msgKey;
        const messageId   = resolvedMsg.messageId || messageName;

        const messageData = {
          serviceId,
          channelName: channelAddress,
          operation: action,
          method,
          name: messageName,
          messageId,
          description: resolvedMsg.description || null,
          contentType: resolvedMsg.contentType || 'application/json',
          schemaRef: resolvedMsg.payload?.$ref || null,
          tags: this.flattenTags(resolvedMsg, 'tags'),
          bindingProtocols: resolvedMsg.bindings ? Object.keys(resolvedMsg.bindings) : [],
          examples: resolvedMsg.examples || null,
        };

        Object.keys(resolvedMsg).forEach(key => {
          if (key.startsWith('x-')) messageData[key] = resolvedMsg[key];
        });

        this.data.messages.push(messageData);

        // Message content (headers)
        if (resolvedMsg.headers) {
          this.data.message_contents.push({
            serviceId,
            channelName: channelAddress,
            operation: action,
            messageName,
            contentType: resolvedMsg.contentType || 'application/json',
            contentEncoding: resolvedMsg.contentEncoding || null,
            contentMediaType: resolvedMsg.contentMediaType || null,
            contentSchema: resolvedMsg.contentSchema || null,
            headers: Object.keys(resolvedMsg.headers?.properties || resolvedMsg.headers || {}),
          });
        }
      });
    });
  }

  /**
   * Resolve a v3 message reference to its definition object.
   */
  derefV3Message(msgRef, components) {
    if (!msgRef) return null;

    if (msgRef.$ref && typeof msgRef.$ref === 'string') {
      const ref = msgRef.$ref;
      // "#/components/messages/Foo" → look up in components.messages
      if (ref.startsWith('#/components/messages/')) {
        const key = ref.slice('#/components/messages/'.length);
        return components?.messages?.[key] || null;
      }
      // Fallback to generic resolveRef
      return this.resolveRef(ref, new Set());
    }

    return msgRef; // inline message definition
  }

  /**
   * Extract Channel and Message table data
   */
  extractChannels(channels, serviceId) {
    Object.entries(channels).forEach(([channelName, channel]) => {
      const resolvedChannel = this.derefObject(channel);
      const channelParams = resolvedChannel.parameters || {};

      // Extract channel metadata
      const channelData = {
        serviceId,
        name: channelName,
        description: resolvedChannel.description || null,
        hasPub: !!resolvedChannel.publish,
        hasSub: !!resolvedChannel.subscribe,
        parameters: Object.keys(channelParams),
        tags: this.flattenTags(resolvedChannel, 'tags'),
        extDocsUrl: resolvedChannel.externalDocs?.url || null,
        extDocsDescription: resolvedChannel.externalDocs?.description || null,
      };

      // Add custom extensions
      Object.keys(resolvedChannel).forEach(key => {
        if (key.startsWith('x-')) {
          channelData[key] = resolvedChannel[key];
        }
      });

      this.data.channels.push(channelData);

      // Extract Channel Parameters
      Object.entries(channelParams).forEach(([paramName, param]) => {
        const paramRef = param?.$ref || null;
        const resolvedParam = this.derefObject(param);
        const paramSchema = resolvedParam.schema ? this.derefSchema(resolvedParam.schema) : {};

        const parameter = {
          serviceId,
          channelName,
          parameterName: paramName,
          description: resolvedParam.description || null,
          type: paramSchema.type || null,
          format: paramSchema.format || null,
          pattern: paramSchema.pattern || null,
          enum: paramSchema.enum || null,
          schemaRef: paramRef,
        };

        this.data.parameters.push(parameter);
      });

      // Extract Publish Message
      if (resolvedChannel.publish) {
        this.extractMessageOperation(resolvedChannel.publish, channelName, 'publish', serviceId);
      }

      // Extract Subscribe Message
      if (resolvedChannel.subscribe) {
        this.extractMessageOperation(resolvedChannel.subscribe, channelName, 'subscribe', serviceId);
      }
    });
  }

  /**
   * Extract message from publish/subscribe operation
   */
  extractMessageOperation(operation, channelName, operationType, serviceId) {
    const resolvedOperation = this.derefObject(operation);
    const message = this.derefObject(resolvedOperation.message || {});
    const messageName = message.name || `${channelName}_${operationType}`;
    const messageId = message.messageId || messageName;

    // OAQL2-style: method for Request-style queries (publish→post, subscribe→get)
    const method = operationType === 'publish' ? 'post' : operationType === 'subscribe' ? 'get' : operationType;

    const messageData = {
      serviceId,
      channelName,
      operation: operationType,
      method,
      name: messageName,
      messageId,
      description: message.description || null,
      contentType: this.getMessageContentType(message),
      schemaRef: message.payload?.$ref || null,
      tags: this.flattenTags(message, 'tags'),
      bindingProtocols: message.bindings ? Object.keys(message.bindings) : [],
      examples: message.examples || null,
    };

    // Add custom extensions
    Object.keys(message).forEach(key => {
      if (key.startsWith('x-')) {
        messageData[key] = message[key];
      }
    });

    this.data.messages.push(messageData);

    // Extract message content details
    if (message.headers) {
      const resolvedHeaders = this.derefObject(message.headers);
      const messageContent = {
        serviceId,
        channelName,
        operation: operationType,
        messageName,
        contentType: this.getMessageContentType(message),
        contentEncoding: message.contentEncoding || null,
        contentMediaType: message.contentMediaType || null,
        contentSchema: message.contentSchema || null,
        headers: Object.keys(resolvedHeaders || {}),
      };

      this.data.message_contents.push(messageContent);
    }
  }

  /**
   * Extract security schemes and scopes
   */
  extractSecuritySchemes(schemes, serviceId) {
    Object.entries(schemes).forEach(([name, scheme]) => {
      const resolvedScheme = this.derefObject(scheme);
      const securityData = {
        serviceId,
        name,
        type: resolvedScheme.type,
        description: resolvedScheme.description || null,

        // API Key
        apiKeyIn: resolvedScheme.in || null,
        apiKeyName: resolvedScheme.name || null,

        // HTTP
        httpScheme: resolvedScheme.scheme || null,
        httpBearerFormat: resolvedScheme.bearerFormat || null,

        // OAuth2
        oauth2ImplAuthUrl: resolvedScheme.flows?.implicit?.authorizationUrl || null,
        oauth2ImplRefreshUrl: resolvedScheme.flows?.implicit?.refreshUrl || null,
        oauth2PassTokenUrl: resolvedScheme.flows?.password?.tokenUrl || null,
        oauth2PassRefreshUrl: resolvedScheme.flows?.password?.refreshUrl || null,
        oauth2CodeAuthUrl: resolvedScheme.flows?.authorizationCode?.authorizationUrl || null,
        oauth2CodeTokenUrl: resolvedScheme.flows?.authorizationCode?.tokenUrl || null,
        oauth2CodeRefreshUrl: resolvedScheme.flows?.authorizationCode?.refreshUrl || null,
        oauth2ClientCredTokenUrl: resolvedScheme.flows?.clientCredentials?.tokenUrl || null,
        oauth2ClientCredRefreshUrl: resolvedScheme.flows?.clientCredentials?.refreshUrl || null,

        // OpenID Connect
        openIdConnectUrl: resolvedScheme.openIdConnectUrl || null,

        // Scopes
        scopes: resolvedScheme.flows ? this.extractOAuth2Scopes(resolvedScheme.flows, name, serviceId) : [],
      };

      this.data.security.push(securityData);
    });
  }

  /**
   * Extract OAuth2 scopes
   */
  extractOAuth2Scopes(flows, schemeName, serviceId) {
    const scopes = [];

    // Helper to extract scopes from a flow
    const extractFromFlow = (flowObj) => {
      if (flowObj?.scopes) {
        Object.entries(flowObj.scopes).forEach(([scopeName, description]) => {
          scopes.push({
            serviceId,
            securitySchemeName: schemeName,
            name: scopeName,
            description: description || null,
          });
        });
      }
    };

    // Extract from all flows
    Object.values(flows).forEach(extractFromFlow);

    // Add to security scopes collection
    this.data.security_scopes.push(...scopes);

    // Return just the scope names for the security record
    return scopes.map(s => s.name);
  }

  /**
   * Extract Tags
   */
  extractTags(tags, serviceId) {
    tags.forEach(tag => {
      const resolvedTag = this.derefObject(tag);
      const tagData = {
        serviceId,
        name: resolvedTag.name,
        description: resolvedTag.description || null,
        extDocsUrl: resolvedTag.externalDocs?.url || null,
        extDocsDescription: resolvedTag.externalDocs?.description || null,
      };

      // Add custom extensions (includes x-onResource when present)
      Object.keys(resolvedTag).forEach(key => {
        if (key.startsWith('x-')) {
          tagData[key] = resolvedTag[key];
        }
      });

      this.data.tags.push(tagData);
    });
  }

  /**
   * Extract Schema Components
   */
  extractSchemas(schemas, serviceId) {
    Object.entries(schemas).forEach(([schemaName, schema]) => {
      this.extractSchema(schema, schemaName, `#/components/schemas/${schemaName}`, serviceId);
    });
  }

  /**
   * Extract individual schema definition and its nested properties/items
   */
  extractSchema(schema, schemaName, schemaRef, serviceId) {
    const derefSchema = this.derefSchema(schema);
    const normalizedSchemas = this.normalizeSchema(derefSchema);

    normalizedSchemas.forEach(normalized => {
      const schemaDef = {
        serviceId,
        schemaName,
        schemaRef,
        ...this.mapSchemaFields(normalized, SCHEMA_DEF_FIELDS, ['deprecated', 'readOnly', 'writeOnly']),
      };

      // Add other custom extensions
      Object.keys(normalized).forEach(key => {
        if (key.startsWith('x-') && !SCHEMA_DEF_FIELDS.includes(key)) {
          schemaDef[key] = normalized[key];
        }
      });

      this.addSchemaExtensions(normalized, schemaDef);

      this.data.schema_definitions.push(schemaDef);

      // Process properties
      this.extractSchemaPropertiesFrom(normalized, schemaName, serviceId, null, new Set(), 0);

      // Process items
      this.extractSchemaItemsFrom(normalized, schemaName, serviceId, null, new Set(), 0);
    });
  }

  /**
   * Copy schema keyword fields onto a record. Listed fields default to null,
   * boolean flags to false; extDocs* are derived from externalDocs.
   */
  mapSchemaFields(source, fields, booleanFields = []) {
    const record = {};
    fields.forEach(field => {
      record[field] = source[field] ?? null;
    });
    booleanFields.forEach(field => {
      record[field] = source[field] ?? false;
    });
    const extDocs = source.externalDocs || {};
    record.extDocsDescription = extDocs.description || null;
    record.extDocsUrl = extDocs.url || null;
    return record;
  }

  /**
   * Resolve a possibly-$ref schema node with two guards:
   * - returns null on actual circularity (ref already on the current stack)
   * - sets stopRecursion when a shared component would be re-expanded deep
   *   in the tree (prevents document bloat)
   */
  resolveSchemaWithGuards(node, refStack, depth) {
    const localRefStack = new Set(refStack);
    let stopRecursion = false;

    if (node && node.$ref) {
      if (refStack.has(node.$ref)) return null;
      if (this.seenRefsInDoc.has(node.$ref) && depth > 2) {
        stopRecursion = true;
      }
      this.seenRefsInDoc.add(node.$ref);
    }

    // derefSchema adds the ref to localRefStack itself, so the recursion
    // below still sees it as visited
    return {
      schema: this.derefSchema(node, localRefStack),
      refStack: localRefStack,
      stopRecursion,
    };
  }

  /**
   * Attach a nested record to its parent under both the table-join key
   * (SchemaProperty/SchemaItem) and the self-join key (properties/items).
   */
  attachToParent(parentObject, tableKey, selfJoinKey, record) {
    if (!parentObject) return;
    if (!parentObject[tableKey]) parentObject[tableKey] = [];
    parentObject[tableKey].push(record);
    if (!parentObject[selfJoinKey]) parentObject[selfJoinKey] = [];
    parentObject[selfJoinKey].push(record);
  }

  /**
   * Normalize schema to simplify composite constructs.
   * - allOf/anyOf: merge into one schema
   * - oneOf: return multiple schemas
   * - not: omitted
   * - if/then/else: expanded then normalized
   * - dependentSchemas: merge each into parent
   */
  normalizeSchema(schema) {
    if (!schema || typeof schema !== 'object') {
      return [{}];
    }

    const base = { ...schema };

    // Remove not (per thesis simplification)
    delete base.not;

    // Apply dependentSchemas by merging into base
    if (base.dependentSchemas && typeof base.dependentSchemas === 'object') {
      Object.values(base.dependentSchemas).forEach(depSchema => {
        if (depSchema && typeof depSchema === 'object') {
          this.mergeSchema(base, depSchema);
        }
      });
      delete base.dependentSchemas;
    }

    // Expand if/then/else into oneOf equivalent
    if (base.if || base.then || base.else) {
      const ifSchema = base.if || {};
      const thenSchema = base.then || {};
      const elseSchema = base.else || {};

      delete base.if;
      delete base.then;
      delete base.else;

      const branchA = { ...base, allOf: [ifSchema, thenSchema] };
      const branchB = { ...base, allOf: [elseSchema] };
      return this.normalizeSchema({ oneOf: [branchA, branchB] });
    }

    // Handle oneOf by returning multiple schemas
    if (Array.isArray(base.oneOf)) {
      const variants = base.oneOf.map(sub => {
        const merged = { ...base };
        delete merged.oneOf;
        this.mergeSchema(merged, sub);
        return merged;
      });
      return variants.flatMap(variant => this.normalizeSchema(variant));
    }

    // Handle allOf and anyOf as merges
    if (Array.isArray(base.allOf)) {
      const merged = { ...base };
      const subs = merged.allOf;
      delete merged.allOf;
      subs.forEach(sub => this.mergeSchema(merged, sub));
      return this.normalizeSchema(merged);
    }

    if (Array.isArray(base.anyOf)) {
      const merged = { ...base };
      const subs = merged.anyOf;
      delete merged.anyOf;
      subs.forEach(sub => this.mergeSchema(merged, sub));
      return this.normalizeSchema(merged);
    }

    return [base];
  }

  /**
   * Merge schema values, combining differing primitives into arrays.
   */
  mergeSchema(target, source) {
    if (!source || typeof source !== 'object') {
      return;
    }

    Object.entries(source).forEach(([key, value]) => {
      if (value === undefined) {
        return;
      }

      if (!(key in target) || target[key] === null) {
        target[key] = value;
        return;
      }

      if (Array.isArray(target[key]) && Array.isArray(value)) {
        target[key] = Array.from(new Set([...target[key], ...value]));
        return;
      }

      if (Array.isArray(target[key])) {
        if (!target[key].includes(value)) {
          target[key] = [...target[key], value];
        }
        return;
      }

      if (Array.isArray(value)) {
        target[key] = Array.from(new Set([target[key], ...value]));
        return;
      }

      if (target[key] !== value) {
        target[key] = Array.from(new Set([target[key], value]));
      }
    });
  }

  /**
   * Extract schema properties from properties and related keywords.
   */
  extractSchemaPropertiesFrom(schema, schemaName, serviceId, parentObject = null, refStack = new Set(), depth = 0) {
    if (depth >= this.MAX_RECURSION_DEPTH) return;

    const propertySources = [
      schema.properties,
      schema.patternProperties,
      schema.unevaluatedProperties,
    ];

    propertySources.forEach(source => {
      if (!source || typeof source !== 'object') {
        return;
      }
      Object.entries(source).forEach(([propName, propSchema]) => {
        if (propSchema && typeof propSchema === 'object') {
          this.extractSchemaProperty(propSchema, schemaName, propName, serviceId, parentObject, refStack, depth + 1);
        }
      });
    });

    if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
      this.extractSchemaProperty(schema.additionalProperties, schemaName, 'additionalProperties', serviceId, parentObject, refStack, depth + 1);
    }
  }

  /**
   * Extract schema items from items and related keywords.
   */
  extractSchemaItemsFrom(schema, schemaName, serviceId, parentObject = null, refStack = new Set(), depth = 0) {
    if (depth >= this.MAX_RECURSION_DEPTH) return;

    const itemSources = [
      schema.items,
      schema.contains,
      schema.unevaluatedItems,
    ];

    itemSources.forEach(source => {
      if (source && typeof source === 'object') {
        this.extractSchemaItem(source, schemaName, serviceId, parentObject, refStack, depth + 1);
      }
    });

    if (Array.isArray(schema.prefixItems)) {
      schema.prefixItems.forEach(itemSchema => {
        if (itemSchema && typeof itemSchema === 'object') {
          this.extractSchemaItem(itemSchema, schemaName, serviceId, parentObject, refStack, depth + 1);
        }
      });
    }
  }

  /**
   * Extract schema properties
   */
  extractSchemaProperty(prop, schemaName, propertyName, serviceId, parentObject = null, refStack = new Set(), depth = 0) {
    if (depth >= this.MAX_RECURSION_DEPTH) return null;

    const guarded = this.resolveSchemaWithGuards(prop, refStack, depth);
    if (!guarded) return null; // circular $ref
    const { schema: propSchema, refStack: localRefStack, stopRecursion } = guarded;

    const property = {
      serviceId,
      schemaName,
      propertyName,
      isRoot: parentObject === null,
      required: null, // Set by parent schema
      ...this.mapSchemaFields(propSchema, SCHEMA_PROPERTY_FIELDS, ['deprecated', 'readOnly', 'writeOnly']),
    };

    this.attachToParent(parentObject, 'SchemaProperty', 'properties', property);
    this.data.schema_properties.push(property);
    this.addSchemaExtensions(propSchema, property);

    // Recurse into nested properties/items unless the expansion guard tripped
    if (!stopRecursion) {
      this.extractSchemaPropertiesFrom(propSchema, schemaName, serviceId, property, localRefStack, depth + 1);
      this.extractSchemaItemsFrom(propSchema, schemaName, serviceId, property, localRefStack, depth + 1);
    }

    return property;
  }

  /**
   * Extract schema array items
   */
  extractSchemaItem(items, schemaName, serviceId, parentObject = null, refStack = new Set(), depth = 0) {
    if (depth >= this.MAX_RECURSION_DEPTH) return null;

    const guarded = this.resolveSchemaWithGuards(items, refStack, depth);
    if (!guarded) return null; // circular $ref
    const { schema: itemSchema, refStack: localRefStack, stopRecursion } = guarded;

    const item = {
      serviceId,
      schemaName,
      isRoot: parentObject === null,
      ...this.mapSchemaFields(itemSchema, SCHEMA_COMMON_FIELDS, ['deprecated']),
    };

    this.attachToParent(parentObject, 'SchemaItem', 'items', item);
    this.data.schema_items.push(item);
    this.addSchemaExtensions(itemSchema, item);

    // Recurse into nested properties/items unless the expansion guard tripped
    if (!stopRecursion) {
      this.extractSchemaPropertiesFrom(itemSchema, schemaName, serviceId, item, localRefStack, depth + 1);
      this.extractSchemaItemsFrom(itemSchema, schemaName, serviceId, item, localRefStack, depth + 1);
    }

    return item;
  }

  /**
   * Copy custom (non-keyword, non-x-*) fields onto the record.
   */
  addSchemaExtensions(schemaObj, target) {
    Object.keys(schemaObj).forEach(key => {
      if (SCHEMA_KNOWN_KEYS.has(key) || key.startsWith('x-')) {
        return;
      }
      target[key] = schemaObj[key];
    });
  }

  /**
   * Build a nested metadata document from extracted table arrays.
   */
  buildMetadataDocument(extracted) {
    if (!extracted || !Array.isArray(extracted.services) || extracted.services.length === 0) {
      return null;
    }

    const service = extracted.services[0];
    const serviceId = service.id;

    const brokers = extracted.brokers
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => ({ ...entry }));

    const tags = extracted.tags
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => ({ ...entry }));

    const securityScopes = extracted.security_scopes
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => ({ ...entry }));

    const security = extracted.security
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => ({
        ...entry,
        SecurityScope: securityScopes.filter(scope => scope.securitySchemeName === entry.name),
      }));

    const schemaProperties = extracted.schema_properties
      .filter(entry => entry.serviceId === serviceId && entry.isRoot)
      .map(entry => ({ ...entry }));

    const schemaItems = extracted.schema_items
      .filter(entry => entry.serviceId === serviceId && entry.isRoot)
      .map(entry => ({ ...entry }));

    const schemaDefinitions = extracted.schema_definitions
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => ({
        ...entry,
        SchemaProperty: schemaProperties.filter(prop => prop.schemaName === entry.schemaName),
        SchemaItem: schemaItems.filter(item => item.schemaName === entry.schemaName),
      }));

    const taggedSchemas = tags.map(tag => {
      if (!tag['x-onResource']) {
        return { ...tag };
      }

      const resolvedSchema = this.resolveRef(tag['x-onResource'], new Set());
      if (!resolvedSchema || typeof resolvedSchema !== 'object') {
        return { ...tag };
      }

      const schemaName = resolvedSchema.title || resolvedSchema.name || null;
      const matches = schemaDefinitions.filter(def =>
        def.schemaRef === tag['x-onResource'] ||
        (schemaName && def.schemaName === schemaName)
      );

      return {
        ...tag,
        SchemaDefinition: matches,
      };
    });

    const messageContents = extracted.message_contents
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => ({ ...entry }));

    const messages = extracted.messages
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => {
        const contentList = messageContents.filter(content => (
          content.channelName === entry.channelName &&
          content.operation === entry.operation &&
          content.messageName === entry.name
        ));
        return {
          ...entry,
          MessageContent: contentList.map(c => ({ ...c, SchemaDefinition: schemaDefinitions })),
          SchemaDefinition: schemaDefinitions,
        };
      });

    const parameters = extracted.parameters
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => ({ ...entry }));

    const channels = extracted.channels
      .filter(entry => entry.serviceId === serviceId)
      .map(entry => ({
        ...entry,
        Message: messages.filter(msg => msg.channelName === entry.name),
        Parameter: parameters.filter(param => param.channelName === entry.name),
      }));

    const serviceEntry = {
      ...service,
      Broker: brokers,
      Channel: channels,
      SchemaDefinition: schemaDefinitions,
      Tag: taggedSchemas,
      Security: security,
    };

    return {
      serviceId,
      Service: [serviceEntry],
    };
  }

  /**
   * Resolve $ref and merge local overrides.
   */
  derefSchema(schema, refStack = new Set()) {
    if (!schema || typeof schema !== 'object') {
      return schema || {};
    }

    if (schema.$ref && typeof schema.$ref === 'string') {
      const ref = schema.$ref;
      if (refStack.has(ref)) {
        return this.applyXMapsTo({ ...schema });
      }

      refStack.add(ref);
      const resolved = this.resolveRef(ref, refStack);
      if (resolved && typeof resolved === 'object') {
        const { $ref, ...rest } = schema;
        const merged = { ...resolved, ...rest };
        return this.applyXMapsTo(merged);
      }
    }

    return this.applyXMapsTo({ ...schema });
  }

  /**
   * Resolve $ref for non-schema objects (channels, messages, parameters, etc.).
   */
  derefObject(obj, refStack = new Set()) {
    if (!obj || typeof obj !== 'object') {
      return obj || {};
    }

    if (obj.$ref && typeof obj.$ref === 'string') {
      const ref = obj.$ref;
      if (refStack.has(ref)) {
        return { ...obj };
      }

      refStack.add(ref);
      const resolved = this.resolveRef(ref, refStack);
      if (resolved && typeof resolved === 'object') {
        const { $ref, ...rest } = obj;
        return { ...resolved, ...rest };
      }
    }

    return { ...obj };
  }

  /**
   * Resolve JSON pointer references within the AsyncAPI document.
   */
  resolveRef(ref, refStack = new Set()) {
    if (!ref || typeof ref !== 'string') {
      return null;
    }

    if (this.refCache.has(ref)) {
      return this.refCache.get(ref);
    }

    if (!ref.startsWith('#/')) {
      this.refCache.set(ref, null);
      return null;
    }

    const parts = ref.slice(2).split('/').map(part => (
      part.replace(/~1/g, '/').replace(/~0/g, '~')
    ));

    let current = this.originalDoc;
    for (const key of parts) {
      if (!current || typeof current !== 'object' || !(key in current)) {
        current = null;
        break;
      }
      current = current[key];
    }

    if (current && typeof current === 'object' && typeof current.$ref === 'string') {
      const nestedRef = current.$ref;
      if (!refStack.has(nestedRef)) {
        refStack.add(nestedRef);
        const nested = this.resolveRef(nestedRef, refStack);
        if (nested && typeof nested === 'object') {
          const { $ref, ...rest } = current;
          current = { ...nested, ...rest };
        }
      }
    }

    const resolved = current && typeof current === 'object' ? current : null;
    this.refCache.set(ref, resolved);
    return resolved;
  }

  /**
   * Apply x-mapsTo propagation of semantic annotations.
   */
  applyXMapsTo(schema) {
    if (!schema || typeof schema !== 'object') {
      return schema || {};
    }

    const mapsTo = schema['x-mapsTo'];
    if (!mapsTo || typeof mapsTo !== 'string') {
      return schema;
    }

    const mapped = this.resolveRef(mapsTo, new Set());
    if (!mapped || typeof mapped !== 'object') {
      return schema;
    }

    const updated = { ...schema };
    if (updated['x-refersTo'] == null && mapped['x-refersTo'] != null) {
      updated['x-refersTo'] = mapped['x-refersTo'];
    }
    if (updated['x-kindOf'] == null && mapped['x-kindOf'] != null) {
      updated['x-kindOf'] = mapped['x-kindOf'];
    }

    return updated;
  }

  /**
   * Helper: Parse URL to extract host and port
   */
  parseUrl(url) {
    try {
      const urlObj = new URL(url);
      return {
        host: urlObj.hostname,
        port: urlObj.port ? parseInt(urlObj.port) : null,
      };
    } catch (e) {
      return { host: url, port: null };
    }
  }

  /**
   * Helper: Get message content type
   */
  getMessageContentType(message) {
    if (message.payload?.contentType) {
      return message.payload.contentType;
    }
    if (message.contentType) {
      return message.contentType;
    }
    return 'application/json'; // default
  }

  /**
   * Helper: Flatten security requirements
   */
  flattenSecurityRequirements(security) {
    if (!Array.isArray(security)) return [];
    return security.flatMap(req => Object.keys(req)).filter(Boolean);
  }

  /**
   * Helper: Get tags from object
   */
  flattenTags(obj, tagField = 'tags') {
    const tags = obj[tagField];
    if (!tags) return [];
    if (typeof tags === 'string') return [tags];
    if (Array.isArray(tags)) return tags.filter(t => typeof t === 'string');
    return Object.keys(tags).filter(t => typeof t === 'string');
  }

  /**
   * Generate unique ID (mimics MongoDB ObjectId format)
   */
  generateId() {
    return Date.now().toString(16) + Math.random().toString(16).substr(2, 8);
  }
}

module.exports = {
  MetadataExtractor,
};
