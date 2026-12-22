//! wasm-bindgen API for the page's Web Worker.
//!
//! const m = new Lobotomy();
//! m.load(weightsU8, tokenizerU8);  // GGUF bytes are read straight from the JS buffer
//! m.set_gates(new Float32Array(18)); // clears the KV cache
//! m.start("prompt");
//! let piece; while ((piece = m.next_token()) !== undefined) { ... }
//! m.reset();

use std::io::{self, Read, Seek, SeekFrom};

use js_sys::{Float32Array, Uint32Array, Uint8Array};
use lobotomy_core::Session;
use wasm_bindgen::prelude::*;

/// Default cap on generated tokens (the page asks for 60).
const DEFAULT_MAX_NEW: usize = 60;

fn js_err(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

/// `Read + Seek` over a JS Uint8Array that lives outside WASM memory, so the
/// GGUF file is never copied into the WASM heap as a whole.
struct JsReader {
    buf: Uint8Array,
    len: u64,
    pos: u64,
}

impl Read for JsReader {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        let n = (out.len() as u64).min(self.len.saturating_sub(self.pos)) as usize;
        if n > 0 {
            let start = self.pos as u32;
            self.buf.subarray(start, start + n as u32).copy_to(&mut out[..n]);
            self.pos += n as u64;
        }
        Ok(n)
    }
}

impl Seek for JsReader {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let p = match to {
            SeekFrom::Start(p) => p as i64,
            SeekFrom::End(d) => self.len as i64 + d,
            SeekFrom::Current(d) => self.pos as i64 + d,
        };
        if p < 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "seek before start"));
        }
        self.pos = p as u64;
        Ok(self.pos)
    }
}

#[wasm_bindgen]
pub struct Lobotomy {
    session: Option<Session>,
}

#[wasm_bindgen]
impl Lobotomy {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Lobotomy {
        console_error_panic_hook::set_once();
        Lobotomy { session: None }
    }

    /// Load GGUF weights and tokenizer.json bytes. Gates start at 1.
    pub fn load(&mut self, weights: Uint8Array, tokenizer: Uint8Array) -> Result<(), JsError> {
        self.session = None; // free a previous model first
        let len = weights.length() as u64;
        let mut r = JsReader { buf: weights, len, pos: 0 };
        let s = Session::new(&mut r, &tokenizer.to_vec(), DEFAULT_MAX_NEW).map_err(js_err)?;
        self.session = Some(s);
        Ok(())
    }

    fn s(&mut self) -> Result<&mut Session, JsError> {
        self.session.as_mut().ok_or_else(|| JsError::new("model not loaded"))
    }

    pub fn num_layers(&mut self) -> Result<usize, JsError> {
        Ok(self.s()?.num_layers())
    }

    pub fn set_max_new(&mut self, n: usize) -> Result<(), JsError> {
        self.s()?.set_max_new(n);
        Ok(())
    }

    /// One gate per layer, each in [-1, 2]. Clears the KV cache.
    pub fn set_gates(&mut self, gates: Float32Array) -> Result<(), JsError> {
        self.s()?.set_gates(&gates.to_vec()).map_err(js_err)
    }

    /// Apply the chat template and run the prompt through the model.
    pub fn start(&mut self, prompt: &str) -> Result<(), JsError> {
        self.s()?.start(prompt).map_err(js_err)
    }

    /// Same as `start` with pre-tokenized input (used by the tests).
    pub fn start_ids(&mut self, ids: Uint32Array) -> Result<(), JsError> {
        self.s()?.start_ids(&ids.to_vec()).map_err(js_err)
    }

    /// Generate one token; returns its text (possibly "") or undefined when done.
    pub fn next_token(&mut self) -> Result<Option<String>, JsError> {
        self.s()?.next_text().map_err(js_err)
    }

    /// Logits for the next token, or undefined (used by the tests).
    pub fn logits(&mut self) -> Result<Option<Float32Array>, JsError> {
        Ok(self.s()?.logits().map_err(js_err)?.map(|v| Float32Array::from(v.as_slice())))
    }

    /// Token ids generated since the last `start` (used by the tests).
    pub fn generated_ids(&mut self) -> Result<Uint32Array, JsError> {
        Ok(Uint32Array::from(self.s()?.generated()))
    }

    /// Stop the current generation and clear the KV cache; gates are kept.
    pub fn reset(&mut self) -> Result<(), JsError> {
        self.s()?.reset();
        Ok(())
    }
}

impl Default for Lobotomy {
    fn default() -> Self {
        Self::new()
    }
}
