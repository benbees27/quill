// AST → bytecode. Single pass, resolving every variable at compile time to one of:
//   local    a stack slot in the current call frame
//   upvalue  a variable captured from an enclosing function (closures)
//   global   a top-level `let`, looked up by name at runtime (allows mutual recursion)
import { Op } from './opcodes.js';
import { QuillError } from './errors.js';

const BINARY = {
  '+': Op.ADD, '-': Op.SUB, '*': Op.MUL, '/': Op.DIV, '%': Op.MOD,
  '==': Op.EQ, '!=': Op.NE, '<': Op.LT, '<=': Op.LE, '>': Op.GT, '>=': Op.GE,
};

function newFunction(name) {
  return { kind: 'function', name, arity: 0, upvalueCount: 0, chunk: { code: [], lines: [], consts: [] } };
}

function newState(parent, kind, name) {
  // Slot 0 of every frame holds the function being called.
  return { parent, kind, fn: newFunction(name), locals: [{ name: '', depth: 0, captured: false }], upvalues: [], depth: 0, loops: [] };
}

/**
 * @param ast Program node from the parser
 * @param {{repl?: boolean}} opts repl: the value of a trailing expression statement is returned
 */
export function compile(ast, { repl = false } = {}) {
  let cur = newState(null, 'script', 'script');
  let line = 1;

  const code = () => cur.fn.chunk.code;
  const fail = (msg, n) => {
    throw new QuillError('compile', msg, n.line, n.col);
  };
  function emit(...words) {
    for (const w of words) {
      cur.fn.chunk.code.push(w);
      cur.fn.chunk.lines.push(line);
    }
  }
  function constant(v) {
    const consts = cur.fn.chunk.consts;
    if (typeof v !== 'object') {
      const i = consts.indexOf(v);
      if (i >= 0) return i;
    }
    consts.push(v);
    return consts.length - 1;
  }
  function emitJump(op) {
    emit(op, -1);
    return code().length - 1;
  }
  const patch = (pos) => (code()[pos] = code().length - pos - 1);
  function emitLoop(start) {
    emit(Op.LOOP, -1);
    code()[code().length - 1] = code().length - start;
  }

  // ---- scopes & variables ----
  const beginScope = () => cur.depth++;
  function endScope() {
    cur.depth--;
    const locals = cur.locals;
    while (locals.length && locals[locals.length - 1].depth > cur.depth) {
      emit(locals.pop().captured ? Op.CLOSE_UPVALUE : Op.POP);
    }
  }
  /** Pop locals deeper than `depth` without forgetting them (break/continue jump out mid-scope). */
  function discardTo(depth) {
    for (let i = cur.locals.length - 1; i >= 0 && cur.locals[i].depth > depth; i--) {
      emit(cur.locals[i].captured ? Op.CLOSE_UPVALUE : Op.POP);
    }
  }
  function addLocal(name, n) {
    for (let i = cur.locals.length - 1; i >= 0; i--) {
      const l = cur.locals[i];
      if (l.depth !== -1 && l.depth < cur.depth) break;
      if (l.name === name) fail(`'${name}' is already declared in this scope`, n);
    }
    cur.locals.push({ name, depth: -1, captured: false });
  }
  const markInitialized = () => (cur.locals[cur.locals.length - 1].depth = cur.depth);

  function resolveLocal(state, name, n) {
    for (let i = state.locals.length - 1; i >= 0; i--) {
      if (state.locals[i].name !== name) continue;
      if (state.locals[i].depth === -1) fail(`can't use '${name}' in its own initializer`, n);
      return i;
    }
    return -1;
  }
  function addUpvalue(state, index, isLocal) {
    const existing = state.upvalues.findIndex((u) => u.index === index && u.isLocal === isLocal);
    if (existing >= 0) return existing;
    state.upvalues.push({ index, isLocal });
    return state.upvalues.length - 1;
  }
  function resolveUpvalue(state, name, n) {
    if (!state.parent) return -1;
    const local = resolveLocal(state.parent, name, n);
    if (local >= 0) {
      state.parent.locals[local].captured = true;
      return addUpvalue(state, local, true);
    }
    const up = resolveUpvalue(state.parent, name, n);
    return up >= 0 ? addUpvalue(state, up, false) : -1;
  }
  function variable(name, n, set) {
    let i = resolveLocal(cur, name, n);
    if (i >= 0) return emit(set ? Op.SET_LOCAL : Op.GET_LOCAL, i);
    i = resolveUpvalue(cur, name, n);
    if (i >= 0) return emit(set ? Op.SET_UPVALUE : Op.GET_UPVALUE, i);
    emit(set ? Op.SET_GLOBAL : Op.GET_GLOBAL, constant(name));
  }

  // ---- statements ----
  function statement(n) {
    line = n.line;
    switch (n.type) {
      case 'ExprStmt':
        expression(n.expr);
        emit(Op.POP);
        break;
      case 'Let': {
        if (n.init?.type === 'Fn' && !n.init.name) n.init.name = n.name; // name anonymous fns for stack traces
        if (cur.kind === 'script' && cur.depth === 0) {
          n.init ? expression(n.init) : emit(Op.NIL);
          line = n.line;
          emit(Op.DEFINE_GLOBAL, constant(n.name));
          break;
        }
        addLocal(n.name, n);
        if (n.init?.type === 'Fn') markInitialized(); // a local fn may call itself
        n.init ? expression(n.init) : emit(Op.NIL);
        markInitialized();
        break;
      }
      case 'Block':
        beginScope();
        n.body.forEach(statement);
        endScope();
        break;
      case 'If': {
        expression(n.cond);
        const toElse = emitJump(Op.JUMP_IF_FALSE);
        emit(Op.POP);
        statement(n.then);
        const toEnd = emitJump(Op.JUMP);
        patch(toElse);
        emit(Op.POP);
        if (n.otherwise) statement(n.otherwise);
        patch(toEnd);
        break;
      }
      case 'While': {
        const start = code().length;
        expression(n.cond);
        const exit = emitJump(Op.JUMP_IF_FALSE);
        emit(Op.POP);
        const loop = { continueTo: start, breaks: [], depth: cur.depth };
        cur.loops.push(loop);
        statement(n.body);
        emitLoop(start);
        cur.loops.pop();
        patch(exit);
        emit(Op.POP);
        loop.breaks.forEach(patch);
        break;
      }
      case 'For': {
        // Hidden locals hold the sequence snapshot and the index; the loop variable is a fresh
        // local each iteration, so closures created in the body capture that iteration's value.
        beginScope();
        expression(n.iter);
        line = n.line;
        emit(Op.ITER_PREP);
        addLocal('(seq)', n);
        markInitialized();
        emit(Op.CONST, constant(0));
        addLocal('(i)', n);
        markInitialized();
        const seqSlot = cur.locals.length - 2;
        const start = code().length;
        emit(Op.ITER_NEXT, seqSlot, -1);
        const exit = code().length - 1;
        const loop = { continueTo: start, breaks: [], depth: cur.depth };
        cur.loops.push(loop);
        beginScope();
        addLocal(n.name, n);
        markInitialized();
        statement(n.body);
        endScope();
        emitLoop(start);
        cur.loops.pop();
        patch(exit);
        loop.breaks.forEach(patch);
        endScope();
        break;
      }
      case 'Break':
      case 'Continue': {
        const loop = cur.loops[cur.loops.length - 1];
        if (!loop) fail(`'${n.type.toLowerCase()}' outside of a loop`, n);
        discardTo(loop.depth);
        if (n.type === 'Break') loop.breaks.push(emitJump(Op.JUMP));
        else emitLoop(loop.continueTo);
        break;
      }
      case 'Return':
        if (cur.kind === 'script') fail("can't return from top-level code", n);
        n.value ? expression(n.value) : emit(Op.NIL);
        line = n.line;
        emit(Op.RETURN);
        break;
      default:
        fail(`unknown statement ${n.type}`, n);
    }
  }

  // ---- expressions ----
  function expression(n) {
    line = n.line;
    switch (n.type) {
      case 'Num':
      case 'Str':
        emit(Op.CONST, constant(n.value));
        break;
      case 'Bool':
        emit(n.value ? Op.TRUE : Op.FALSE);
        break;
      case 'Nil':
        emit(Op.NIL);
        break;
      case 'Var':
        variable(n.name, n, false);
        break;
      case 'List':
        n.items.forEach(expression);
        line = n.line;
        emit(Op.LIST, n.items.length);
        break;
      case 'MapLit':
        for (const [k, v] of n.entries) {
          expression(k);
          expression(v);
        }
        line = n.line;
        emit(Op.MAP, n.entries.length);
        break;
      case 'Unary':
        expression(n.expr);
        line = n.line;
        emit(n.op === '-' ? Op.NEG : Op.NOT);
        break;
      case 'Binary':
        expression(n.left);
        expression(n.right);
        line = n.line;
        emit(BINARY[n.op]);
        break;
      case 'Logical': {
        expression(n.left);
        line = n.line;
        if (n.op === 'and') {
          const end = emitJump(Op.JUMP_IF_FALSE);
          emit(Op.POP);
          expression(n.right);
          patch(end);
        } else {
          const toRight = emitJump(Op.JUMP_IF_FALSE);
          const end = emitJump(Op.JUMP);
          patch(toRight);
          emit(Op.POP);
          expression(n.right);
          patch(end);
        }
        break;
      }
      case 'Call':
        expression(n.callee);
        n.args.forEach(expression);
        line = n.line;
        emit(Op.CALL, n.args.length);
        break;
      case 'Index':
        expression(n.object);
        expression(n.index);
        line = n.line;
        emit(Op.GET_INDEX);
        break;
      case 'Assign':
        if (n.target.type === 'Var') {
          expression(n.value);
          line = n.line;
          variable(n.target.name, n.target, true);
        } else {
          expression(n.target.object);
          expression(n.target.index);
          expression(n.value);
          line = n.line;
          emit(Op.SET_INDEX);
        }
        break;
      case 'Fn':
        fn(n);
        break;
      default:
        fail(`unknown expression ${n.type}`, n);
    }
  }

  function fn(n) {
    const parent = cur;
    cur = newState(parent, 'function', n.name ?? 'anonymous');
    cur.fn.arity = n.params.length;
    beginScope();
    for (const p of n.params) {
      addLocal(p, n);
      markInitialized();
    }
    n.body.body.forEach(statement);
    emit(Op.NIL, Op.RETURN);
    const compiled = cur.fn;
    const upvalues = cur.upvalues;
    compiled.upvalueCount = upvalues.length;
    cur = parent;
    line = n.line;
    emit(Op.CLOSURE, constant(compiled));
    for (const u of upvalues) emit(u.isLocal ? 1 : 0, u.index);
  }

  ast.body.forEach((s, i) => {
    if (repl && i === ast.body.length - 1 && s.type === 'ExprStmt') {
      expression(s.expr);
      emit(Op.RETURN);
    } else {
      statement(s);
    }
  });
  emit(Op.NIL, Op.RETURN);
  return cur.fn;
}
