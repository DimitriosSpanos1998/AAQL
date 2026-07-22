#!/usr/bin/env node

/**
 * AsyncAPI 3.0 Test Data Generator
 *
 * Generates realistic AsyncAPI 3.0 documents modelled after real-world APIs
 * published on SwaggerHub / AsyncAPI Hub.
 *
 * Usage:
 *   node scripts/generate-test-data.js [count=100]
 */

const PROTOCOLS = ['mqtt', 'kafka', 'amqp', 'ws', 'wss', 'http', 'https', 'stomp', 'nats'];
const CONTENT_TYPES = [
  'application/json',
  'application/json; charset=utf-8',
  'application/cloudevents+json',
  'application/avro',
  'application/protobuf',
  'application/msgpack',
  'application/xml',
];

// ---------------------------------------------------------------------------
// Domain catalogue – each entry drives a realistic spec
// ---------------------------------------------------------------------------

const DOMAIN_CATALOGUE = [
  {
    domain: 'payments',
    tags: ['payments', 'billing', 'stripe'],
    protocols: ['kafka', 'https'],
    events: [
      'payment.initiated', 'payment.succeeded', 'payment.failed',
      'charge.captured', 'refund.created', 'dispute.opened',
      'subscription.created', 'subscription.cancelled', 'invoice.paid',
    ],
    schemaRef: 'https://schema.org/PaymentService',
  },
  {
    domain: 'iot-smart-home',
    tags: ['iot', 'smart-home', 'mqtt'],
    protocols: ['mqtt', 'wss'],
    events: [
      'sensor.temperature.updated', 'sensor.humidity.updated',
      'device.motion.detected', 'device.door.opened', 'device.door.closed',
      'device.light.toggled', 'device.alarm.triggered',
      'hub.status.changed', 'firmware.update.available',
    ],
    schemaRef: 'https://schema.org/IoTDevice',
  },
  {
    domain: 'ecommerce-orders',
    tags: ['ecommerce', 'orders', 'retail'],
    protocols: ['kafka', 'amqp'],
    events: [
      'order.created', 'order.confirmed', 'order.shipped', 'order.delivered',
      'order.cancelled', 'order.returned', 'cart.abandoned',
      'product.viewed', 'review.submitted',
    ],
    schemaRef: 'https://schema.org/Order',
  },
  {
    domain: 'healthcare-hl7',
    tags: ['healthcare', 'hl7', 'fhir'],
    protocols: ['amqp', 'https'],
    events: [
      'patient.admitted', 'patient.discharged', 'patient.transferred',
      'observation.created', 'labresult.received', 'prescription.issued',
      'appointment.scheduled', 'appointment.cancelled', 'alert.critical',
    ],
    schemaRef: 'https://schema.org/MedicalCondition',
  },
  {
    domain: 'financial-market',
    tags: ['finance', 'market-data', 'trading'],
    protocols: ['ws', 'wss', 'kafka'],
    events: [
      'tick.price.updated', 'order.placed', 'order.filled', 'order.cancelled',
      'position.opened', 'position.closed', 'portfolio.rebalanced',
      'alert.price.threshold', 'news.sentiment.published',
    ],
    schemaRef: 'https://schema.org/InvestmentFund',
  },
  {
    domain: 'logistics-shipping',
    tags: ['logistics', 'shipping', 'tracking'],
    protocols: ['amqp', 'kafka'],
    events: [
      'shipment.created', 'shipment.picked-up', 'shipment.in-transit',
      'shipment.out-for-delivery', 'shipment.delivered', 'shipment.returned',
      'route.optimised', 'driver.location.updated', 'vehicle.status.changed',
    ],
    schemaRef: 'https://schema.org/ParcelDelivery',
  },
  {
    domain: 'social-media',
    tags: ['social', 'events', 'notifications'],
    protocols: ['kafka', 'https'],
    events: [
      'post.created', 'post.liked', 'post.shared', 'post.deleted',
      'comment.added', 'user.followed', 'user.unfollowed',
      'notification.sent', 'trending.detected',
    ],
    schemaRef: 'https://schema.org/SocialMediaPosting',
  },
  {
    domain: 'gaming-events',
    tags: ['gaming', 'realtime', 'multiplayer'],
    protocols: ['ws', 'wss', 'nats'],
    events: [
      'player.joined', 'player.left', 'player.action',
      'game.started', 'game.ended', 'score.updated',
      'achievement.unlocked', 'leaderboard.updated', 'match.found',
    ],
    schemaRef: 'https://schema.org/Game',
  },
  {
    domain: 'weather-monitoring',
    tags: ['weather', 'iot', 'environment'],
    protocols: ['mqtt', 'kafka'],
    events: [
      'weather.observation.recorded', 'weather.alert.issued',
      'forecast.updated', 'storm.detected', 'air-quality.measured',
      'uv-index.reported', 'wind.gust.recorded', 'rain.gauge.updated',
    ],
    schemaRef: 'https://schema.org/WeatherForecast',
  },
  {
    domain: 'user-identity',
    tags: ['identity', 'auth', 'users'],
    protocols: ['kafka', 'amqp'],
    events: [
      'user.registered', 'user.verified', 'user.login', 'user.logout',
      'user.password-changed', 'user.deleted', 'session.created',
      'session.expired', 'mfa.enrolled',
    ],
    schemaRef: 'https://schema.org/Person',
  },
  {
    domain: 'devops-cicd',
    tags: ['devops', 'ci-cd', 'deployments'],
    protocols: ['kafka', 'https', 'amqp'],
    events: [
      'build.started', 'build.succeeded', 'build.failed',
      'test.suite.completed', 'deployment.triggered', 'deployment.succeeded',
      'deployment.rolled-back', 'alert.incident.opened', 'alert.incident.resolved',
    ],
    schemaRef: 'https://schema.org/SoftwareApplication',
  },
  {
    domain: 'content-media',
    tags: ['media', 'content', 'streaming'],
    protocols: ['kafka', 'https', 'wss'],
    events: [
      'video.uploaded', 'video.transcoded', 'video.published',
      'stream.started', 'stream.ended', 'content.liked',
      'playlist.updated', 'subscription.renewed', 'ad.impression.recorded',
    ],
    schemaRef: 'https://schema.org/VideoObject',
  },
];

// ---------------------------------------------------------------------------
// Schema blueprints per domain
// ---------------------------------------------------------------------------

const SCHEMA_BLUEPRINTS = {
  payments: {
    PaymentEvent: {
      type: 'object',
      required: ['paymentId', 'amount', 'currency', 'status', 'timestamp'],
      properties: {
        paymentId: { type: 'string', format: 'uuid', description: 'Unique payment identifier' },
        amount: { type: 'number', minimum: 0, description: 'Payment amount in minor units' },
        currency: { type: 'string', pattern: '^[A-Z]{3}$', description: 'ISO 4217 currency code' },
        status: { type: 'string', enum: ['pending', 'succeeded', 'failed', 'refunded'] },
        customerId: { type: 'string', description: 'Customer identifier' },
        metadata: { type: 'object', description: 'Arbitrary key-value metadata' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    RefundEvent: {
      type: 'object',
      required: ['refundId', 'paymentId', 'amount'],
      properties: {
        refundId: { type: 'string', format: 'uuid' },
        paymentId: { type: 'string', format: 'uuid' },
        amount: { type: 'number', minimum: 0 },
        reason: { type: 'string', enum: ['duplicate', 'fraudulent', 'requested_by_customer'] },
        status: { type: 'string', enum: ['pending', 'succeeded', 'failed'] },
      },
    },
  },
  'iot-smart-home': {
    SensorReading: {
      type: 'object',
      required: ['deviceId', 'sensorType', 'value', 'unit', 'timestamp'],
      properties: {
        deviceId: { type: 'string', description: 'Unique device identifier' },
        sensorType: { type: 'string', enum: ['temperature', 'humidity', 'motion', 'light', 'co2'] },
        value: { type: 'number', description: 'Sensor reading value' },
        unit: { type: 'string', description: 'Measurement unit (e.g. °C, %, lux)' },
        location: { type: 'string', description: 'Physical location label' },
        batteryLevel: { type: 'integer', minimum: 0, maximum: 100 },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    DeviceEvent: {
      type: 'object',
      required: ['deviceId', 'eventType', 'timestamp'],
      properties: {
        deviceId: { type: 'string' },
        eventType: { type: 'string', enum: ['opened', 'closed', 'triggered', 'toggled', 'offline', 'online'] },
        userId: { type: 'string', description: 'User who triggered the event' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'ecommerce-orders': {
    OrderEvent: {
      type: 'object',
      required: ['orderId', 'customerId', 'status', 'timestamp'],
      properties: {
        orderId: { type: 'string', format: 'uuid' },
        customerId: { type: 'string' },
        status: { type: 'string', enum: ['created', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned'] },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              productId: { type: 'string' },
              quantity: { type: 'integer', minimum: 1 },
              unitPrice: { type: 'number', minimum: 0 },
            },
          },
        },
        totalAmount: { type: 'number', minimum: 0 },
        currency: { type: 'string', pattern: '^[A-Z]{3}$' },
        shippingAddress: { type: 'object', description: 'Destination address object' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    ProductEvent: {
      type: 'object',
      required: ['productId', 'eventType'],
      properties: {
        productId: { type: 'string' },
        eventType: { type: 'string', enum: ['viewed', 'added_to_cart', 'purchased', 'reviewed'] },
        userId: { type: 'string' },
        sessionId: { type: 'string' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'healthcare-hl7': {
    PatientEvent: {
      type: 'object',
      required: ['patientId', 'eventType', 'facilityId', 'timestamp'],
      properties: {
        patientId: { type: 'string', description: 'Anonymised patient identifier' },
        eventType: { type: 'string', enum: ['admitted', 'discharged', 'transferred', 'deceased'] },
        facilityId: { type: 'string' },
        ward: { type: 'string' },
        diagnosis: { type: 'string', description: 'ICD-10 code' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    Observation: {
      type: 'object',
      required: ['observationId', 'patientId', 'code', 'value'],
      properties: {
        observationId: { type: 'string', format: 'uuid' },
        patientId: { type: 'string' },
        code: { type: 'string', description: 'LOINC observation code' },
        value: { type: 'number' },
        unit: { type: 'string' },
        status: { type: 'string', enum: ['registered', 'preliminary', 'final', 'amended'] },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'financial-market': {
    PriceTick: {
      type: 'object',
      required: ['symbol', 'bid', 'ask', 'timestamp'],
      properties: {
        symbol: { type: 'string', description: 'Instrument ticker symbol' },
        bid: { type: 'number', minimum: 0 },
        ask: { type: 'number', minimum: 0 },
        last: { type: 'number', minimum: 0 },
        volume: { type: 'integer', minimum: 0 },
        exchange: { type: 'string' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    TradeOrder: {
      type: 'object',
      required: ['orderId', 'symbol', 'side', 'quantity', 'price'],
      properties: {
        orderId: { type: 'string', format: 'uuid' },
        symbol: { type: 'string' },
        side: { type: 'string', enum: ['buy', 'sell'] },
        type: { type: 'string', enum: ['market', 'limit', 'stop', 'stop-limit'] },
        quantity: { type: 'number', minimum: 0 },
        price: { type: 'number', minimum: 0 },
        status: { type: 'string', enum: ['pending', 'open', 'filled', 'partial', 'cancelled'] },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'logistics-shipping': {
    ShipmentEvent: {
      type: 'object',
      required: ['shipmentId', 'status', 'timestamp'],
      properties: {
        shipmentId: { type: 'string', format: 'uuid' },
        trackingNumber: { type: 'string' },
        status: { type: 'string', enum: ['created', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'returned'] },
        carrier: { type: 'string' },
        origin: { type: 'object', properties: { city: { type: 'string' }, country: { type: 'string' } } },
        destination: { type: 'object', properties: { city: { type: 'string' }, country: { type: 'string' } } },
        estimatedDelivery: { type: 'string', format: 'date' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    DriverLocation: {
      type: 'object',
      required: ['driverId', 'latitude', 'longitude', 'timestamp'],
      properties: {
        driverId: { type: 'string' },
        latitude: { type: 'number', minimum: -90, maximum: 90 },
        longitude: { type: 'number', minimum: -180, maximum: 180 },
        speed: { type: 'number', minimum: 0 },
        heading: { type: 'number', minimum: 0, maximum: 360 },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'social-media': {
    PostEvent: {
      type: 'object',
      required: ['postId', 'authorId', 'eventType', 'timestamp'],
      properties: {
        postId: { type: 'string', format: 'uuid' },
        authorId: { type: 'string' },
        eventType: { type: 'string', enum: ['created', 'liked', 'shared', 'commented', 'deleted'] },
        content: { type: 'string', maxLength: 5000 },
        mediaUrls: { type: 'array', items: { type: 'string', format: 'uri' } },
        tags: { type: 'array', items: { type: 'string' } },
        likesCount: { type: 'integer', minimum: 0 },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    UserRelationEvent: {
      type: 'object',
      required: ['actorId', 'targetId', 'action'],
      properties: {
        actorId: { type: 'string' },
        targetId: { type: 'string' },
        action: { type: 'string', enum: ['followed', 'unfollowed', 'blocked', 'muted'] },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'gaming-events': {
    PlayerEvent: {
      type: 'object',
      required: ['playerId', 'gameId', 'eventType', 'timestamp'],
      properties: {
        playerId: { type: 'string' },
        gameId: { type: 'string' },
        sessionId: { type: 'string' },
        eventType: { type: 'string', enum: ['joined', 'left', 'action', 'died', 'respawned'] },
        position: {
          type: 'object',
          properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } },
        },
        score: { type: 'integer', minimum: 0 },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    GameState: {
      type: 'object',
      required: ['gameId', 'status'],
      properties: {
        gameId: { type: 'string' },
        status: { type: 'string', enum: ['waiting', 'in_progress', 'paused', 'ended'] },
        players: { type: 'array', items: { type: 'string' } },
        round: { type: 'integer', minimum: 1 },
        maxPlayers: { type: 'integer', minimum: 2 },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'weather-monitoring': {
    WeatherObservation: {
      type: 'object',
      required: ['stationId', 'temperature', 'humidity', 'timestamp'],
      properties: {
        stationId: { type: 'string' },
        latitude: { type: 'number', minimum: -90, maximum: 90 },
        longitude: { type: 'number', minimum: -180, maximum: 180 },
        temperature: { type: 'number', description: 'Temperature in Celsius' },
        humidity: { type: 'number', minimum: 0, maximum: 100 },
        windSpeed: { type: 'number', minimum: 0 },
        windDirection: { type: 'number', minimum: 0, maximum: 360 },
        precipitation: { type: 'number', minimum: 0 },
        uvIndex: { type: 'number', minimum: 0 },
        airQualityIndex: { type: 'integer', minimum: 0 },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    WeatherAlert: {
      type: 'object',
      required: ['alertId', 'severity', 'phenomenon', 'areaCode'],
      properties: {
        alertId: { type: 'string', format: 'uuid' },
        severity: { type: 'string', enum: ['minor', 'moderate', 'severe', 'extreme'] },
        phenomenon: { type: 'string', enum: ['storm', 'flood', 'drought', 'heatwave', 'frost', 'fog'] },
        areaCode: { type: 'string', description: 'ISO 3166-2 region code' },
        onset: { type: 'string', format: 'date-time' },
        expires: { type: 'string', format: 'date-time' },
        description: { type: 'string' },
      },
    },
  },
  'user-identity': {
    UserEvent: {
      type: 'object',
      required: ['userId', 'eventType', 'timestamp'],
      properties: {
        userId: { type: 'string', format: 'uuid' },
        eventType: { type: 'string', enum: ['registered', 'verified', 'login', 'logout', 'password_changed', 'deleted'] },
        email: { type: 'string', format: 'email' },
        ipAddress: { type: 'string', format: 'ipv4' },
        userAgent: { type: 'string' },
        country: { type: 'string', pattern: '^[A-Z]{2}$' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    SessionEvent: {
      type: 'object',
      required: ['sessionId', 'userId', 'action'],
      properties: {
        sessionId: { type: 'string', format: 'uuid' },
        userId: { type: 'string', format: 'uuid' },
        action: { type: 'string', enum: ['created', 'refreshed', 'expired', 'revoked'] },
        expiresAt: { type: 'string', format: 'date-time' },
        scopes: { type: 'array', items: { type: 'string' } },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'devops-cicd': {
    BuildEvent: {
      type: 'object',
      required: ['buildId', 'pipelineId', 'status', 'timestamp'],
      properties: {
        buildId: { type: 'string', format: 'uuid' },
        pipelineId: { type: 'string' },
        commitSha: { type: 'string', pattern: '^[0-9a-f]{40}$' },
        branch: { type: 'string' },
        status: { type: 'string', enum: ['queued', 'running', 'succeeded', 'failed', 'cancelled'] },
        durationMs: { type: 'integer', minimum: 0 },
        triggeredBy: { type: 'string' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    DeploymentEvent: {
      type: 'object',
      required: ['deploymentId', 'environment', 'status'],
      properties: {
        deploymentId: { type: 'string', format: 'uuid' },
        environment: { type: 'string', enum: ['development', 'staging', 'production'] },
        service: { type: 'string' },
        version: { type: 'string' },
        status: { type: 'string', enum: ['triggered', 'in_progress', 'succeeded', 'failed', 'rolled_back'] },
        deployedBy: { type: 'string' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
  'content-media': {
    VideoEvent: {
      type: 'object',
      required: ['videoId', 'eventType', 'timestamp'],
      properties: {
        videoId: { type: 'string', format: 'uuid' },
        eventType: { type: 'string', enum: ['uploaded', 'transcoded', 'published', 'deleted', 'liked'] },
        uploaderId: { type: 'string' },
        title: { type: 'string', maxLength: 255 },
        durationSeconds: { type: 'integer', minimum: 0 },
        resolutions: { type: 'array', items: { type: 'string', enum: ['360p', '480p', '720p', '1080p', '4K'] } },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
    StreamEvent: {
      type: 'object',
      required: ['streamId', 'status', 'timestamp'],
      properties: {
        streamId: { type: 'string', format: 'uuid' },
        status: { type: 'string', enum: ['started', 'live', 'ended', 'interrupted'] },
        streamerId: { type: 'string' },
        viewerCount: { type: 'integer', minimum: 0 },
        peakViewers: { type: 'integer', minimum: 0 },
        bitrate: { type: 'integer', minimum: 0 },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
};

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------

function randomChoice(array) {
  return array[Math.floor(Math.random() * array.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomBool(probability = 0.5) {
  return Math.random() < probability;
}

function semver() {
  return `${randomInt(1, 5)}.${randomInt(0, 9)}.${randomInt(0, 20)}`;
}

function brokerHost(domain, protocol) {
  const vendors = {
    kafka: ['kafka.confluent.cloud', 'broker.kafka.internal', 'msk.aws.example.com'],
    mqtt: ['mqtt.hivemq.cloud', 'broker.mosquitto.org', 'iot.eclipse.org'],
    amqp: ['rabbitmq.internal', 'amqp.cloudamqp.com', 'mq.aws.example.com'],
    ws: ['ws.example.com', 'realtime.example.com'],
    wss: ['wss.example.com', 'secure-ws.example.com'],
    nats: ['nats.example.com', 'nats.internal'],
    stomp: ['stomp.activemq.org', 'stomp.internal'],
    http: ['api.example.com'],
    https: ['api.example.com', 'events.example.com'],
  };
  const list = vendors[protocol] || ['broker.example.com'];
  return randomChoice(list);
}

const PORT_MAP = {
  mqtt: 1883, mqtts: 8883, kafka: 9092, amqp: 5672, amqps: 5671,
  ws: 80, wss: 443, http: 80, https: 443, nats: 4222, stomp: 61613,
};

// ---------------------------------------------------------------------------
// AsyncAPI 3.0 document builder
// ---------------------------------------------------------------------------

function buildServer(protocol, host) {
  const port = PORT_MAP[protocol] || 80;
  return {
    host: `${host}:${port}`,
    protocol,
    description: `Production ${protocol.toUpperCase()} broker`,
    security: randomBool(0.4) ? [{ '$ref': '#/components/securitySchemes/apiKey' }] : [],
  };
}

function channelAddress(event) {
  // Transform 'order.created' → 'order/created', preserve IoT paths
  return event.replace(/\./g, '/');
}

function buildChannel(event, schemaNames, domainCfg) {
  const address = channelAddress(event);
  const messageName = event
    .split(/[./]/)
    .map(p => p.charAt(0).toUpperCase() + p.slice(1))
    .join('') + 'Message';

  const primarySchema = randomChoice(schemaNames);

  return {
    channelKey: event.replace(/[./]/g, '_'),
    address,
    channelDef: {
      address,
      description: `Channel for ${event} events`,
      messages: {
        [messageName]: {
          $ref: `#/components/messages/${messageName}`,
        },
      },
      tags: randomBool(0.5) ? [{ name: domainCfg.domain }] : undefined,
    },
    messageName,
    primarySchema,
  };
}

function buildOperation(channelKey, messageName, action, summary) {
  const opKey = `${action === 'send' ? 'publish' : 'consume'}${channelKey.replace(/_([a-z])/g, (_, l) => l.toUpperCase())}`;
  return {
    opKey,
    opDef: {
      action,
      channel: { $ref: `#/channels/${channelKey}` },
      summary,
      messages: [{ $ref: `#/channels/${channelKey}/messages/${messageName}` }],
      tags: randomBool(0.4) ? [{ name: action === 'send' ? 'producer' : 'consumer' }] : undefined,
    },
  };
}

function buildMessage(messageName, primarySchema, domainCfg) {
  return {
    name: messageName,
    title: messageName.replace(/([A-Z])/g, ' $1').trim(),
    summary: `Event message for ${domainCfg.domain}`,
    contentType: randomChoice(CONTENT_TYPES),
    tags: [{ name: domainCfg.domain }],
    payload: { $ref: `#/components/schemas/${primarySchema}` },
    headers: randomBool(0.5) ? {
      type: 'object',
      properties: {
        correlationId: { type: 'string', format: 'uuid', description: 'Correlation ID for tracing' },
        eventVersion: { type: 'string', description: 'Schema version' },
        source: { type: 'string', description: 'Originating service' },
      },
    } : undefined,
    examples: randomBool(0.4) ? [
      {
        name: 'Example',
        payload: { eventId: 'example-uuid', timestamp: '2024-01-01T00:00:00Z' },
      },
    ] : undefined,
  };
}

function generateAsyncAPIDocument(index, domainCfg) {
  const protocol = randomChoice(domainCfg.protocols);
  const host = brokerHost(domainCfg.domain, protocol);

  const schemaBlueprint = SCHEMA_BLUEPRINTS[domainCfg.domain] || {};
  const schemaNames = Object.keys(schemaBlueprint);
  if (schemaNames.length === 0) {
    schemaNames.push('GenericEvent');
    schemaBlueprint['GenericEvent'] = {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    };
  }

  // Pick a random subset of events
  const eventCount = randomInt(3, Math.min(7, domainCfg.events.length));
  const pickedEvents = [...domainCfg.events]
    .sort(() => Math.random() - 0.5)
    .slice(0, eventCount);

  const channels = {};
  const operations = {};
  const componentMessages = {};

  pickedEvents.forEach(event => {
    const { channelKey, channelDef, messageName, primarySchema } = buildChannel(event, schemaNames, domainCfg);
    channels[channelKey] = channelDef;
    componentMessages[messageName] = buildMessage(messageName, primarySchema, domainCfg);

    // Most events are produced (send); some are consumed (receive)
    const action = randomBool(0.65) ? 'send' : 'receive';
    const { opKey, opDef } = buildOperation(channelKey, messageName, action, `Handle ${event}`);
    operations[opKey] = opDef;
  });

  const hasOAuth = randomBool(0.3);
  const hasApiKey = randomBool(0.4);

  const doc = {
    asyncapi: '3.0.0',
    id: `urn:com:${domainCfg.domain}:${index}`,
    info: {
      title: `${domainCfg.domain.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')} API`,
      version: semver(),
      description: `AsyncAPI 3.0 specification for the ${domainCfg.domain} event-driven service`,
      license: { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
      tags: domainCfg.tags.map(t => ({ name: t })),
      externalDocs: {
        description: 'Official documentation',
        url: `https://docs.example.com/${domainCfg.domain}`,
      },
    },
    defaultContentType: 'application/json',
    servers: {
      production: buildServer(protocol, host),
      ...(randomBool(0.4) ? {
        staging: {
          host: `staging-${host}:${PORT_MAP[protocol] || 80}`,
          protocol,
          description: 'Staging environment',
        },
      } : {}),
    },
    channels,
    operations,
    components: {
      messages: componentMessages,
      schemas: schemaBlueprint,
      ...(hasApiKey || hasOAuth ? {
        securitySchemes: {
          ...(hasApiKey ? {
            apiKey: {
              type: 'apiKey',
              in: 'user',
              description: 'API key for service authentication',
            },
          } : {}),
          ...(hasOAuth ? {
            oauth2: {
              type: 'oauth2',
              flows: {
                clientCredentials: {
                  tokenUrl: 'https://auth.example.com/oauth2/token',
                  scopes: {
                    [`${domainCfg.domain}:read`]: `Read access to ${domainCfg.domain}`,
                    [`${domainCfg.domain}:write`]: `Write access to ${domainCfg.domain}`,
                  },
                },
              },
            },
          } : {}),
        },
      } : {}),
    },
  };

  return doc;
}

// ---------------------------------------------------------------------------
// AsyncAPI 2.6.0 builder (publish/subscribe style)
// ---------------------------------------------------------------------------

function buildServerV2(protocol, host) {
  const port = PORT_MAP[protocol] || 80;
  return {
    url: `${protocol}://${host}:${port}`,
    protocol,
    description: `Production ${protocol.toUpperCase()} broker`,
  };
}

function generateAsyncAPIDocumentV2(index, domainCfg) {
  const protocol = randomChoice(domainCfg.protocols);
  const host = brokerHost(domainCfg.domain, protocol);

  const schemaBlueprint = SCHEMA_BLUEPRINTS[domainCfg.domain] || {};
  const schemaNames = Object.keys(schemaBlueprint);
  if (schemaNames.length === 0) {
    schemaNames.push('GenericEvent');
    schemaBlueprint['GenericEvent'] = {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    };
  }

  const eventCount = randomInt(3, Math.min(7, domainCfg.events.length));
  const pickedEvents = [...domainCfg.events]
    .sort(() => Math.random() - 0.5)
    .slice(0, eventCount);

  const channels = {};

  pickedEvents.forEach(event => {
    const address = event.replace(/\./g, '/');
    const messageName = event
      .split(/[./]/)
      .map(p => p.charAt(0).toUpperCase() + p.slice(1))
      .join('') + 'Message';
    const primarySchema = randomChoice(schemaNames);

    const hasPub = randomBool(0.65);
    const hasSub = randomBool(0.55);

    channels[address] = {
      description: `Channel for ${event} events`,
      ...(hasPub ? {
        publish: {
          operationId: `publish_${messageName}`,
          summary: `Publish ${event}`,
          message: {
            name: messageName,
            contentType: randomChoice(CONTENT_TYPES),
            payload: { $ref: `#/components/schemas/${primarySchema}` },
            ...(randomBool(0.4) ? {
              headers: {
                type: 'object',
                properties: {
                  correlationId: { type: 'string', format: 'uuid' },
                  source: { type: 'string' },
                },
              },
            } : {}),
          },
        },
      } : {}),
      ...(hasSub ? {
        subscribe: {
          operationId: `subscribe_${messageName}`,
          summary: `Subscribe to ${event}`,
          message: {
            name: messageName,
            contentType: randomChoice(CONTENT_TYPES),
            payload: { $ref: `#/components/schemas/${primarySchema}` },
          },
        },
      } : {}),
    };
  });

  const hasOAuth = randomBool(0.3);
  const hasApiKey = randomBool(0.4);

  return {
    asyncapi: '2.6.0',
    id: `urn:com:${domainCfg.domain}:v2:${index}`,
    info: {
      title: `${domainCfg.domain.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')} API`,
      version: semver(),
      description: `AsyncAPI 2.6 specification for the ${domainCfg.domain} event-driven service`,
      license: { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
      tags: domainCfg.tags.map(t => ({ name: t })),
    },
    defaultContentType: 'application/json',
    servers: {
      production: buildServerV2(protocol, host),
      ...(randomBool(0.4) ? {
        staging: {
          url: `${protocol}://staging-${host}:${PORT_MAP[protocol] || 80}`,
          protocol,
          description: 'Staging environment',
        },
      } : {}),
    },
    channels,
    components: {
      schemas: schemaBlueprint,
      ...(hasApiKey || hasOAuth ? {
        securitySchemes: {
          ...(hasApiKey ? {
            apiKey: { type: 'apiKey', in: 'user' },
          } : {}),
          ...(hasOAuth ? {
            oauth2: {
              type: 'oauth2',
              flows: {
                clientCredentials: {
                  tokenUrl: 'https://auth.example.com/oauth2/token',
                  scopes: {
                    [`${domainCfg.domain}:read`]: `Read ${domainCfg.domain}`,
                    [`${domainCfg.domain}:write`]: `Write ${domainCfg.domain}`,
                  },
                },
              },
            },
          } : {}),
        },
      } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Main  (70% v3.0, 30% v2.6 by default; pass --v3ratio=N to override)
// ---------------------------------------------------------------------------

async function main() {
  const count = parseInt(process.argv[2]) || 100;

  // --v3ratio=70 means 70% AsyncAPI 3.0, rest 2.6.0
  const ratioArg = process.argv.find(a => a.startsWith('--v3ratio='));
  const v3ratio = ratioArg ? parseInt(ratioArg.split('=')[1]) / 100 : 0.70;

  const v3count = Math.round(count * v3ratio);
  const v2count = count - v3count;

  console.log(`Generating ${count} AsyncAPI documents  (v3.0: ${v3count}  v2.6: ${v2count}  ratio ${Math.round(v3ratio*100)}/${Math.round((1-v3ratio)*100)})\n`);

  const documents = [];
  const start = Date.now();

  for (let i = 1; i <= count; i++) {
    const domainCfg = DOMAIN_CATALOGUE[(i - 1) % DOMAIN_CATALOGUE.length];
    const isV3 = i <= v3count;
    const doc = isV3
      ? generateAsyncAPIDocument(i, domainCfg)
      : generateAsyncAPIDocumentV2(i, domainCfg);
    documents.push(doc);

    if (i % 100 === 0) {
      process.stdout.write(`\r  Generated ${i}/${count} documents...`);
    }
  }

  // Shuffle so v3/v2 docs are interleaved
  for (let i = documents.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [documents[i], documents[j]] = [documents[j], documents[i]];
  }

  const elapsed = Date.now() - start;
  const actualV3 = documents.filter(d => d.asyncapi === '3.0.0').length;
  const actualV2 = documents.filter(d => d.asyncapi === '2.6.0').length;

  console.log(`\n\n✅ Generated ${count} documents in ${elapsed}ms`);
  console.log(`\n📊 Statistics:`);
  console.log(`  - AsyncAPI 3.0.0 : ${actualV3}`);
  console.log(`  - AsyncAPI 2.6.0 : ${actualV2}`);
  console.log(`  - Avg channels (v3): ${(documents.filter(d=>d.asyncapi==='3.0.0').reduce((s,d)=>s+Object.keys(d.channels).length,0)/Math.max(actualV3,1)).toFixed(1)}`);
  console.log(`  - Avg channels (v2): ${(documents.filter(d=>d.asyncapi==='2.6.0').reduce((s,d)=>s+Object.keys(d.channels).length,0)/Math.max(actualV2,1)).toFixed(1)}`);
  console.log(`  - Domains covered: ${DOMAIN_CATALOGUE.length}`);

  const fs = require('fs');
  const path = require('path');

  const outputDir = path.join(__dirname, '../test-data');
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const outputFile = path.join(outputDir, `asyncapi-test-${count}.json`);
  fs.writeFileSync(outputFile, JSON.stringify(documents, null, 2));

  console.log(`\n💾 Saved to: ${outputFile}`);
  console.log(`   Size: ${(fs.statSync(outputFile).size / 1024 / 1024).toFixed(2)} MB`);
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = { generateAsyncAPIDocument, generateAsyncAPIDocumentV2, DOMAIN_CATALOGUE };
