/**
 * Media Type (Content-Type) Ranges
 * 
 * Maps specific media types to their wildcard equivalents for
 * automatic expansion in queries.
 * 
 * Reference: Thesis Section 5.5.2 (lines 2266-2274)
 * 
 * When searching for "application/json", also return:
 * - "application/..." (all application types)
 * - all types wildcard
 */

/**
 * Get wildcard variants for a media type
 * 
 * Examples:
 * - "application/json" -> ["application/json", "application/...", all_types]
 * - "text/plain" -> ["text/plain", "text/...", all_types]
 * - "application/..." -> ["application/...", all_types]
 * - all_types -> [all_types]
 */
function getMediaTypeWildcards(mediaType) {
  if (!mediaType || typeof mediaType !== 'string') {
    return [];
  }
  
  const variants = [mediaType];
  const parts = mediaType.split('/');
  
  if (parts.length !== 2) {
    return variants;
  }
  
  const [type, subtype] = parts;
  
  // Add type/* wildcard if not already wildcarded
  if (subtype !== '*') {
    variants.push(`${type}/*`);
  }
  
  // Add */* if not already included
  if (mediaType !== '*/*') {
    variants.push('*/*');
  }
  
  return variants;
}

/**
 * Common media type families
 */
const MediaTypeFamilies = {
  APPLICATION: 'application',
  TEXT: 'text',
  IMAGE: 'image',
  VIDEO: 'video',
  AUDIO: 'audio',
  MULTIPART: 'multipart',
  MESSAGE: 'message',
  FONT: 'font',
  MODEL: 'model',
  WILDCARD: '*',
};

/**
 * Check if two media types are compatible
 * (considering wildcards)
 */
function areMediaTypesCompatible(type1, type2) {
  if (!type1 || !type2) return false;
  if (type1 === type2) return true;
  
  const parts1 = type1.split('/');
  const parts2 = type2.split('/');
  
  if (parts1.length !== 2 || parts2.length !== 2) return false;
  
  const [t1, st1] = parts1;
  const [t2, st2] = parts2;
  
  // If either is */* they match
  if (type1 === '*/*' || type2 === '*/*') return true;
  
  // If types differ, check wildcard
  if (t1 !== t2) return false;
  
  // Same type, check subtype
  return st1 === '*' || st2 === '*';
}

module.exports = {
  getMediaTypeWildcards,
  MediaTypeFamilies,
  areMediaTypesCompatible,
};
