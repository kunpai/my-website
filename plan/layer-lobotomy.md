# Plan: Layer Lobotomy

Status: DRAFT, waiting for confirmation (2026-12-22). Branch: `feat/layer-lobotomy`.

## Goal

A page where visitors break Gemma 3 270M (instruction-tuned) with one gate per transformer
layer and see normal vs. broken output side by side. Inference is Rust (Candle) compiled to
WASM, single-threaded with SIMD, inside a Web Worker. No backend, no weight on other pages.

Gate rule, applied after every decoder block `i`: `h = h + g[i] * (layer_i(h) - h)`, with
`g[i]` in [-1, 2]. `g = 1` must reproduce the stock model token-for-token.

## What I found in the repo

| Thing | What it means for this work |
|---|---|
| Next 13 Pages Router, plain JS, Bootstrap + react-bootstrap, `styles/globals.css`, Audiowide headings via `main-text-regular` | Page is `pages/<route>/index.js` → thin wrapper around `components/layerLobotomy.js`, same as `games/volt-arena`. Bootstrap grid and form controls, inline style objects like `voltArena.js`. No TypeScript, no new UI library. |
| Logic for bigger games lives in `lib/<game>/` (`lib/voltArena/engine.js`) | Worker client and URL-hash helpers go in `lib/layerLobotomy/`. |
| `website.config.json` has `"games": false`, so the Games dropdown is hidden | **Open question:** where should the page live and be linked? See end of plan. |
| `middleware.js` runs on every path not explicitly excluded | Add an exclusion for the WASM folder so `.wasm`/`.js` asset requests skip the edge function. |
| `.gitignore` already ignores `.claude/`, `Claude outputs/`, `__pycache__/` | Add `lab/layer-lobotomy/.venv`, `outputs/`, `target/`, `*.gguf`, `*.safetensors` so weights can never be committed. |
| Plans live in `/plan` as prose + tables | This file. |

Toolchain on this machine: Rust 1.98.1, uv 0.11.6, HF token present, Apple M5 with 24 GB.
Missing: `wasm32-unknown-unknown` target, `wasm-bindgen-cli`, `wasm-opt`. Gemma repo returns
401 anonymously, so it's gated and the token's account must have accepted the license.

Candle 0.11.1 (current) ships `models/gemma3.rs` and `models/quantized_gemma3.rs` (GGUF), and
`candle-core/src/quantized/simd128.rs` has WASM SIMD dot kernels for Q4_0, Q8_0, Q2K, Q4K,
Q6K and Q8K. Upstream already has a `quant-qwen3` WASM example I can copy the build setup from.

## Layout

Everything except the page sits in `lab/layer-lobotomy/`, outside the Next source tree. Next
won't compile it and Vercel won't build it.

```
lab/layer-lobotomy/
  README.md                     how to reproduce phase 1/2, licence notes
  phase1/                       Python (uv project)
    pyproject.toml, uv.lock
    gates.py                    hook installer: gate per decoder layer, tuple-or-tensor safe
    run_grid.py                 8 prompts × (18×3 single-layer + 20 random + baseline)
    make_fixtures.py            token IDs for gates=1 + 5 settings → fixtures/*.json
    test_identity.py            pytest: gates=1 == unhooked model, exact token IDs
    fixtures/*.json             committed (small): prompt, chat-templated input IDs, gates, output IDs
    outputs/grid.html           NOT committed (gitignored), shown to you
  phase2/                       Rust workspace
    Cargo.toml                  pins candle-core/-nn/-transformers 0.11.1, tokenizers (wasm features)
    lobotomy-core/src/
      model.rs                  vendored quantized_gemma3.rs + gates + quantized embedding lookup
      session.rs                tokenizer, chat template, prefill/step, greedy, stop tokens
    lobotomy-core/tests/
      fixtures.rs               native: F32 GGUF must equal phase1 fixtures
    lobotomy-wasm/src/lib.rs    wasm-bindgen: load, set_gates, start, next_token, reset
    bench/index.html, bench.js  bare page: load time, tok/s, memory
    scripts/convert.sh          HF → GGUF (F32, Q8_0, Q6_K, Q4_K_M) via llama.cpp convert + quantize
    scripts/build-wasm.sh       cargo build --target wasm32 +simd128 → wasm-bindgen → wasm-opt → public/
    scripts/wasm-vs-native.mjs  runs the .wasm in Node on the same GGUF, diffs against native output
public/layer-lobotomy-wasm/     committed build output (~3–6 MB, lazy-fetched by the worker only)
  lobotomy.js, lobotomy_bg.wasm, worker.js
lib/layerLobotomy/
  client.js                     spawns worker, promise/stream API, model download + Cache Storage
  hash.js                       encode/decode gates + prompt in the URL hash
  presets.js                    4 presets from the funniest phase 1 results
components/layerLobotomy.js     UI
pages/projects/layer-lobotomy/index.js
middleware.js                   one-line exclusion for /layer-lobotomy-wasm
.gitignore                      lab ignores above
plan/layer-lobotomy.md          this file
```

Design choice worth your review: **one vendored file, not two.** I vendor only
`quantized_gemma3.rs`. Candle's GGUF loader accepts F32 tensors, so the "unquantized native
Rust" test runs the same vendored code on an F32 GGUF. Then native-F32, native-Q8 and WASM-Q8
all share one forward pass, and the fixture test checks both the gates and the conversion. If
F32 GGUF doesn't match the fixtures, I fall back to also vendoring `gemma3.rs` (safetensors)
for the native test.

Two changes to the vendored file besides gates:
1. `tok_embeddings` is dequantized to f32 at load. For a 262k × 640 vocabulary that's ~670 MB
   of RAM for nothing. I'll keep it quantized and dequantize only the looked-up rows.
2. `gates: [f32; 18]` on the model plus a `set_gates` that also clears every layer's KV cache.

## Phase 1: is it fun? (Python)

Steps: `uv` project, load `google/gemma-3-270m-it` in **float32** on CPU (fixtures have to be
comparable with Candle F32), assert `config.text_config.num_hidden_layers` (or
`num_hidden_layers`) == 18 and stop if not. Register forward hooks on `model.model.layers[i]`
that rewrite output: if it's a tuple, gate `out[0]` and return the tuple with the rest unchanged.
If it's a tensor, gate it. The hook needs the layer input, so I use a forward-pre hook to stash
`h`. Generation uses the chat template, greedy decoding (`do_sample=False`), 40 new tokens, and
8 prompts the model handles well (a short fact, a haiku, a list, a definition, a story opener,
etc.). I pick the 8 by reading the baseline outputs before running the grid.

Grid: 8 prompts × (baseline + 18 layers × {0, 2, −1} + 20 random gate vectors with a fixed
seed) = 8 × 75 = 600 generations. A 270M model on CPU should finish in a few minutes. Output is
a self-contained HTML table with the baseline pinned at the top of each column and changed text
highlighted, plus a JSON copy.

Fixtures: gates=1, plus 5 settings chosen for variety (one layer removed, one overdriven, one
inverted, two random). Each fixture stores the input IDs, so Rust also checks the chat template.

Test: `pytest test_identity.py`. With hooks installed and all gates at 1, the output token IDs
must equal those of a model with no hooks at all, for all 8 prompts.

**Riskiest assumption:** that `h + 1·(layer(h) − h)` is bit-identical to `layer(h)` in float32.
It isn't always. `h + (y − h)` can differ from `y` in the last bit, and a greedy argmax can flip
later. **Cheap check first:** one prompt, one layer, compare the tensors (`torch.equal`) before
writing the grid script. If they differ, the hook returns `layer(h)` unchanged when `g == 1`
(exact by construction). The same rule goes into the Rust code so both sides agree.

Second risk: the HF account behind the token hasn't accepted the Gemma license. Check: download
`config.json` alone (seconds).

**STOP: I show you `grid.html` and wait for "entertaining".**

## Phase 2: Rust + WASM

1. Recheck Candle docs and source at 0.11.1 for `quantized_gemma3` and the
   `gguf_file`/`QTensor` API before vendoring. Record the exact upstream commit in the file header.
2. Convert with llama.cpp's `convert_hf_to_gguf.py` to F32, then `llama-quantize` to Q8_0,
   Q6_K, Q5_K_M and Q4_K_M. llama.cpp is a build tool only. It goes in the scratch dir, not the repo.
3. Native test: the F32 GGUF through the vendored model must reproduce all 6 fixtures exactly
   (`cargo test --release`).
4. WASM: `RUSTFLAGS="-C target-feature=+simd128"`, `wasm32-unknown-unknown`,
   `wasm-bindgen --target web`, `wasm-opt -O3 --enable-simd`. No threads, no atomics.
   API: `load(weights: Uint8Array, tokenizer: Uint8Array)`, `set_gates(gates: Float32Array)`
   (length 18, values clamped to [−1, 2], clears KV), `start(prompt: string)` (applies the chat
   template and prefills), `next_token() -> string | undefined` (undefined at EOS or
   `<end_of_turn>`), `reset()`.
5. WASM-vs-native: run the same `.wasm` in Node on the Q8 GGUF and compare output IDs with
   native Q8 for the 6 gate settings.
6. Bench page: load time (fetch + `load`), prefill ms, tok/s over 60 tokens, and peak memory.
   Memory is reported as WASM linear-memory size (`memory.buffer.byteLength` is a high-water
   mark, since WASM memory never shrinks) plus `performance.memory` where Chrome provides it.
   `measureUserAgentSpecificMemory` needs cross-origin isolation, which is ruled out.
7. Quant comparison table: size of weights + tokenizer, tok/s, and agreement with F32. Agreement
   is the share of the 8×6 runs with identical tokens and the mean index of the first different
   token. The pick is the smallest variant that stays close on the presets, with total download
   under 300 MB.
8. Gemma terms: read the current Gemma Terms of Use and Prohibited Use Policy and tell you
   exactly what a converted-weights HF repo needs (my understanding, to be confirmed: pass the
   terms and use restrictions on, include the notice text, and mark the files as modified). Draft
   the HF model card. **Upload nothing.**

**Riskiest assumption:** WASM output is token-identical to native. Native aarch64 uses NEON
kernels and WASM uses simd128, and summation order differs, so float results can differ by an
ulp and greedy decoding can drift. **Cheap check first:** before building the bindings, compile
a 20-line wasm test that runs one Q8_0 matmul and one full forward on a fixed prompt, then
compare logits with native (max abs diff, top-1). If they differ, the fallbacks in order are:
(a) build native with the generic kernels (no NEON) as the reference, and (b) report the first
token where they diverge and agree with you on a tolerance.

The same drift can hit PyTorch F32 vs. Candle F32 (step 3). It's checked the same cheap way:
compare logits for one forward pass on one fixture prompt before running all 6 fixtures. A
fixture that diverges only where the top-2 logit margin is under ~1e-4 gets reported to you as
a tie, not hidden.

Second risk: laptop speed. Rough estimate: ~270M MACs per token, dominated by
the tied 262k-vocab output head. That suggests 10–30 tok/s on the M5 but this is a guess until measured. Cheap check: the bench page, before any UI.
Phones are out of scope (decided 2026-12-22), so the bench runs on the laptop only.

Third: Gemma's tokenizer.json is ~33 MB (big vocabulary). It counts toward the download and
must load with `tokenizers` built with `unstable_wasm`. I check that in the first wasm build.

**STOP: report size, speed, memory and test results. If laptop < 5 tok/s, I propose options
first (Q4 output head, smaller vocabulary head with exactness given up, shorter cap).**

## Phase 3: page

- Worker (`public/layer-lobotomy-wasm/worker.js`, classic worker that imports the
  wasm-bindgen glue) owns the only model instance. It posts `{type:'token'|'done'|'progress'|'error'}`.
- Download only after the user clicks "Load model (N MB)". Progress comes from streaming the
  fetch body. Weights and tokenizer go into Cache Storage, keyed by the HF URL with the revision
  pinned to a commit hash, so a re-upload can't serve stale bytes. To keep peak memory near one
  copy, I write the chunks into the WASM heap rather than building a JS ArrayBuffer and copying it.
- Flow on Generate: if the normal output for this prompt is cached, show it. Otherwise
  `set_gates(ones)`, stream into the left pane, and cache it. Then `set_gates(g)` and stream
  into the right pane. Cap is 60 tokens. Stop sets a flag that the worker checks between tokens.
- Controls: prompt box + 4 preset chips, 18 labelled sliders (`<input type="range">`, step
  0.05, native keyboard support, `aria-valuetext` such as "Layer 7: 0 (removed)"), Generate,
  Stop, Randomize, Reset, Copy link (`#g=<18 values>&p=<prompt>`, read on load).
- Phones and tablets are not supported (decided 2026-12-22). Detection: `navigator.userAgentData.mobile`,
  else a UA test for Android/iPhone/iPad/iPod/Mobile, plus iPadOS (`MacIntel` with
  `maxTouchPoints > 1`). Those devices get a clear message ("needs a desktop or laptop
  browser: ~N MB download and ~M MB memory") and no load button, so nothing is downloaded. Desktops
  also get the message if a WASM SIMD probe (`WebAssembly.validate`) fails. Layout stays
  responsive so the message and the explanation read fine on a phone.
- No COOP/COEP headers anywhere.
- Presets: rerun the phase 1 favourites on the chosen quant model and keep 4 that are still funny.

**Riskiest assumption:** the page adds no weight to other routes and needs nothing special from
Next/Vercel (no webpack WASM config, no headers). That's why the worker and glue are static
files in `public/` that only this page fetches at runtime. **Cheap check first:** run
`next build` before any page code and save the "First Load JS" table. Add an empty page plus
the public files, rebuild, and diff. Every other route must be unchanged. A
`playwright` network log of `/` must show no `.wasm` or worker request.

**STOP: show you the page running on `next dev` (desktop), plus the phone-blocked message in a mobile emulator.**

## Rules I'm following

- Everything on `feat/layer-lobotomy`. No push, deploy or HF upload without asking.
- Commits authored by you with no co-author line (your instruction overrides the default
  attribution). Conventional Commits.
- Weights, GGUFs, `.venv`, `target/` gitignored. Only small fixtures and the built WASM/glue get committed.
- I check library APIs (transformers hooks/generation, Candle GGUF, wasm-bindgen, tokenizers
  wasm features) against current docs and source before using them.

## Decisions

- Route: `/projects/layer-lobotomy`, linked from the Projects page (2026-12-22).
- Phones and tablets: not supported, blocked with a message (2026-12-22).
- Open: HF repo name for the converted weights (asked in Phase 2, before any upload).

## Phase 2 outcome (2026-12-22)

- Rulings made during Phase 2:
  - Upstream `quantized_gemma3.rs` uses SiLU; Gemma 3 uses tanh-GELU. Fixed (SiLU: 0/48 fixtures; fixed: 48/48).
  - Candle's Q8_0 matmul takes different algorithms on aarch64 (repacked) and wasm32 (int8
    activations). Logits differed by up to 2.8. Replaced with an own Q8_0 x f32 kernel with a
    fixed summation order (+ explicit simd128 version with the same order). More accurate too.
  - Attention, softmax, GELU, rope use own fixed-order code + `libm`. Result: WASM and native
    logits bit-identical.
  - Q8_0 is the only quant type on the deterministic path, so the shipped model is Q8_0.
  - Tokenizer parsed before weights: WASM peak 515 -> 413 MB.
- Shipped files: model Q8_0 without tokenizer metadata (285.0 MB) + tokenizer.json.gz (5.4 MB).

## Phase 3 outcome (2026-12-22)

- Weights uploaded (approved) to guineapig/gemma-3-270m-it-layer-lobotomy-GGUF @ c2801d7, with NOTICE,
  modification notice and use restrictions in the model card.
- Presets rechecked on Q8_0: L0=0 France, L8=2 maths, L13=0 penguins, L16=-1 red fruits.
  (Phase 1's "12 + 7 = 17" from removing L11 does not survive quantization.)
- Rulings: project entry placed 3rd (after NAAMSE, HASHIRU) because the homepage lists recent
  projects; its text adds 0.4 kB of JSON to / and /projects, no code. Incognito windows refuse
  the 285 MB cache entry, so they download again each visit (the page falls back silently).
