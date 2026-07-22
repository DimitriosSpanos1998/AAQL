/**
 * Semantic Reasoner for AAQL
 * 
 * Provides semantic reasoning capabilities for AAQL queries, particularly for
 * x-refersTo, x-kindOf, and x-operationType semantic annotations.
 * 
 * Implements a lightweight reasoner similar to Apache Jena's TransitiveReasoner
 * for rdfs:subClassOf relationships.
 * 
 * Reference: Thesis Section 5.1 - Choice of tools
 */

/**
 * Curated Schema.org class hierarchy
 * Maps concepts to their parent concepts (rdfs:subClassOf relationships)
 * This is a simplified subset - can be extended or loaded from full schema.org
 */
const SCHEMA_ORG_HIERARCHY = {
  // Thing is the root class
  'https://schema.org/Thing': [],
  
  // Action hierarchy
  'https://schema.org/Action': ['https://schema.org/Thing'],
  'https://schema.org/SearchAction': ['https://schema.org/Action', 'https://schema.org/Thing'],
  'https://schema.org/CreateAction': ['https://schema.org/Action', 'https://schema.org/Thing'],
  'https://schema.org/UpdateAction': ['https://schema.org/Action', 'https://schema.org/Thing'],
  'https://schema.org/DeleteAction': ['https://schema.org/Action', 'https://schema.org/Thing'],
  'https://schema.org/ViewAction': ['https://schema.org/Action', 'https://schema.org/Thing'],
  'https://schema.org/TradeAction': ['https://schema.org/Action', 'https://schema.org/Thing'],
  'https://schema.org/BuyAction': ['https://schema.org/TradeAction', 'https://schema.org/Action', 'https://schema.org/Thing'],
  'https://schema.org/SellAction': ['https://schema.org/TradeAction', 'https://schema.org/Action', 'https://schema.org/Thing'],
  
  // Person and related classes
  'https://schema.org/Person': ['https://schema.org/Thing'],
  'https://schema.org/Employee': ['https://schema.org/Person', 'https://schema.org/Thing'],
  'https://schema.org/Customer': ['https://schema.org/Person', 'https://schema.org/Thing'],
  'https://schema.org/User': ['https://schema.org/Person', 'https://schema.org/Thing'],
  'https://schema.org/Author': ['https://schema.org/Person', 'https://schema.org/Thing'],
  
  // Organization hierarchy
  'https://schema.org/Organization': ['https://schema.org/Thing'],
  'https://schema.org/Company': ['https://schema.org/Organization', 'https://schema.org/Thing'],
  'https://schema.org/Store': ['https://schema.org/Organization', 'https://schema.org/Thing'],
  'https://schema.org/LocalBusiness': ['https://schema.org/Organization', 'https://schema.org/Thing'],
  
  // Product and Offer hierarchies
  'https://schema.org/Product': ['https://schema.org/Thing'],
  'https://schema.org/Offer': ['https://schema.org/Thing'],
  'https://schema.org/AggregateOffer': ['https://schema.org/Offer', 'https://schema.org/Thing'],
  
  // Collection types
  'https://schema.org/Collection': ['https://schema.org/Thing'],
  'https://schema.org/ProductCollection': ['https://schema.org/Collection', 'https://schema.org/Thing'],
  'https://schema.org/BreadcrumbList': ['https://schema.org/Collection', 'https://schema.org/Thing'],
  
  // Event hierarchy
  'https://schema.org/Event': ['https://schema.org/Thing'],
  'https://schema.org/SocialEvent': ['https://schema.org/Event', 'https://schema.org/Thing'],
  'https://schema.org/PublicationEvent': ['https://schema.org/Event', 'https://schema.org/Thing'],
  
  // Creative work hierarchy
  'https://schema.org/CreativeWork': ['https://schema.org/Thing'],
  'https://schema.org/Movie': ['https://schema.org/CreativeWork', 'https://schema.org/Thing'],
  'https://schema.org/Article': ['https://schema.org/CreativeWork', 'https://schema.org/Thing'],
  'https://schema.org/MediaObject': ['https://schema.org/CreativeWork', 'https://schema.org/Thing'],
  'https://schema.org/VideoObject': ['https://schema.org/MediaObject', 'https://schema.org/CreativeWork', 'https://schema.org/Thing'],
  
  // Place hierarchy
  'https://schema.org/Place': ['https://schema.org/Thing'],
  'https://schema.org/LocalBusiness': ['https://schema.org/Place', 'https://schema.org/Thing'],
  'https://schema.org/City': ['https://schema.org/Place', 'https://schema.org/Thing'],
  'https://schema.org/Address': ['https://schema.org/Thing'],
  
  // Intangible hierarchy
  'https://schema.org/Intangible': ['https://schema.org/Thing'],
  'https://schema.org/Quantity': ['https://schema.org/Intangible', 'https://schema.org/Thing'],
  'https://schema.org/Duration': ['https://schema.org/Quantity', 'https://schema.org/Intangible', 'https://schema.org/Thing'],
  'https://schema.org/Accommodation': ['https://schema.org/Place', 'https://schema.org/Thing'],
};

/**
 * Semantic Reasoner Class
 * Provides transitive reasoning over rdfs:subClassOf relationships
 */
class SemanticReasoner {
  constructor() {
    this.hierarchy = SCHEMA_ORG_HIERARCHY;
    this.subclassCache = new Map(); // Cache for subclass queries
    this.superclassCache = new Map(); // Cache for superclass queries
  }

  /**
   * Load custom schema hierarchy (for testing or alternative ontologies)
   * @param {Object} hierarchy - Custom hierarchy object
   */
  loadHierarchy(hierarchy) {
    this.hierarchy = hierarchy;
    this.clearCache();
  }

  /**
   * Extend the hierarchy with additional relationships
   * @param {Object} additionalHierarchy - New relationships to add
   */
  addHierarchy(additionalHierarchy) {
    this.hierarchy = { ...this.hierarchy, ...additionalHierarchy };
    this.clearCache();
  }

  /**
   * Clear all caches
   */
  clearCache() {
    this.subclassCache.clear();
    this.superclassCache.clear();
  }

  /**
   * Find all subclasses of a given concept (transitive closure)
   * Used for x-kindOf queries - returns all specializations
   * @param {string} conceptUri - The concept URI (e.g., 'https://schema.org/Store')
   * @returns {Set<string>} All subclasses including the concept itself
   */
  findSubclasses(conceptUri) {
    // Return cached result if available
    if (this.subclassCache.has(conceptUri)) {
      return this.subclassCache.get(conceptUri);
    }

    const subclasses = new Set();
    subclasses.add(conceptUri); // Include the concept itself

    // Find all entries where conceptUri is in their parent list
    Object.keys(this.hierarchy).forEach(candidate => {
      const parents = this.hierarchy[candidate] || [];
      if (parents.includes(conceptUri)) {
        // This candidate is a direct child, find its subclasses recursively
        const childSubclasses = this.findSubclasses(candidate);
        childSubclasses.forEach(sub => subclasses.add(sub));
      }
    });

    // Cache the result
    this.subclassCache.set(conceptUri, subclasses);
    return subclasses;
  }

  /**
   * Find all superclasses of a given concept (transitive closure)
   * @param {string} conceptUri - The concept URI
   * @returns {Set<string>} All superclasses including the concept itself
   */
  findSuperclasses(conceptUri) {
    // Return cached result if available
    if (this.superclassCache.has(conceptUri)) {
      return this.superclassCache.get(conceptUri);
    }

    const superclasses = new Set();
    superclasses.add(conceptUri); // Include the concept itself

    // Get direct parents
    const directParents = this.hierarchy[conceptUri] || [];
    directParents.forEach(parent => {
      if (parent !== conceptUri) { // Avoid cycles
        const parentSuperclasses = this.findSuperclasses(parent);
        parentSuperclasses.forEach(sup => superclasses.add(sup));
      }
    });

    // Cache the result
    this.superclassCache.set(conceptUri, superclasses);
    return superclasses;
  }

  /**
   * Check if conceptB is a specialization of conceptA (x-kindOf relationship)
   * Returns true if conceptB is a subclass of conceptA
   * @param {string} conceptB - The potential subclass
   * @param {string} conceptA - The potential superclass
   * @returns {boolean} True if B is a specialization of A
   */
  isSpecializationOf(conceptB, conceptA) {
    const superclasses = this.findSuperclasses(conceptB);
    return superclasses.has(conceptA);
  }

  /**
   * Check if two concepts are related (either is subclass of other)
   * @param {string} conceptA - First concept
   * @param {string} conceptB - Second concept
   * @returns {boolean} True if concepts are related
   */
  areRelated(conceptA, conceptB) {
    return this.isSpecializationOf(conceptA, conceptB) || this.isSpecializationOf(conceptB, conceptA);
  }

  /**
   * Get all concepts that match a semantic annotation query
   * Handles x-refersTo (exact match) and x-kindOf (subclass matches)
   * 
   * Usage in queries:
   * - x-refersTo = "https://schema.org/Person" (exact)
   * - x-kindOf = "https://schema.org/Store" (finds Store, LocalBusiness as subclasses)
   * 
   * @param {string} queryConcept - The concept to query from schema.org
   * @param {string} annotationType - Type of annotation: 'refersTo' or 'kindOf'
   * @returns {Set<string>} Matching concepts
   */
  getMatchingConcepts(queryConcept, annotationType = 'refersTo') {
    if (annotationType === 'kindOf') {
      // x-kindOf: find all subclasses (specializations)
      return this.findSubclasses(queryConcept);
    } else {
      // x-refersTo: exact match (but still include the concept)
      return new Set([queryConcept]);
    }
  }

  /**
   * Normalize a concept URI (handle variations)
   * @param {string} uri - The URI to normalize
   * @returns {string} Normalized URI
   */
  normalizeUri(uri) {
    // Ensure https:// prefix
    if (uri.startsWith('http://schema.org/')) {
      return uri.replace('http://', 'https://');
    }
    // Add https://schema.org/ prefix if missing
    if (!uri.includes('://')) {
      return `https://schema.org/${uri}`;
    }
    return uri;
  }
}

// Create singleton instance
const reasoner = new SemanticReasoner();

module.exports = {
  SemanticReasoner,
  reasoner, // Singleton instance for convenience
};
