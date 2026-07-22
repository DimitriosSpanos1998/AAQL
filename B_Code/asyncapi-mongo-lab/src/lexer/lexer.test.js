/**
 * AAQL Lexer Tests
 * Basic smoke tests to verify the lexer tokenizes AAQL queries correctly
 */

const { Lexer, TokenType } = require('./aaql-lexer');

describe('AAQL Lexer', () => {
  test('tokenizes simple SELECT query', () => {
    const query = 'SELECT title FROM Service WHERE title LIKE "%MQTT%"';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens[0].type).toBe(TokenType.SELECT);
    expect(tokens[tokens.length - 1].type).toBe(TokenType.EOF);
  });

  test('recognizes table names', () => {
    const query = 'SELECT * FROM Broker WHERE protocol = "mqtt"';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    
    const tableToken = tokens.find(t => t.value === 'Broker');
    expect(tableToken).toBeDefined();
    expect(tableToken.type).toBe(TokenType.TABLE);
  });

  test('handles complex operators', () => {
    const query = 'SELECT name, type FROM SchemaDefinition WHERE type IN ("object", "array") ORDER BY name ASC';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    
    const inToken = tokens.find(t => t.type === TokenType.IN);
    expect(inToken).toBeDefined();
    expect(tokens.some(t => t.type === TokenType.ORDER)).toBe(true);
    expect(tokens.some(t => t.type === TokenType.ASC)).toBe(true);
  });

  test('tokenizes numbers and booleans', () => {
    const query = 'SELECT * FROM SchemaProperty WHERE required = true OR maximum >= 100';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    
    const boolToken = tokens.find(t => t.type === TokenType.BOOLEAN);
    const numToken = tokens.find(t => t.type === TokenType.NUMBER);
    
    expect(boolToken).toBeDefined();
    expect(numToken).toBeDefined();
    expect(Number(numToken.value)).toBe(100);
  });

  test('handles comments', () => {
    const query = `
      -- Find all MQTT brokers
      SELECT name, host FROM Broker 
      WHERE protocol = "mqtt"  // Production only
    `;
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    
    // Comments should be filtered out
    expect(tokens.every(t => t.type !== TokenType.COMMENT)).toBe(true);
    expect(tokens.some(t => t.type === TokenType.SELECT)).toBe(true);
    expect(tokens.some(t => t.type === TokenType.WHERE)).toBe(true);
  });
});
