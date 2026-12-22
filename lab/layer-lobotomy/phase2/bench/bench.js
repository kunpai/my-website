import init, { Lobotomy } from '../pkg/lobotomy.js';

const log = (s) => { document.getElementById('log').textContent += s + '\n'; console.log('[bench] ' + s); };
const q = new URLSearchParams(location.search);
const MODEL = q.get('model') || '/models/model.gguf';
const TOK = q.get('tok') || '/models/tokenizer.json.gz';
const N = Number(q.get('n') || 60);
const PROMPTS = ['What is the capital of France?', 'Write a haiku about the ocean.', 'Tell me a short story about a cat who learns to fly.'];
const MB = (b) => (b / 1e6).toFixed(1) + ' MB';
const jsHeap = () => (performance.memory ? MB(performance.memory.usedJSHeapSize) : 'n/a');

async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  let body = res.body;
  if (url.endsWith('.gz')) body = body.pipeThrough(new DecompressionStream('gzip'));
  const total = Number(res.headers.get('content-length')) || 0;
  const chunks = []; let got = 0;
  for (const reader = body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
  }
  const out = new Uint8Array(got); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return { bytes: out, wire: total || got };
}

async function run() {
  const tInit = performance.now();
  const wasm = await init();
  const mem = () => MB(wasm.memory.buffer.byteLength);
  log(`wasm init ${(performance.now() - tInit).toFixed(0)} ms, wasm memory ${mem()}`);

  let t = performance.now();
  let [w, tk] = await Promise.all([fetchBytes(MODEL), fetchBytes(TOK)]);
  log(`download ${((performance.now() - t) / 1000).toFixed(2)} s  (weights ${MB(w.wire)}, tokenizer ${MB(tk.wire)} on the wire)`);

  const m = new Lobotomy();
  t = performance.now();
  m.load(w.bytes, tk.bytes);
  const loadMs = performance.now() - t;
  w = null; tk = null; // drop the JS copies
  log(`model load ${(loadMs / 1000).toFixed(2)} s, wasm memory ${mem()}, JS heap ${jsHeap()}`);
  m.set_max_new(N);

  for (const gates of [new Float32Array(18).fill(1), Float32Array.from({ length: 18 }, (_, i) => (i === 9 ? 2 : 1))]) {
    m.set_gates(gates);
    let toks = 0, dec = 0, pre = 0;
    for (const p of PROMPTS) {
      t = performance.now(); m.start(p); pre += performance.now() - t;
      t = performance.now(); let text = '', piece;
      while ((piece = m.next_token()) !== undefined) text += piece;
      dec += performance.now() - t; toks += m.generated_ids().length;
      log(`  ${JSON.stringify(text.slice(0, 90))}`);
    }
    log(`gates ${gates[9] === 2 ? 'L9=2' : 'all 1'}: prefill avg ${(pre / PROMPTS.length).toFixed(0)} ms, decode ${(toks / (dec / 1000)).toFixed(1)} tok/s (${toks} tokens)`);
  }
  log(`peak wasm memory ${mem()} (linear memory never shrinks, so this is the high-water mark), JS heap ${jsHeap()}`);
  log('DONE');
}

document.getElementById('go').onclick = () => run().catch((e) => log('ERROR ' + (e.stack || e)));
