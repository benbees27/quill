// Instruction set. Each entry: [name, operand count]. Operands are plain numbers in the code array.
const DEFS = [
  ['CONST', 1], ['NIL', 0], ['TRUE', 0], ['FALSE', 0], ['POP', 0],
  ['GET_LOCAL', 1], ['SET_LOCAL', 1], ['GET_GLOBAL', 1], ['SET_GLOBAL', 1], ['DEFINE_GLOBAL', 1],
  ['GET_UPVALUE', 1], ['SET_UPVALUE', 1], ['CLOSE_UPVALUE', 0],
  ['GET_INDEX', 0], ['SET_INDEX', 0],
  ['EQ', 0], ['NE', 0], ['LT', 0], ['LE', 0], ['GT', 0], ['GE', 0],
  ['ADD', 0], ['SUB', 0], ['MUL', 0], ['DIV', 0], ['MOD', 0], ['NEG', 0], ['NOT', 0],
  ['JUMP', 1], ['JUMP_IF_FALSE', 1], ['LOOP', 1],
  ['CALL', 1], ['CLOSURE', 1], ['RETURN', 0],
  ['LIST', 1], ['MAP', 1],
  ['ITER_PREP', 0], ['ITER_NEXT', 2],
];

export const Op = Object.fromEntries(DEFS.map(([name], i) => [name, i]));
export const OP_NAMES = DEFS.map(([name]) => name);
export const OP_ARGS = DEFS.map(([, n]) => n);
