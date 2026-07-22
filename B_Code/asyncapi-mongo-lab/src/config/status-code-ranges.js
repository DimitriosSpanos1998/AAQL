/**
 * HTTP Status Code Ranges
 * 
 * Maps status code ranges (e.g., "2XX", "3XX") to numeric ranges
 * for query translation and validation.
 * 
 * Reference: Thesis Section 5.5.2 (lines 2252-2265)
 */

const StatusCodeRanges = {
  // Information responses
  '1XX': { min: 100, max: 199 },
  
  // Success responses
  '2XX': { min: 200, max: 299 },
  
  // Redirection messages
  '3XX': { min: 300, max: 399 },
  
  // Client error responses
  '4XX': { min: 400, max: 499 },
  
  // Server error responses
  '5XX': { min: 500, max: 599 },
};

/**
 * Get all status code ranges that satisfy a numeric condition
 * 
 * For example:
 * - statusCode < 201 → includes "1XX"
 * - statusCode >= 400 → includes "4XX", "5XX"
 * - statusCode > 200 → includes "3XX", "4XX", "5XX"
 */
function getApplicableRanges(operator, statusCode) {
  const applicableRanges = [];
  const code = parseInt(statusCode, 10);
  
  if (isNaN(code)) {
    return applicableRanges;
  }
  
  for (const [rangeKey, range] of Object.entries(StatusCodeRanges)) {
    let applies = false;
    
    switch (operator) {
      case '=':
      case 'EQ':
        // Exact match with a range: only if range contains the code
        applies = code >= range.min && code <= range.max;
        break;
      case '<>':
      case 'NE':
        // Not equal: not in this range
        applies = !(code >= range.min && code <= range.max);
        break;
      case '<':
      case 'LT':
        // Less than: ranges that end before the code
        applies = range.max < code;
        break;
      case '<=':
      case 'LTE':
        // Less than or equal: ranges that end before or at the code
        applies = range.max <= code;
        break;
      case '>':
      case 'GT':
        // Greater than: ranges that start after the code
        applies = range.min > code;
        break;
      case '>=':
      case 'GTE':
        // Greater than or equal: ranges that start after or at the code
        applies = range.min >= code;
        break;
    }
    
    if (applies) {
      applicableRanges.push(rangeKey);
    }
  }
  
  return applicableRanges;
}

module.exports = {
  StatusCodeRanges,
  getApplicableRanges,
};
