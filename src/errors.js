// One error type for every stage, carrying a source position so tools can point at the problem.
export class QuillError extends Error {
  /** @param {'syntax'|'compile'|'runtime'} kind */
  constructor(kind, message, line = 0, col = 0, trace = []) {
    super(message);
    this.kind = kind;
    this.line = line;
    this.col = col;
    this.trace = trace;
  }

  toString() {
    const where = this.line ? ` at line ${this.line}${this.col ? `:${this.col}` : ''}` : '';
    const trace = this.trace.length ? `\n${this.trace.map((t) => `  in ${t}`).join('\n')}` : '';
    return `${this.kind} error${where}: ${this.message}${trace}`;
  }
}
