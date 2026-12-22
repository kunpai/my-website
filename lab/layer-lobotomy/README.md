# Layer Lobotomy lab

Offline work behind `/projects/layer-lobotomy`. Nothing here is built by Next or Vercel.
Plan and decisions: `plan/layer-lobotomy.md`.

Gate rule, after decoder block i: `h = h + g[i] * (block_i(h) - h)`, g in [-1, 2].
At g = 1 the block output is used unchanged (in f32 the formula is off by up to 6e-5).

## phase1/ (Python, PyTorch reference)

```bash
cd phase1
uv run pytest -q              # gates=1 == unhooked model on 8 prompts, tuple/tensor hooks
uv run python run_grid.py     # outputs/grid.html (600 runs) + fixtures/*.json
```

Needs a Hugging Face login that has accepted the Gemma license.

## phase2/ (Rust, Candle 0.11.1, WASM)

`lobotomy-core/src/model.rs` is candle-transformers' `quantized_gemma3.rs` with gates and fixes
(see its header). Q8_0 matmuls (`q8.rs`) and attention/softmax/GELU/rope (`ops.rs`) use a fixed
summation order and libm, so WASM and native produce bit-identical logits.

```bash
# weights: llama.cpp convert_hf_to_gguf.py --outtype f32, then llama-quantize ... Q8_0,
# then scripts/strip_gguf.py (drops tokenizer metadata; the page ships tokenizer.json.gz)
export LOBOTOMY_TOKENIZER=.../tokenizer.json
LOBOTOMY_GGUF=f32.gguf LOBOTOMY_EXACT=1 cargo test --release -p lobotomy-core   # == PyTorch fixtures
scripts/build-wasm.sh                                                          # -> pkg/
cargo run --release -p lobotomy-core --example dump -- q8.gguf $LOBOTOMY_TOKENIZER ../phase1/fixtures > native.json
node scripts/wasm-vs-native.mjs q8.gguf $LOBOTOMY_TOKENIZER ../phase1/fixtures native.json  # WASM == native
```

`bench/index.html` measures download, load, prefill, decode and WASM memory in a browser
(serve phase2/ statically; `?model=&tok=&n=`).

Site build: `scripts/build-wasm.sh ../../../public/layer-lobotomy-wasm` writes the committed
glue + .wasm next to `worker.js` (Vercel needs no Rust toolchain).

## Page (`/projects/layer-lobotomy`)

Weights: https://huggingface.co/guineapig/gemma-3-270m-it-layer-lobotomy-GGUF, pinned to commit
c2801d7 in `public/layer-lobotomy-wasm/worker.js`. A new upload needs a new commit hash there and
a new `CACHE` name (so old cached files are dropped).

```bash
node --test lib/layerLobotomy/__tests__/helpers.test.mjs           # gates, hash, presets, device check
npx next dev -p 3007 && (cd lab/layer-lobotomy/e2e && uv run --with playwright python e2e.py)
```

## Licence notes for hosted weights

Gemma is provided under and subject to the Gemma Terms of Use found at gemma.ai/resources/terms.
Any hosted copy of the converted weights must ship that notice, a copy of the terms, the
Prohibited Use Policy as an enforceable use restriction, and a statement that the files were
modified (converted to GGUF and quantized to Q8_0).
