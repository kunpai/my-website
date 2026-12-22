// node scripts/wasm-vs-native.mjs <model.gguf> <tokenizer.json> <fixtures_dir> <native.json>
// Runs the built WASM (pkg/) on the same inputs as examples/dump.rs and diffs the token ids.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { initSync, Lobotomy } from '../pkg/lobotomy.js';

const [gguf, tokPath, fxDir, nativePath] = process.argv.slice(2);
initSync({ module: readFileSync(new URL('../pkg/lobotomy_bg.wasm', import.meta.url)) });
const m = new Lobotomy();
let t = performance.now();
m.load(new Uint8Array(readFileSync(gguf)), new Uint8Array(readFileSync(tokPath)));
console.log(`load ${((performance.now() - t) / 1000).toFixed(2)}s`);
m.set_max_new(40);
const native = JSON.parse(readFileSync(nativePath, 'utf8'));
let same = 0, total = 0, toks = 0, secs = 0;
const diffs = [];
for (const f of readdirSync(fxDir)) {
  const fx = JSON.parse(readFileSync(join(fxDir, f), 'utf8'));
  m.set_gates(new Float32Array(fx.gates));
  fx.input_ids.forEach((ids, j) => {
    m.start_ids(new Uint32Array(ids));
    t = performance.now();
    while (m.next_token() !== undefined);
    secs += (performance.now() - t) / 1000;
    const got = Array.from(m.generated_ids());
    toks += got.length;
    const want = native[fx.name][j];
    total++;
    const i = [...Array(Math.max(got.length, want.length)).keys()].find((k) => got[k] !== want[k]);
    if (i === undefined) same++; else diffs.push(`${fx.name} prompt ${j}: first diff at ${i}`);
  });
}
console.log(`wasm == native: ${same}/${total}   decode ${(toks / secs).toFixed(1)} tok/s (node, incl. per-token text decode)`);
diffs.forEach((d) => console.log('  ' + d));
process.exit(same === total ? 0 : 1);
