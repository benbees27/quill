// Browser playground: the same compiler and VM modules the CLI uses, no build step.
import { tokenize, parse, compile, disassemble, VM, QuillError } from './src/index.js';

const $ = (s) => document.querySelector(s);
const source = $('#source');
const gutter = $('#gutter');
const view = $('#view');
const status = $('#status');
const MAX_STEPS = 50_000_000; // stops `while true {}` from freezing the tab

let currentView = 'output';
let last = { output: '', tokens: '', ast: '', bytecode: '', errorLine: 0 };

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function updateGutter() {
  const n = source.value.split('\n').length;
  gutter.innerHTML = Array.from({ length: n }, (_, i) => (i + 1 === last.errorLine ? `<span class="bad">${i + 1}</span>` : i + 1)).join('\n');
  gutter.scrollTop = source.scrollTop;
}

function render() {
  const text = last[currentView] || (currentView === 'output' ? '(no output)' : '(fix the errors to see this view)');
  if (currentView === 'bytecode') {
    view.innerHTML = esc(text)
      .replace(/^(== .* ==)$/gm, '<span class="op">$1</span>')
      .replace(/^(\d{4} +(?:\d+|\|))( +)([A-Z_]+)/gm, '<span class="dim">$1</span>$2<span class="op">$3</span>');
  } else if (currentView === 'output') {
    view.innerHTML = esc(text).replace(/^((?:syntax|compile|runtime) error[\s\S]*)$/m, '<span class="err">$1</span>');
  } else {
    view.textContent = text;
  }
}

function runProgram() {
  const src = source.value;
  const lines = [];
  last = { output: '', tokens: '', ast: '', bytecode: '', errorLine: 0 };
  const t0 = performance.now();
  let stage = 'tokens';
  let vm;
  try {
    const tokens = tokenize(src);
    last.tokens = tokens
      .map((t) => `${`${t.line}:${t.col}`.padEnd(7)} ${t.type.padEnd(9)}${t.value != null && t.value !== t.type ? JSON.stringify(t.value) : ''}`)
      .join('\n');
    stage = 'ast';
    const ast = parse(tokens);
    last.ast = JSON.stringify(ast, (k, v) => (k === 'line' || k === 'col' ? undefined : v), 2);
    stage = 'bytecode';
    const fn = compile(ast);
    last.bytecode = disassemble(fn);
    stage = 'run';
    vm = new VM({ print: (s) => lines.push(s), maxSteps: MAX_STEPS });
    vm.run(fn);
    const ms = performance.now() - t0;
    status.className = 'ok';
    status.textContent = `✓ ran in ${ms.toFixed(1)} ms · ${vm.steps.toLocaleString()} instructions executed`;
  } catch (e) {
    if (!(e instanceof QuillError)) throw e;
    lines.push(String(e));
    last.errorLine = e.line;
    status.className = 'err';
    status.textContent = `✗ ${e.kind} error on line ${e.line}${stage === 'run' ? ` after ${vm.steps.toLocaleString()} instructions` : ''}`;
  }
  last.output = lines.join('\n');
  updateGutter();
  render();
}

async function loadExample(name) {
  const res = await fetch(`examples/${name}.ql`);
  source.value = await res.text();
  history.replaceState(null, '', location.pathname);
  runProgram();
}

// ---- wiring ----
document.querySelectorAll('nav [role=tab]').forEach((tab) =>
  tab.addEventListener('click', () => {
    document.querySelectorAll('nav [role=tab]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    currentView = tab.dataset.view;
    render();
  }),
);

$('#run').addEventListener('click', runProgram);
$('#example').addEventListener('change', (e) => loadExample(e.target.value));
$('#share').addEventListener('click', async () => {
  const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(source.value)));
  history.replaceState(null, '', `#code=${encodeURIComponent(encoded)}`);
  try {
    await navigator.clipboard.writeText(location.href);
    status.className = 'ok';
    status.textContent = 'Link copied to clipboard';
  } catch {
    status.textContent = 'Link is in the address bar';
  }
});

source.addEventListener('input', updateGutter);
source.addEventListener('scroll', () => (gutter.scrollTop = source.scrollTop));
source.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    runProgram();
  } else if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    source.setRangeText('  ', source.selectionStart, source.selectionEnd, 'end');
    updateGutter();
  }
});

const shared = location.hash.match(/^#code=(.+)$/);
if (shared) {
  try {
    source.value = new TextDecoder().decode(Uint8Array.from(atob(decodeURIComponent(shared[1])), (c) => c.charCodeAt(0)));
    runProgram();
  } catch {
    loadExample('tour');
  }
} else {
  loadExample('tour');
}
