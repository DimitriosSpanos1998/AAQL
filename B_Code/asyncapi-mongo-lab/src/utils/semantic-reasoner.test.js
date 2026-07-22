/**
 * Semantic Reasoner Tests
 * Tests for transitive reasoning over rdfs:subClassOf relationships
 */

const { SemanticReasoner } = require('../utils/semantic-reasoner');

describe('SemanticReasoner', () => {
  let reasoner;

  beforeEach(() => {
    reasoner = new SemanticReasoner();
  });

  describe('findSubclasses', () => {
    test('finds direct subclasses', () => {
      const subclasses = reasoner.findSubclasses('https://schema.org/Action');
      expect(subclasses.has('https://schema.org/SearchAction')).toBe(true);
      expect(subclasses.has('https://schema.org/CreateAction')).toBe(true);
    });

    test('includes the concept itself', () => {
      const subclasses = reasoner.findSubclasses('https://schema.org/Store');
      expect(subclasses.has('https://schema.org/Store')).toBe(true);
    });

    test('finds transitive subclasses', () => {
      const subclasses = reasoner.findSubclasses('https://schema.org/Person');
      expect(subclasses.has('https://schema.org/Employee')).toBe(true);
      expect(subclasses.has('https://schema.org/Customer')).toBe(true);
    });

    test('caches results for performance', () => {
      // First call
      const subclasses1 = reasoner.findSubclasses('https://schema.org/Thing');
      
      // Verify cache is used on second call (same object will be returned)
      const subclasses2 = reasoner.findSubclasses('https://schema.org/Thing');
      expect(subclasses1).toBe(subclasses2);
    });

    test('returns empty set for unknown concept', () => {
      const subclasses = reasoner.findSubclasses('https://schema.org/UnknownClass');
      expect(subclasses.size).toBe(1); // Only the concept itself
      expect(subclasses.has('https://schema.org/UnknownClass')).toBe(true);
    });
  });

  describe('findSuperclasses', () => {
    test('finds direct superclasses', () => {
      const superclasses = reasoner.findSuperclasses('https://schema.org/SearchAction');
      expect(superclasses.has('https://schema.org/Action')).toBe(true);
    });

    test('finds transitive superclasses', () => {
      const superclasses = reasoner.findSuperclasses('https://schema.org/SearchAction');
      expect(superclasses.has('https://schema.org/Thing')).toBe(true);
    });

    test('includes the concept itself', () => {
      const superclasses = reasoner.findSuperclasses('https://schema.org/Store');
      expect(superclasses.has('https://schema.org/Store')).toBe(true);
    });

    test('caches results for performance', () => {
      const superclasses1 = reasoner.findSuperclasses('https://schema.org/Employee');
      const superclasses2 = reasoner.findSuperclasses('https://schema.org/Employee');
      expect(superclasses1).toBe(superclasses2);
    });
  });

  describe('isSpecializationOf', () => {
    test('returns true for direct specialization', () => {
      const result = reasoner.isSpecializationOf(
        'https://schema.org/Employee',
        'https://schema.org/Person'
      );
      expect(result).toBe(true);
    });

    test('returns true for transitive specialization', () => {
      const result = reasoner.isSpecializationOf(
        'https://schema.org/SearchAction',
        'https://schema.org/Thing'
      );
      expect(result).toBe(true);
    });

    test('returns false for non-specialization', () => {
      const result = reasoner.isSpecializationOf(
        'https://schema.org/Person',
        'https://schema.org/Organization'
      );
      expect(result).toBe(false);
    });

    test('returns false for reverse relationship', () => {
      const result = reasoner.isSpecializationOf(
        'https://schema.org/Person',
        'https://schema.org/Employee'
      );
      expect(result).toBe(false);
    });
  });

  describe('getMatchingConcepts', () => {
    test('returns exact concept for refersTo annotation', () => {
      const concepts = reasoner.getMatchingConcepts(
        'https://schema.org/Person',
        'refersTo'
      );
      expect(concepts.size).toBe(1);
      expect(concepts.has('https://schema.org/Person')).toBe(true);
    });

    test('returns concept and subclasses for kindOf annotation', () => {
      const concepts = reasoner.getMatchingConcepts(
        'https://schema.org/Person',
        'kindOf'
      );
      expect(concepts.has('https://schema.org/Person')).toBe(true);
      expect(concepts.has('https://schema.org/Employee')).toBe(true);
      expect(concepts.has('https://schema.org/Customer')).toBe(true);
    });

    test('returns all action subclasses for Action kindOf', () => {
      const concepts = reasoner.getMatchingConcepts(
        'https://schema.org/Action',
        'kindOf'
      );
      expect(concepts.has('https://schema.org/SearchAction')).toBe(true);
      expect(concepts.has('https://schema.org/CreateAction')).toBe(true);
      expect(concepts.has('https://schema.org/BuyAction')).toBe(true);
    });
  });

  describe('normalizeUri', () => {
    test('normalizes http to https for schema.org', () => {
      const normalized = reasoner.normalizeUri('http://schema.org/Person');
      expect(normalized).toBe('https://schema.org/Person');
    });

    test('adds schema.org prefix if missing', () => {
      const normalized = reasoner.normalizeUri('Person');
      expect(normalized).toBe('https://schema.org/Person');
    });

    test('keeps already normalized URIs unchanged', () => {
      const uri = 'https://schema.org/Person';
      const normalized = reasoner.normalizeUri(uri);
      expect(normalized).toBe(uri);
    });
  });

  describe('custom hierarchy', () => {
    test('loadHierarchy replaces the hierarchy', () => {
      const customHierarchy = {
        'https://example.org/Thing': [],
        'https://example.org/A': ['https://example.org/Thing'],
        'https://example.org/B': ['https://example.org/A', 'https://example.org/Thing'],
      };

      reasoner.loadHierarchy(customHierarchy);

      const subclasses = reasoner.findSubclasses('https://example.org/A');
      expect(subclasses.has('https://example.org/B')).toBe(true);
      expect(subclasses.has('https://schema.org/Person')).toBe(false);
    });

    test('addHierarchy extends the existing hierarchy', () => {
      const additionalHierarchy = {
        'https://custom.org/CustomType': ['https://schema.org/Thing'],
        'https://custom.org/SpecialEntity': ['https://custom.org/CustomType', 'https://schema.org/Thing'],
      };

      reasoner.addHierarchy(additionalHierarchy);

      const subclasses = reasoner.findSubclasses('https://custom.org/CustomType');
      expect(subclasses.has('https://custom.org/SpecialEntity')).toBe(true);
      // Original hierarchy should still work
      expect(reasoner.isSpecializationOf(
        'https://schema.org/Employee',
        'https://schema.org/Person'
      )).toBe(true);
    });

    test('clearCache clears caches', () => {
      const subclasses1 = reasoner.findSubclasses('https://schema.org/Person');
      reasoner.clearCache();
      const subclasses2 = reasoner.findSubclasses('https://schema.org/Person');
      
      // Should be different objects after cache clear
      expect(subclasses1).not.toBe(subclasses2);
      // But contain the same values
      expect(subclasses1.size).toBe(subclasses2.size);
    });
  });

  describe('areRelated', () => {
    test('returns true when first is specialization of second', () => {
      const result = reasoner.areRelated(
        'https://schema.org/Employee',
        'https://schema.org/Person'
      );
      expect(result).toBe(true);
    });

    test('returns true when second is specialization of first', () => {
      const result = reasoner.areRelated(
        'https://schema.org/Person',
        'https://schema.org/Employee'
      );
      expect(result).toBe(true);
    });

    test('returns true when concepts are the same', () => {
      const result = reasoner.areRelated(
        'https://schema.org/Person',
        'https://schema.org/Person'
      );
      expect(result).toBe(true);
    });

    test('returns false when concepts are unrelated', () => {
      const result = reasoner.areRelated(
        'https://schema.org/Person',
        'https://schema.org/Organization'
      );
      expect(result).toBe(false);
    });
  });
});
