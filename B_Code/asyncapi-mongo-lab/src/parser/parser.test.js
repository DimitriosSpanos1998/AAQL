/**
 * AAQL Parser Tests
 * Verify parser generates correct AST for various AAQL queries
 */

const { Lexer } = require('../lexer/aaql-lexer');
const { Parser, NodeType } = require('./aaql-parser');

describe('AAQL Parser', () => {
  test('parses simple SELECT query', () => {
    const query = 'SELECT title FROM Service';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.type).toBe(NodeType.QUERY);
    expect(ast.selectClause).toBeDefined();
    expect(ast.selectClause.columns.length).toBeGreaterThan(0);
    expect(ast.fromClause).toBeDefined();
    expect(ast.fromClause.tables.name).toBe('Service');
  });

  test('parses SELECT with WHERE clause', () => {
    const query = 'SELECT name, host FROM Broker WHERE protocol = "mqtt"';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.selectClause.columns.length).toBe(2);
    expect(ast.fromClause.tables.name).toBe('Broker');
    expect(ast.whereClause).toBeDefined();
    expect(ast.whereClause.condition).toBeDefined();
  });

  test('parses WHERE with AND/OR operators', () => {
    const query = 'SELECT * FROM SchemaProperty WHERE required = true AND type = "string" OR deprecated = false';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.whereClause).toBeDefined();
    expect(ast.whereClause.condition).toBeDefined();
    expect(ast.whereClause.condition.operator).toMatch(/OR|AND/);
  });

  test('parses ORDER BY clause', () => {
    const query = 'SELECT name, type FROM SchemaDefinition ORDER BY name ASC, type DESC';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.orderByClause).toBeDefined();
    expect(ast.orderByClause.items.length).toBe(2);
    expect(ast.orderByClause.items[0].direction).toBe('ASC');
    expect(ast.orderByClause.items[1].direction).toBe('DESC');
  });

  test('parses IN operator', () => {
    const query = 'SELECT * FROM SchemaDefinition WHERE type IN ("object", "array", "string")';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.whereClause.condition).toBeDefined();
    expect(ast.whereClause.condition.values).toBeDefined();
    expect(ast.whereClause.condition.values.length).toBe(3);
  });

  test('parses LIKE operator', () => {
    const query = 'SELECT title FROM Service WHERE title LIKE "%mqtt%"';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    // LIKE creates a LIKE_EXPR node
    expect(ast.whereClause.condition.type || ast.whereClause.condition.operator).toBeDefined();
  });

  test('parses DISTINCT', () => {
    const query = 'SELECT DISTINCT type FROM SchemaDefinition';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.selectClause.distinct || ast.selectClause.isDistinct).toBe(true);
  });

  test('parses BETWEEN operator', () => {
    const query = 'SELECT * FROM SchemaProperty WHERE minLength BETWEEN 1 AND 100';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.whereClause).toBeDefined();
    expect(ast.whereClause.condition).toBeDefined();
  });

  test('parses IS NULL operator', () => {
    const query = 'SELECT * FROM SchemaProperty WHERE description IS NULL';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.whereClause).toBeDefined();
    expect(ast.whereClause.condition).toBeDefined();
  });

  test('parses complex multi-clause query', () => {
    const query = 'SELECT * FROM SchemaProperty WHERE (required = true OR deprecated = false) AND type != "null" ORDER BY name ASC LIMIT 20';
    const lexer = new Lexer(query);
    const tokens = lexer.tokenize();
    const parser = new Parser();
    const ast = parser.parse(tokens);
    
    expect(ast.whereClause).toBeDefined();
    expect(ast.orderByClause).toBeDefined();
    expect(ast.limitClause).toBeDefined();
    expect(ast.limitClause.limit).toBe(20);
  });
});
