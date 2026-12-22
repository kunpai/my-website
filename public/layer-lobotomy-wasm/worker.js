// Layer Lobotomy inference worker (module worker). Owns the only model instance.
//
// in:  {type:'load'} | {type:'generate', id, prompt, gates, maxNew} | {type:'stop', id}
// out: {type:'progress', loaded, total, phase} | {type:'ready', cached}
//      {type:'token', id, text} | {type:'done', id, text, stopped} | {type:'error', id?, message}
//
// lobotomy.js / lobotomy_bg.wasm are built from lab/layer-lobotomy/phase2 (scripts/build-wasm.sh).
import init, { Lobotomy } from './lobotomy.js';

// Pinned to a commit so a later upload can never be mixed with a cached older file.
const REPO = 'https://huggingface.co/guineapig/gemma-3-270m-it-layer-lobotomy-GGUF/resolve/c2801d7392f138fba3a774587281081685248854';
const FILES = {
  weights: { url: `${REPO}/gemma-3-270m-it-Q8_0.gguf`, size: 285033472 },
  tokenizer: { url: `${REPO}/tokenizer.json.gz`, size: 5435676 },
};
const CACHE = 'layer-lobotomy-v1';

let model = null;
let stopId = null;

const post = (m) => self.postMessage(m);

// Yield to the event loop so a 'stop' message can arrive between tokens.
// MessageChannel avoids setTimeout's 4 ms clamp.
const tick = () => new Promise((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => resolve();
  ch.port2.postMessage(null);
});

async function openCache() {
  try {
    for (const k of await caches.keys()) {
      if (k.startsWith('layer-lobotomy-') && k !== CACHE) await caches.delete(k);
    }
    return await caches.open(CACHE);
  } catch {
    return null; // Cache Storage unavailable (e.g. some private modes): download every time
  }
}

// Read a response body into one preallocated buffer, reporting progress.
async function readBody(res, expected, onBytes) {
  const total = Number(res.headers.get('content-length')) || expected;
  let buf = new Uint8Array(total);
  let n = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > buf.length) {
      const bigger = new Uint8Array(Math.max(buf.length * 2, n + value.length));
      bigger.set(buf.subarray(0, n));
      buf = bigger;
    }
    buf.set(value, n);
    n += value.length;
    onBytes(value.length);
  }
  return n === buf.length ? buf : buf.slice(0, n);
}

async function fetchFile(cache, file, onBytes) {
  let res = cache ? await cache.match(file.url) : undefined;
  const cached = Boolean(res);
  let put = Promise.resolve();
  if (!res) {
    res = await fetch(file.url);
    if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
    if (cache) put = cache.put(file.url, res.clone()).catch(() => {}); // full quota etc: carry on uncached
  }
  const bytes = await readBody(res, file.size, onBytes);
  await put;
  return { bytes, cached };
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function load() {
  const total = FILES.weights.size + FILES.tokenizer.size;
  let loaded = 0;
  const onBytes = (k) => {
    loaded += k;
    post({ type: 'progress', loaded, total, phase: 'download' });
  };
  const [cache] = await Promise.all([openCache(), init()]);
  const [w, t] = await Promise.all([
    fetchFile(cache, FILES.weights, onBytes),
    fetchFile(cache, FILES.tokenizer, onBytes),
  ]);
  post({ type: 'progress', loaded: total, total, phase: 'init' });
  const m = new Lobotomy();
  m.load(w.bytes, await gunzip(t.bytes));
  model = m;
  post({ type: 'ready', cached: w.cached && t.cached });
}

async function generate({ id, prompt, gates, maxNew }) {
  if (!model) throw new Error('model not loaded');
  model.set_max_new(maxNew);
  model.set_gates(Float32Array.from(gates)); // also clears the KV cache
  model.start(prompt);
  let text = '';
  for (;;) {
    if (stopId === id) {
      model.reset();
      post({ type: 'done', id, text, stopped: true });
      return;
    }
    const piece = model.next_token();
    if (piece === undefined) break;
    if (piece) {
      text += piece;
      post({ type: 'token', id, text: piece });
    }
    await tick();
  }
  post({ type: 'done', id, text, stopped: false });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') await load();
    else if (data.type === 'generate') {
      stopId = null;
      await generate(data);
    } else if (data.type === 'stop') stopId = data.id;
  } catch (e) {
    post({ type: 'error', id: data.id, message: String((e && e.message) || e) });
  }
};
