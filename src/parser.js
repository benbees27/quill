// Tokens → AST. Statements by recursive descent, expressions by Pratt (precedence climbing).
import { QuillError } from './errors.js';

const PREC = { or: 1, and: 2, '==': 3, '!=': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
const CALL_PREC = 8;

export function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const at = (type) => tokens[pos].type === type;
  const next = () => tokens[pos++];
  const fail = (msg, tok = peek()) => {
    throw new QuillError('syntax', msg, tok.line, tok.col);
  };
  const describe = (t) => (t.type === 'eof' ? 'end of input' : t.type === 'ident' || t.type === 'num' || t.type === 'str' ? `'${t.value}'` : `'${t.type}'`);
  const expect = (type, what = `'${type}'`) => (at(type) ? next() : fail(`expected ${what} but found ${describe(peek())}`));
  const match = (type) => (at(type) ? next() : null);
  const node = (type, tok, props) => ({ type, line: tok.line, col: tok.col, ...props });

  function program() {
    const body = [];
    while (!at('eof')) body.push(statement());
    return { type: 'Program', body, line: 1, col: 1 };
  }

  function statement() {
    const tok = peek();
    let s;
    switch (tok.type) {
      case 'let': {
        next();
        const name = expect('ident', 'a variable name').value;
        const init = match('=') ? expression() : null;
        s = node('Let', tok, { name, init });
        break;
      }
      case 'fn':
        // `fn name(...) {}` is sugar for `let name = fn(...) {}`; an anonymous fn is an expression.
        if (tokens[pos + 1].type === 'ident') {
          next();
          const name = next().value;
          return node('Let', tok, { name, init: fnRest(tok, name) });
        }
        s = node('ExprStmt', tok, { expr: expression() });
        break;
      case 'if':
        return ifStatement();
      case 'while':
        next();
        return node('While', tok, { cond: expression(), body: block() });
      case 'for': {
        next();
        const name = expect('ident', 'a loop variable').value;
        expect('in');
        return node('For', tok, { name, iter: expression(), body: block() });
      }
      case 'return':
        next();
        s = node('Return', tok, { value: at('}') || at(';') || at('eof') || peek().line !== tok.line ? null : expression() });
        break;
      case 'break':
      case 'continue':
        next();
        s = node(tok.type === 'break' ? 'Break' : 'Continue', tok, {});
        break;
      case '{':
        return block();
      default:
        s = node('ExprStmt', tok, { expr: expression() });
    }
    match(';');
    return s;
  }

  function ifStatement() {
    const tok = expect('if');
    const cond = expression();
    const then = block();
    let otherwise = null;
    if (match('else')) otherwise = at('if') ? ifStatement() : block();
    return node('If', tok, { cond, then, otherwise });
  }

  function block() {
    const tok = expect('{');
    const body = [];
    while (!at('}')) {
      if (at('eof')) fail("expected '}' to close the block", tok);
      body.push(statement());
    }
    next();
    return node('Block', tok, { body });
  }

  function fnRest(tok, name = null) {
    expect('(');
    const params = [];
    if (!at(')')) {
      do {
        const p = expect('ident', 'a parameter name').value;
        if (params.includes(p)) fail(`duplicate parameter '${p}'`);
        params.push(p);
      } while (match(','));
    }
    expect(')');
    if (params.length > 255) fail('too many parameters');
    return node('Fn', tok, { name, params, body: block() });
  }

  function expression(minPrec = 0) {
    let left = prefix();
    for (;;) {
      const tok = peek();
      if (tok.type === '=' && minPrec === 0) {
        if (left.type !== 'Var' && left.type !== 'Index') fail('invalid assignment target', tok);
        next();
        return node('Assign', tok, { target: left, value: expression() });
      }
      if (tok.type === '(' || tok.type === '[' || tok.type === '.') {
        left = postfix(left);
        continue;
      }
      const prec = PREC[tok.type];
      if (prec === undefined || prec <= minPrec) return left;
      next();
      const right = expression(prec);
      left = node(tok.type === 'and' || tok.type === 'or' ? 'Logical' : 'Binary', tok, { op: tok.type, left, right });
    }
  }

  function postfix(left) {
    const tok = next();
    if (tok.type === '(') {
      const args = [];
      if (!at(')')) {
        do args.push(expression());
        while (match(','));
      }
      expect(')');
      return node('Call', tok, { callee: left, args });
    }
    if (tok.type === '[') {
      const index = expression();
      expect(']');
      return node('Index', tok, { object: left, index });
    }
    const name = expect('ident', 'a field name after "."');
    return node('Index', tok, { object: left, index: node('Str', name, { value: name.value }) });
  }

  function prefix() {
    const tok = next();
    switch (tok.type) {
      case 'num':
        return node('Num', tok, { value: tok.value });
      case 'str':
        return node('Str', tok, { value: tok.value });
      case 'true':
      case 'false':
        return node('Bool', tok, { value: tok.type === 'true' });
      case 'nil':
        return node('Nil', tok, {});
      case 'ident':
        return node('Var', tok, { name: tok.value });
      case 'fn':
        return fnRest(tok);
      case '(': {
        const e = expression();
        expect(')');
        return e;
      }
      case '-':
      case '!':
        return node('Unary', tok, { op: tok.type, expr: expression(CALL_PREC - 1) });
      case '[': {
        const items = [];
        while (!at(']')) {
          items.push(expression());
          if (!match(',')) break;
        }
        expect(']');
        return node('List', tok, { items });
      }
      case '{': {
        const entries = [];
        while (!at('}')) {
          const k = peek();
          let key;
          if (k.type === 'ident' || k.type === 'str') key = node('Str', next(), { value: k.value });
          else if (match('[')) {
            key = expression();
            expect(']');
          } else fail('map keys must be names, strings or [expressions]');
          expect(':');
          entries.push([key, expression()]);
          if (!match(',')) break;
        }
        expect('}');
        return node('MapLit', tok, { entries });
      }
      default:
        return fail(`expected an expression but found ${describe(tok)}`, tok);
    }
  }

  return program();
}
