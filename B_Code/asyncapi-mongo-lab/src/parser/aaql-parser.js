/**
 * AAQL Parser
 * 
 * Converts token stream from the lexer into an Abstract Syntax Tree (AST).
 * Uses recursive descent parsing to handle AAQL grammar.
 * 
 * Grammar:
 * 
 * query       := selectClause fromClause [whereClause] [orderByClause] [limitClause]
 * 
 * selectClause := SELECT [DISTINCT] selectList
 * selectList  := STAR | selectItem (COMMA selectItem)*
 * selectItem  := expr [AS IDENTIFIER]
 * 
 * fromClause  := FROM tableRef (JOIN tableRef ON condition)*
 * tableRef    := TABLE [AS IDENTIFIER]
 * 
 * whereClause := WHERE condition
 * condition   := orExpr
 * orExpr      := andExpr (OR andExpr)*
 * andExpr     := notExpr (AND notExpr)*
 * notExpr     := [NOT] comparisonExpr
 * comparisonExpr := expr operator expr
 *                | expr LIKE expr
 *                | expr IN LPAREN exprList RPAREN
 *                | expr BETWEEN expr AND expr
 *                | expr IS NULL
 *                | expr CONTAINS expr
 * 
 * orderByClause := ORDER BY orderBy (COMMA orderBy)*
 * orderBy     := expr [ASC | DESC]
 * 
 * limitClause := LIMIT NUMBER
 * 
 * expr        := atom | fieldRef
 * fieldRef    := IDENTIFIER DOT IDENTIFIER
 * atom        := literal | LPAREN expr RPAREN
 * literal     := STRING | NUMBER | BOOLEAN | NULL
 */

const { TokenType } = require('../lexer/aaql-lexer');

// AST Node types
const NodeType = {
  QUERY: 'Query',
  SELECT: 'SelectClause',
  FROM: 'FromClause',
  WHERE: 'WhereClause',
  ORDER: 'OrderByClause',
  LIMIT: 'LimitClause',
  GROUP_BY: 'GroupByClause',
  HAVING: 'HavingClause',

  // Table references
  TABLE_REF: 'TableRef',

  // Expressions
  COLUMN: 'Column',
  IDENTIFIER: 'Identifier',
  LITERAL: 'Literal',
  BINARY_OP: 'BinaryOp',
  UNARY_OP: 'UnaryOp',
  IN_EXPR: 'InExpr',
  BETWEEN_EXPR: 'BetweenExpr',
  IS_NULL: 'IsNull',
  LIKE_EXPR: 'LikeExpr',
  CONTAINS_EXPR: 'ContainsExpr',
  FUNC_CALL: 'FunctionCall',
};

class ASTNode {
  constructor(type, props = {}) {
    this.type = type;
    Object.assign(this, props);
  }
}

class Parser {
  constructor(tokens = []) {
    this.tokens = tokens;
    this.position = 0;
    this.current = tokens.length > 0 ? tokens[0] : null;
  }

  /**
   * Advance to next token
   */
  advance() {
    if (this.position < this.tokens.length - 1) {
      this.position++;
      this.current = this.tokens[this.position];
    }
  }

  /**
   * Peek at token ahead without advancing
   */
  peek(offset = 1) {
    const pos = this.position + offset;
    return pos < this.tokens.length ? this.tokens[pos] : null;
  }

  /**
   * Check if current token matches type
   */
  check(type) {
    return this.current && this.current.type === type;
  }

  /**
   * Check if current token matches any of the types
   */
  checkAny(...types) {
    return this.current && types.includes(this.current.type);
  }

  /**
   * Consume a token of expected type or throw error
   */
  consume(type, message = '') {
    if (!this.check(type)) {
      throw new Error(
        `Expected ${type} but got ${this.current?.type} at line ${this.current?.line}: ${message}`
      );
    }
    const token = this.current;
    this.advance();
    return token;
  }

  /**
   * Parse entire AAQL query
   * query := selectClause fromClause [whereClause] [orderByClause] [limitClause]
   */
  parse(tokens) {
    this.tokens = tokens;
    this.position = 0;
    this.current = tokens.length > 0 ? tokens[0] : null;

    try {
      return this.parseQuery();
    } catch (error) {
      throw new Error(`Parse error: ${error.message}`);
    }
  }

  /**
   * Parse query
   */
  parseQuery() {
    const selectClause = this.parseSelectClause();
    const fromClause = this.parseFromClause();

    let whereClause = null;
    let groupByClause = null;
    let havingClause = null;
    let orderByClause = null;
    let limitClause = null;

    if (this.check(TokenType.WHERE)) {
      whereClause = this.parseWhereClause();
    }

    if (this.check(TokenType.GROUP)) {
      groupByClause = this.parseGroupByClause();
      if (this.check(TokenType.HAVING)) {
        havingClause = this.parseHavingClause();
      }
    }

    if (this.check(TokenType.ORDER)) {
      orderByClause = this.parseOrderByClause();
    }

    if (this.check(TokenType.LIMIT)) {
      limitClause = this.parseLimitClause();
    }

    return new ASTNode(NodeType.QUERY, {
      selectClause,
      fromClause,
      whereClause,
      orderByClause,
      groupByClause,
      havingClause,
      limitClause,
    });
  }

  /**
   * Parse SELECT clause
   * selectClause := SELECT [DISTINCT] selectList
   */
  parseSelectClause() {
    this.consume(TokenType.SELECT);

    let distinct = false;
    if (this.check(TokenType.DISTINCT)) {
      distinct = true;
      this.advance();
    }

    const columns = this.parseSelectList();

    return new ASTNode(NodeType.SELECT, {
      columns,
      distinct,
    });
  }

  /**
   * Parse select list
   * selectList := STAR | selectItem (COMMA selectItem)*
   */
  parseSelectList() {
    if (this.check(TokenType.STAR)) {
      this.advance();
      return [new ASTNode(NodeType.COLUMN, { name: '*' })];
    }

    const columns = [];
    columns.push(this.parseSelectItem());

    while (this.check(TokenType.COMMA)) {
      this.advance();
      columns.push(this.parseSelectItem());
    }

    return columns;
  }

  /**
   * Parse select item
   * selectItem := expr [AS IDENTIFIER]
   */
  parseSelectItem() {
    const expr = this.parseExpression();

    let alias = null;
    if (this.check(TokenType.AS)) {
      this.advance();
      alias = this.consume(TokenType.IDENTIFIER).value;
    }

    if (expr.type === NodeType.IDENTIFIER) {
      return new ASTNode(NodeType.COLUMN, {
        name: expr.value,
        alias,
      });
    }

    // For aggregation functions and other expressions, attach the alias
    if (alias && expr.type === NodeType.FUNC_CALL) {
      expr.alias = alias;
    }

    return expr;
  }

  /**
   * Parse FROM clause with JOIN support (Section 4.2)
   * fromClause := FROM tableRef (JOIN tableRef ON condition)*
   * ON condition can be: ON ParentTable or ON parentTable.property = childTable
   */
  parseFromClause() {
    this.consume(TokenType.FROM);

    const firstTable = this.parseTableRef();
    const tables = [firstTable];
    const joins = [];

    // Handle JOINs
    while (this.check(TokenType.JOIN)) {
      this.advance();
      const rightTable = this.parseTableRef();
      this.consume(TokenType.ON);

      // Parse ON clause - simplified or complex
      const onClause = this.parseOnClause();

      joins.push({
        table: rightTable,
        onClause: onClause,
      });

      tables.push(rightTable);
    }

    return new ASTNode(NodeType.FROM, {
      tables: tables.length === 1 ? tables[0] : tables,
      joins: joins.length > 0 ? joins : null,
    });
  }

  /**
   * Parse table reference
   * tableRef := TABLE | IDENTIFIER [AS IDENTIFIER]
   * (IDENTIFIER allowed for table names not in lexer's TableNames, e.g. Request/Response aliases)
   */
  parseTableRef() {
    let table;
    if (this.check(TokenType.TABLE)) {
      table = this.consume(TokenType.TABLE).value;
    } else if (this.check(TokenType.IDENTIFIER)) {
      table = this.consume(TokenType.IDENTIFIER).value;
    } else {
      throw new Error(`Expected TABLE or IDENTIFIER but got ${this.current?.type} at line ${this.current?.line}`);
    }

    let alias = null;
    if (this.check(TokenType.AS)) {
      this.advance();
      alias = this.consume(TokenType.IDENTIFIER).value;
    } else if (this.check(TokenType.IDENTIFIER)) {
      // Allow alias without AS (e.g., FROM Service s)
      alias = this.consume(TokenType.IDENTIFIER).value;
    }

    return new ASTNode(NodeType.TABLE_REF, {
      name: table,
      alias,
    });
  }

  /**
   * Parse ON clause for JOIN (Section 4.2)
   * Can be:
   * - ON ParentTable (simple join)
   * - ON parentTable.property = childTable (special case for SchemaProperty)
   * - ON parentTable.item = childTable (special case for SchemaItem)
   */
  parseOnClause() {
    // Peek ahead to check if this is field-to-field comparison
    const nextToken = this.peek(0);
    const tokenAfter = this.peek(1);

    if (nextToken && nextToken.type === TokenType.IDENTIFIER && tokenAfter?.type === TokenType.DOT) {
      // Complex ON clause: table.field = table
      const leftField = this.parseFieldRef();

      if (this.check(TokenType.EQ)) {
        this.advance();
      }

      const rightTable = this.consume(TokenType.TABLE).value;

      return {
        type: 'field-comparison',
        fieldRef: leftField,
        parentTable: null,
        childTable: rightTable,
      };
    } else {
      // Simple ON clause: ON ParentTable
      let parentTable;
      if (this.check(TokenType.TABLE)) {
        parentTable = this.consume(TokenType.TABLE).value;
      } else if (this.check(TokenType.IDENTIFIER)) {
        // Allow table alias in ON clause
        parentTable = this.consume(TokenType.IDENTIFIER).value;
      } else {
        throw new Error(`Expected TABLE or IDENTIFIER but got ${this.current?.type} at line ${this.current?.line}`);
      }

      return {
        type: 'simple',
        parentTable: parentTable,
        childTable: null,
      };
    }
  }

  /**
   * Parse field reference (e.g., parentTable.property)
   */
  parseFieldRef() {
    const tableOrAlias = this.consume(TokenType.IDENTIFIER).value;
    this.consume(TokenType.DOT);
    const field = this.consume(TokenType.IDENTIFIER).value;

    return {
      table: tableOrAlias,
      field: field,
    };
  }

  /**
   * Parse WHERE clause
   * whereClause := WHERE condition
   */
  parseWhereClause() {
    this.consume(TokenType.WHERE);
    const condition = this.parseCondition();

    return new ASTNode(NodeType.WHERE, {
      condition,
    });
  }

  /**
   * Parse condition (with operator precedence)
   * condition := orExpr
   */
  parseCondition() {
    return this.parseOrExpr();
  }

  /**
   * Parse OR expression
   * orExpr := andExpr (OR andExpr)*
   */
  parseOrExpr() {
    let left = this.parseAndExpr();

    while (this.check(TokenType.OR) || this.check(TokenType.XOR)) {
      const operator = this.current.type === TokenType.XOR ? 'XOR' : 'OR';
      this.advance();
      const right = this.parseAndExpr();
      left = new ASTNode(NodeType.BINARY_OP, {
        operator,
        left,
        right,
      });
    }

    return left;
  }

  /**
   * Parse AND expression
   * andExpr := notExpr (AND notExpr)*
   */
  parseAndExpr() {
    let left = this.parseNotExpr();

    while (this.check(TokenType.AND)) {
      this.advance();
      const right = this.parseNotExpr();
      left = new ASTNode(NodeType.BINARY_OP, {
        operator: 'AND',
        left,
        right,
      });
    }

    return left;
  }

  /**
   * Parse NOT expression
   * notExpr := [NOT] comparisonExpr
   */
  parseNotExpr() {
    if (this.check(TokenType.NOT)) {
      this.advance();
      const expr = this.parseComparisonExpr();
      return new ASTNode(NodeType.UNARY_OP, {
        operator: 'NOT',
        operand: expr,
      });
    }

    return this.parseComparisonExpr();
  }

  /**
   * Parse comparison expression
   */
  parseComparisonExpr() {
    let left = this.parseExpression();

    if (this.check(TokenType.NOT) && this.peek(1)?.type === TokenType.BETWEEN) {
      this.advance();
      this.advance();
      const start = this.parseExpression();
      this.consume(TokenType.AND);
      const end = this.parseExpression();
      return new ASTNode(NodeType.BETWEEN_EXPR, {
        expr: left,
        start,
        end,
        negate: true,
      });
    }

    // IS NULL / IS NOT NULL
    if (this.check(TokenType.IS)) {
      this.advance();
      let isNull = true;
      if (this.check(TokenType.NOT)) {
        this.advance();
        isNull = false;
      }
      this.consume(TokenType.NULL);
      return new ASTNode(NodeType.IS_NULL, {
        expr: left,
        isNull,
      });
    }

    // IN (...)
    if (this.check(TokenType.IN)) {
      this.advance();
      const values = [];

      if (this.check(TokenType.LPAREN)) {
        this.advance();
        values.push(this.parseExpression());
        while (this.check(TokenType.COMMA)) {
          this.advance();
          values.push(this.parseExpression());
        }
        this.consume(TokenType.RPAREN);
      } else {
        values.push(this.parseExpression());
      }

      return new ASTNode(NodeType.IN_EXPR, {
        expr: left,
        values,
      });
    }

    // BETWEEN ... AND ...
    if (this.check(TokenType.BETWEEN)) {
      this.advance();
      const start = this.parseExpression();
      this.consume(TokenType.AND);
      const end = this.parseExpression();
      return new ASTNode(NodeType.BETWEEN_EXPR, {
        expr: left,
        start,
        end,
        negate: false,
      });
    }

    // LIKE %...%
    if (this.check(TokenType.LIKE)) {
      this.advance();
      const pattern = this.parseExpression();
      return new ASTNode(NodeType.LIKE_EXPR, {
        expr: left,
        pattern,
      });
    }

    // CONTAINS
    if (this.check(TokenType.CONTAINS)) {
      this.advance();
      const value = this.parseExpression();
      return new ASTNode(NodeType.CONTAINS_EXPR, {
        expr: left,
        value,
      });
    }

    // Comparison operators: =, <>, <, >, <=, >=
    if (this.checkAny(TokenType.EQ, TokenType.NE, TokenType.LT, TokenType.GT, TokenType.LTE, TokenType.GTE)) {
      const op = this.current.value;
      this.advance();
      const right = this.parseExpression();
      return new ASTNode(NodeType.BINARY_OP, {
        operator: op,
        left,
        right,
      });
    }

    return left;
  }

  /**
   * Parse expression (atom or field reference)
   */
  parseExpression() {
    if (this.check(TokenType.LPAREN)) {
      this.advance();
      const expr = this.parseCondition();
      this.consume(TokenType.RPAREN);
      return expr;
    }

    return this.parseAtom();
  }

  /**
   * Parse atom (literal, identifier, or field reference)
   */
  parseAtom() {
    if (this.check(TokenType.STRING)) {
      const value = this.current.value;
      this.advance();
      return new ASTNode(NodeType.LITERAL, { value, literalType: 'string' });
    }

    if (this.check(TokenType.NUMBER)) {
      const value = this.current.value;
      this.advance();
      return new ASTNode(NodeType.LITERAL, { value, literalType: 'number' });
    }

    if (this.check(TokenType.BOOLEAN)) {
      const value = this.current.value;
      this.advance();
      return new ASTNode(NodeType.LITERAL, { value, literalType: 'boolean' });
    }

    if (this.check(TokenType.NULL)) {
      this.advance();
      return new ASTNode(NodeType.LITERAL, { value: null, literalType: 'null' });
    }

    if (this.check(TokenType.IDENTIFIER)) {
      const name = this.current.value;
      this.advance();

      // Check for field reference (e.g., table.column)
      if (this.check(TokenType.DOT)) {
        this.advance();
        const field = this.consume(TokenType.IDENTIFIER).value;
        return new ASTNode(NodeType.IDENTIFIER, {
          value: `${name}.${field}`,
          table: name,
          column: field,
        });
      }

      return new ASTNode(NodeType.IDENTIFIER, { value: name });
    }

    // Aggregation functions
    if (this.checkAny(TokenType.COUNT, TokenType.SUM, TokenType.AVG, TokenType.MIN, TokenType.MAX)) {
      const funcName = this.current.type;
      this.advance();
      this.consume(TokenType.LPAREN);

      let arg = null;
      if (this.check(TokenType.STAR)) {
        this.advance();
        arg = new ASTNode(NodeType.COLUMN, { name: '*' });
      } else {
        arg = this.parseExpression();
      }

      this.consume(TokenType.RPAREN);
      return new ASTNode(NodeType.FUNC_CALL, {
        name: funcName,
        args: [arg],
      });
    }

    throw new Error(
      `Unexpected token: ${this.current?.type} with value "${this.current?.value}" at line ${this.current?.line}`
    );
  }

  /**
   * Parse ORDER BY clause
   * orderByClause := ORDER BY orderBy (COMMA orderBy)*
   */
  parseOrderByClause() {
    this.consume(TokenType.ORDER);
    this.consume(TokenType.BY);

    const items = [];
    items.push(this.parseOrderByItem());

    while (this.check(TokenType.COMMA)) {
      this.advance();
      items.push(this.parseOrderByItem());
    }

    return new ASTNode(NodeType.ORDER, {
      items,
    });
  }

  /**
   * Parse ORDER BY item
   * orderByItem := expr [ASC | DESC]
   */
  parseOrderByItem() {
    const expr = this.parseExpression();

    let direction = 'ASC'; // default
    if (this.check(TokenType.ASC)) {
      direction = 'ASC';
      this.advance();
    } else if (this.check(TokenType.DESC)) {
      direction = 'DESC';
      this.advance();
    }

    return {
      expr,
      direction,
    };
  }

  /**
   * Parse LIMIT clause
   * limitClause := LIMIT NUMBER
   */
  parseLimitClause() {
    this.consume(TokenType.LIMIT);
    const limit = this.consume(TokenType.NUMBER).value;

    return new ASTNode(NodeType.LIMIT, {
      limit: Math.floor(limit),
    });
  }

  /**
   * Parse GROUP BY clause
   * groupByClause := GROUP BY expr (COMMA expr)*
   */
  parseGroupByClause() {
    this.consume(TokenType.GROUP);
    this.consume(TokenType.BY);

    const columns = [];
    columns.push(this.parseExpression());

    while (this.check(TokenType.COMMA)) {
      this.advance();
      columns.push(this.parseExpression());
    }

    return new ASTNode(NodeType.GROUP_BY, {
      columns,
    });
  }

  /**
   * Parse HAVING clause
   * havingClause := HAVING condition
   */
  parseHavingClause() {
    this.consume(TokenType.HAVING);
    const condition = this.parseCondition();

    return new ASTNode(NodeType.HAVING, {
      condition,
    });
  }
}

module.exports = {
  Parser,
  ASTNode,
  NodeType,
};
