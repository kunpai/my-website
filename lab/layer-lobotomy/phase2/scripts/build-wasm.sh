#!/usr/bin/env bash
# Build the WASM module + JS glue. Usage: scripts/build-wasm.sh [out_dir]
# Needs: rustup target wasm32-unknown-unknown, wasm-bindgen-cli matching Cargo.lock, wasm-opt (binaryen).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-pkg}"
cargo build --release --target wasm32-unknown-unknown -p lobotomy-wasm   # SIMD flags: .cargo/config.toml
wasm-bindgen --target web --no-typescript --out-dir "$OUT" --out-name lobotomy \
  target/wasm32-unknown-unknown/release/lobotomy_wasm.wasm
wasm-opt -O3 --enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext \
  --enable-mutable-globals --enable-reference-types \
  "$OUT/lobotomy_bg.wasm" -o "$OUT/lobotomy_bg.wasm"
ls -la "$OUT"
