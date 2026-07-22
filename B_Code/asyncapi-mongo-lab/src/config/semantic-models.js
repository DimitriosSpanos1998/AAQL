/**
 * Semantic Models Configuration
 * 
 * This file allows you to configure which semantic models/ontologies
 * are loaded and available to the query system.
 * 
 * You can:
 * - Enable/disable built-in Schema.org
 * - Load custom ontologies from files
 * - Define custom class hierarchies programmatically
 */

const path = require('path');

/**
 * Configuration for semantic model loading
 */
const semanticModelsConfig = {
  // Enable/disable built-in Schema.org hierarchy
  enableSchemaOrg: true,

  // Custom ontologies to load
  customOntologies: [
    // Example:
    // {
    //   name: 'MyCustomOntology',
    //   source: 'file', // 'file' or 'inline'
    //   path: path.join(__dirname, './ontologies/my-custom.json'),
    //   // OR inline:
    //   hierarchy: {
    //     'https://custom.org/Type1': [],
    //     'https://custom.org/Type2': ['https://custom.org/Type1'],
    //   }
    // }
  ],

  // Cache configuration
  cache: {
    enabled: true,
    // Could add TTL if needed for dynamic hierarchies
    ttl: null, // null = no expiration
  },

  // Reasoner options
  reasoner: {
    // Support transitive closure (default: true)
    transitiveClosure: true,
    
    // Maximum depth for reasoning (prevents infinite loops)
    // null = unlimited
    maxDepth: null,
  },
};

/**
 * Example custom DomainModel for E-commerce
 * Uncomment to use
 */
const ECOMMERCE_DOMAIN_MODEL = {
  // Extends Schema.org Product hierarchy
  'https://ecommerce.example.com/PhysicalProduct': [
    'https://schema.org/Product',
    'https://schema.org/Thing'
  ],
  'https://ecommerce.example.com/DigitalProduct': [
    'https://schema.org/Product',
    'https://schema.org/Thing'
  ],
  'https://ecommerce.example.com/Subscription': [
    'https://schema.org/Product',
    'https://schema.org/Thing'
  ],
  'https://ecommerce.example.com/Bundle': [
    'https://schema.org/Product',
    'https://schema.org/Thing'
  ],
};

/**
 * Example custom DomainModel for Healthcare
 * Uncomment to use
 */
const HEALTHCARE_DOMAIN_MODEL = {
  'https://healthcare.example.com/Patient': [
    'https://schema.org/Person',
    'https://schema.org/Thing'
  ],
  'https://healthcare.example.com/Provider': [
    'https://schema.org/Organization',
    'https://schema.org/Thing'
  ],
  'https://healthcare.example.com/MedicalRecord': [
    'https://schema.org/CreativeWork',
    'https://schema.org/Thing'
  ],
};

/**
 * Function to load ontologies based on configuration
 * Called by the semantic reasoner initialization
 * 
 * @param {SemanticReasoner} reasoner - The reasoner instance to configure
 * @returns {void}
 */
function loadSemanticModels(reasoner) {
  if (!reasoner) {
    throw new Error('Reasoner instance required');
  }

  // Load custom ontologies
  if (semanticModelsConfig.customOntologies && semanticModelsConfig.customOntologies.length > 0) {
    semanticModelsConfig.customOntologies.forEach(ontology => {
      try {
        let hierarchy;

        if (ontology.source === 'file') {
          // Load from JSON file
          const filePath = path.resolve(ontology.path);
          hierarchy = require(filePath);
        } else if (ontology.source === 'inline') {
          // Use inline hierarchy
          hierarchy = ontology.hierarchy;
        }

        if (hierarchy) {
          reasoner.addHierarchy(hierarchy);
          console.log(`Loaded semantic model: ${ontology.name}`);
        }
      } catch (error) {
        console.warn(`Failed to load semantic model ${ontology.name}:`, error.message);
      }
    });
  }
}

/**
 * Function to register a custom domain model
 * 
 * @param {SemanticReasoner} reasoner - The reasoner instance
 * @param {string} domainName - Name of the domain (e.g., 'ecommerce')
 * @param {Object} hierarchy - The hierarchy object
 */
function registerDomainModel(reasoner, domainName, hierarchy) {
  try {
    reasoner.addHierarchy(hierarchy);
    console.log(`Registered domain model: ${domainName}`);
  } catch (error) {
    console.error(`Failed to register domain model ${domainName}:`, error);
    throw error;
  }
}

module.exports = {
  semanticModelsConfig,
  loadSemanticModels,
  registerDomainModel,
  
  // Export example domain models
  ECOMMERCE_DOMAIN_MODEL,
  HEALTHCARE_DOMAIN_MODEL,
};
