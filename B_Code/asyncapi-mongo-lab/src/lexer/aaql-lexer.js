/**
 * AAQL Lexer
 * 
 * Tokenizes AAQL (AsyncAPI Query Language) query strings
 * into a stream of tokens for the parser.
 * 
 * Token types:
 * - KEYWORD: SELECT, FROM, WHERE, etc.
 * - IDENTIFIER: column names, aliases, etc.
 * - TABLE: table names (Service, Broker, Channel, etc.)
 * - OPERATOR: =, >, <, >=, <=, <>, LIKE, IN, etc.
 * - LITERAL: strings, numbers, booleans, null
 * - PUNCTUATION: (, ), , . 
 * - EOF: end of input
 */

const TokenType = {
  // Keywords
  SELECT: 'SELECT',
  FROM: 'FROM',
  WHERE: 'WHERE',
  ORDER: 'ORDER',
  BY: 'BY',
  ASC: 'ASC',
  DESC: 'DESC',
  LIMIT: 'LIMIT',
  JOIN: 'JOIN',
  ON: 'ON',
  AS: 'AS',
  DISTINCT: 'DISTINCT',
  GROUP: 'GROUP',
  HAVING: 'HAVING',

  // Aggregation functions
  COUNT: 'COUNT',
  SUM: 'SUM',
  AVG: 'AVG',
  MIN: 'MIN',
  MAX: 'MAX',

  // Logical operators
  AND: 'AND',
  OR: 'OR',
  XOR: 'XOR',
  NOT: 'NOT',

  // Comparison operators
  EQ: 'EQ',           // =
  NE: 'NE',           // <> or !=
  GT: 'GT',           // >
  GTE: 'GTE',         // >=
  LT: 'LT',           // <
  LTE: 'LTE',         // <=
  LIKE: 'LIKE',
  IN: 'IN',
  BETWEEN: 'BETWEEN',
  IS: 'IS',
  CONTAINS: 'CONTAINS',
  EXISTS: 'EXISTS',

  // AAQL Table Names
  TABLE: 'TABLE',

  // Literals
  IDENTIFIER: 'IDENTIFIER',
  STRING: 'STRING',
  NUMBER: 'NUMBER',
  BOOLEAN: 'BOOLEAN',
  NULL: 'NULL',

  // Punctuation
  LPAREN: 'LPAREN',        // (
  RPAREN: 'RPAREN',        // )
  COMMA: 'COMMA',          // ,
  DOT: 'DOT',              // .
  STAR: 'STAR',            // *

  // Special
  EOF: 'EOF',
  ERROR: 'ERROR',
};

const Keywords = {
  SELECT: TokenType.SELECT,
  DISTINCT: TokenType.DISTINCT,
  FROM: TokenType.FROM,
  WHERE: TokenType.WHERE,
  AND: TokenType.AND,
  OR: TokenType.OR,
  XOR: TokenType.XOR,
  NOT: TokenType.NOT,
  ORDER: TokenType.ORDER,
  BY: TokenType.BY,
  ASC: TokenType.ASC,
  DESC: TokenType.DESC,
  LIMIT: TokenType.LIMIT,
  JOIN: TokenType.JOIN,
  ON: TokenType.ON,
  AS: TokenType.AS,
  LIKE: TokenType.LIKE,
  IN: TokenType.IN,
  BETWEEN: TokenType.BETWEEN,
  IS: TokenType.IS,
  CONTAINS: TokenType.CONTAINS,
  EXISTS: TokenType.EXISTS,
  GROUP: TokenType.GROUP,
  HAVING: TokenType.HAVING,
  COUNT: TokenType.COUNT,
  SUM: TokenType.SUM,
  AVG: TokenType.AVG,
  MIN: TokenType.MIN,
  MAX: TokenType.MAX,
  NULL: TokenType.NULL,
  TRUE: TokenType.BOOLEAN,
  FALSE: TokenType.BOOLEAN,
};

const TableNames = {
  SERVICE: 'Service',
  BROKER: 'Broker',
  CHANNEL: 'Channel',
  MESSAGE: 'Message',
  MESSAGECONTENT: 'MessageContent',
  // OAQL2-style aliases (Request→Message, Response→MessageContent per aaql-tables.md)
  REQUEST: 'Message',
  RESPONSE: 'MessageContent',
  SCHEMADEFINITION: 'SchemaDefinition',
  SCHEMA: 'SchemaDefinition',
  PROPERTY: 'SchemaProperty',
  SCHEMAPROPERTY: 'SchemaProperty',
  SCHEMAITEM: 'SchemaItem',
  ITEM: 'SchemaItem',
  PARAMETER: 'Parameter',
  TAG: 'Tag',
  SECURITY: 'Security',
  SECURITYSCOPE: 'SecurityScope',
  SCOPE: 'SecurityScope',
};

class Token {
  constructor(type, value, line, column) {
    this.type = type;
    this.value = value;
    this.line = line;
    this.column = column;
  }

  toString() {
    return `${this.type}(${this.value}) @${this.line}:${this.column}`;
  }
}

class Lexer {
  constructor(input) {
    this.input = input || '';
    this.position = 0;
    this.line = 1;
    this.column = 1;
    this.tokens = [];
  }

  /**
   * Get current character without advancing
   */
  peek(offset = 0) {
    const pos = this.position + offset;
    return pos < this.input.length ? this.input[pos] : null;
  }

  /**
   * Advance position and return current character
   */
  advance() {
    if (this.position >= this.input.length) return null;

    const char = this.input[this.position];
    this.position++;

    if (char === '\n') {
      this.line++;
      this.column = 1;
    } else {
      this.column++;
    }

    return char;
  }

  /**
   * Skip whitespace
   */
  skipWhitespace() {
    while (this.peek() && /\s/.test(this.peek())) {
      this.advance();
    }
  }

  /**
   * Skip comments (-- or // to end of line)
   */
  skipComment() {
    if (this.peek() === '-' && this.peek(1) === '-') {
      while (this.peek() && this.peek() !== '\n') {
        this.advance();
      }
      return true;
    }

    if (this.peek() === '/' && this.peek(1) === '/') {
      while (this.peek() && this.peek() !== '\n') {
        this.advance();
      }
      return true;
    }

    if (this.peek() === '/' && this.peek(1) === '*') {
      this.advance(); // /
      this.advance(); // *
      while (this.peek()) {
        if (this.peek() === '*' && this.peek(1) === '/') {
          this.advance(); // *
          this.advance(); // /
          return true;
        }
        this.advance();
      }
      return true;
    }

    return false;
  }

  /**
   * Read an identifier or keyword
   */
  readIdentifier() {
    let value = '';
    const line = this.line;
    const column = this.column;

    while (this.peek() && /[A-Za-z0-9_-]/.test(this.peek())) {
      value += this.advance();
    }

    return { value, line, column };
  }

  /**
   * Read a string literal (single or double quoted)
   */
  readString(quoteChar) {
    let value = '';
    const line = this.line;
    const column = this.column;

    this.advance(); // consume opening quote

    while (this.peek() && this.peek() !== quoteChar) {
      if (this.peek() === '\\') {
        this.advance();
        const escaped = this.advance();
        switch (escaped) {
          case 'n': value += '\n'; break;
          case 't': value += '\t'; break;
          case 'r': value += '\r'; break;
          case '\\': value += '\\'; break;
          case quoteChar: value += quoteChar; break;
          default: value += escaped;
        }
      } else {
        value += this.advance();
      }
    }

    if (this.peek() === quoteChar) {
      this.advance(); // consume closing quote
    } else {
      throw new Error(`Unterminated string at line ${line}, column ${column}`);
    }

    return { value, line, column };
  }

  /**
   * Read a number (integer or float)
   */
  readNumber() {
    let value = '';
    const line = this.line;
    const column = this.column;

    // Optional sign
    if (this.peek() === '+' || this.peek() === '-') {
      value += this.advance();
    }

    // Digits before decimal
    while (this.peek() && /[0-9]/.test(this.peek())) {
      value += this.advance();
    }

    // Decimal part
    if (this.peek() === '.' && /[0-9]/.test(this.peek(1))) {
      value += this.advance(); // .
      while (this.peek() && /[0-9]/.test(this.peek())) {
        value += this.advance();
      }
    }

    // Scientific notation
    if (this.peek() && /[eE]/.test(this.peek())) {
      value += this.advance(); // e or E
      if (this.peek() && /[+-]/.test(this.peek())) {
        value += this.advance();
      }
      while (this.peek() && /[0-9]/.test(this.peek())) {
        value += this.advance();
      }
    }

    return { value: parseFloat(value), line, column };
  }

  /**
   * Get next token
   */
  nextToken() {
    this.skipWhitespace();

    // Skip comments
    while (this.skipComment()) {
      this.skipWhitespace();
    }

    if (this.position >= this.input.length) {
      return new Token(TokenType.EOF, null, this.line, this.column);
    }

    const char = this.peek();
    const line = this.line;
    const column = this.column;

    // Identifiers and keywords
    if (/[A-Za-z_]/.test(char)) {
      const { value } = this.readIdentifier();
      const upperValue = value.toUpperCase();

      // Check if it's a keyword
      if (Keywords[upperValue]) {
        if (upperValue === 'TRUE') {
          return new Token(TokenType.BOOLEAN, true, line, column);
        } else if (upperValue === 'FALSE') {
          return new Token(TokenType.BOOLEAN, false, line, column);
        }
        return new Token(Keywords[upperValue], value, line, column);
      }

      // Check if it's a table name
      if (TableNames[upperValue]) {
        return new Token(TokenType.TABLE, TableNames[upperValue], line, column);
      }

      // Regular identifier
      return new Token(TokenType.IDENTIFIER, value, line, column);
    }

    // Numbers
    if (/[0-9]/.test(char) || (char === '-' && /[0-9]/.test(this.peek(1)))) {
      const { value } = this.readNumber();
      return new Token(TokenType.NUMBER, value, line, column);
    }

    // Strings
    if (char === '"' || char === "'") {
      const { value } = this.readString(char);
      return new Token(TokenType.STRING, value, line, column);
    }

    // Multi-character operators
    const twoChar = char + this.peek(1);
    if (twoChar === '<>') {
      this.advance();
      this.advance();
      return new Token(TokenType.NE, '<>', line, column);
    }
    if (twoChar === '!=') {
      this.advance();
      this.advance();
      return new Token(TokenType.NE, '!=', line, column);
    }
    if (twoChar === '>=') {
      this.advance();
      this.advance();
      return new Token(TokenType.GTE, '>=', line, column);
    }
    if (twoChar === '<=') {
      this.advance();
      this.advance();
      return new Token(TokenType.LTE, '<=', line, column);
    }

    // Single-character tokens
    this.advance();

    switch (char) {
      case '(': return new Token(TokenType.LPAREN, '(', line, column);
      case ')': return new Token(TokenType.RPAREN, ')', line, column);
      case ',': return new Token(TokenType.COMMA, ',', line, column);
      case '.': return new Token(TokenType.DOT, '.', line, column);
      case '*': return new Token(TokenType.STAR, '*', line, column);
      case '=': return new Token(TokenType.EQ, '=', line, column);
      case '>': return new Token(TokenType.GT, '>', line, column);
      case '<': return new Token(TokenType.LT, '<', line, column);
      default:
        return new Token(TokenType.ERROR, char, line, column);
    }
  }

  /**
   * Tokenize entire input
   */
  tokenize() {
    this.tokens = [];
    let token;

    do {
      token = this.nextToken();
      this.tokens.push(token);
    } while (token.type !== TokenType.EOF);

    return this.tokens;
  }
}

module.exports = {
  Lexer,
  Token,
  TokenType,
  Keywords,
  TableNames,
};
