import { readFileSync, writeFileSync } from 'node:fs';
// node scripts/wasm-logits.mjs <model.gguf> <tokenizer.json> <out.f32>  (compare with: cargo run --release --example logits)
const P = new URL('../pkg/', import.meta.url).href;
const { initSync, Lobotomy } = await import(P + 'lobotomy.js');
initSync({ module: readFileSync(new URL('lobotomy_bg.wasm', P)) });
const [gguf, tok, out] = process.argv.slice(2);
const m = new Lobotomy();
m.load(new Uint8Array(readFileSync(gguf)), new Uint8Array(readFileSync(tok)));
m.start('Write a haiku about the ocean.');
writeFileSync(out, Buffer.from(m.logits().buffer));
