//! Chat-templated greedy generation on top of [`Model`], one token at a time.

use std::io::{Read, Seek};

use anyhow::{anyhow, bail, Result};
use candle_core::quantized::gguf_file;
use candle_core::{Device, Tensor};
use tokenizers::Tokenizer;

use crate::model::{Model, MAX_CTX};

pub const BOS: u32 = 2;
/// `<eos>` and `<end_of_turn>`, from the model's generation_config.json.
pub const STOP: [u32; 2] = [1, 106];

pub struct Session {
    model: Model,
    tok: Tokenizer,
    device: Device,
    max_new: usize,
    prompt_len: usize,
    generated: Vec<u32>,
    logits: Option<Tensor>,
    done: bool,
    emitted: usize, // bytes of decoded text already returned by next_text
}

impl Session {
    pub fn new<R: Read + Seek>(weights: &mut R, tokenizer_json: &[u8], max_new: usize) -> Result<Self> {
        let device = Device::Cpu;
        // Tokenizer first: parsing its JSON has a ~330 MB transient peak. WASM
        // memory never shrinks, so parsing it after the weights would stack the
        // two peaks; this way the weights reuse the memory the parser freed.
        let tok = Tokenizer::from_bytes(tokenizer_json).map_err(|e| anyhow!("tokenizer: {e}"))?;
        let ct = gguf_file::Content::read(weights)?;
        let model = Model::from_gguf(ct, weights, &device)?;
        Ok(Self {
            model,
            tok,
            device,
            max_new,
            prompt_len: 0,
            generated: Vec::new(),
            logits: None,
            done: true,
            emitted: 0,
        })
    }

    pub fn num_layers(&self) -> usize {
        self.model.num_layers()
    }

    pub fn set_max_new(&mut self, n: usize) {
        self.max_new = n;
    }

    /// Change the gates. Clears the KV cache and any generation in progress.
    pub fn set_gates(&mut self, gates: &[f32]) -> Result<()> {
        self.model.set_gates(gates)?;
        self.reset();
        Ok(())
    }

    /// Drop the generation in progress and the KV cache; gates are kept.
    pub fn reset(&mut self) {
        self.model.clear_kv_cache();
        self.generated.clear();
        self.logits = None;
        self.done = true;
        self.emitted = 0;
        self.prompt_len = 0;
    }

    /// `<bos><start_of_turn>user\n{prompt}<end_of_turn>\n<start_of_turn>model\n`
    pub fn encode_prompt(&self, prompt: &str) -> Result<Vec<u32>> {
        let text = format!("<start_of_turn>user\n{prompt}<end_of_turn>\n<start_of_turn>model\n");
        let enc = self.tok.encode(text, false).map_err(|e| anyhow!("encode: {e}"))?;
        let mut ids = vec![BOS];
        ids.extend_from_slice(enc.get_ids());
        Ok(ids)
    }

    /// Encode the prompt and run the prefill. Call `next_token` afterwards.
    pub fn start(&mut self, prompt: &str) -> Result<()> {
        let ids = self.encode_prompt(prompt)?;
        self.start_ids(&ids)
    }

    pub fn start_ids(&mut self, ids: &[u32]) -> Result<()> {
        self.reset();
        if ids.len() + self.max_new > MAX_CTX {
            bail!("prompt is {} tokens; the limit is {}", ids.len(), MAX_CTX - self.max_new);
        }
        let input = Tensor::new(ids, &self.device)?.unsqueeze(0)?;
        self.logits = Some(self.model.forward(&input, 0)?);
        self.prompt_len = ids.len();
        self.done = false;
        Ok(())
    }

    /// Greedy step. Returns the new token id (a stop token is returned once,
    /// then `None`), or `None` when finished.
    pub fn next_token(&mut self) -> Result<Option<u32>> {
        if self.done {
            return Ok(None);
        }
        let logits = self.logits.take().ok_or_else(|| anyhow!("call start first"))?;
        let id = argmax(&logits.to_vec1::<f32>()?);
        self.generated.push(id);
        if STOP.contains(&id) || self.generated.len() >= self.max_new {
            self.done = true;
            return Ok(Some(id));
        }
        let input = Tensor::new(&[id], &self.device)?.unsqueeze(0)?;
        let pos = self.prompt_len + self.generated.len() - 1;
        self.logits = Some(self.model.forward(&input, pos)?);
        Ok(Some(id))
    }

    /// Step and return the newly completed text (may be empty while a
    /// multi-byte character is still being assembled); `None` when finished.
    pub fn next_text(&mut self) -> Result<Option<String>> {
        if self.next_token()?.is_none() {
            return Ok(None);
        }
        let text = self.tok.decode(&self.generated, true).map_err(|e| anyhow!("decode: {e}"))?;
        if text.ends_with('\u{FFFD}') && !self.done {
            return Ok(Some(String::new()));
        }
        let new = text.get(self.emitted..).unwrap_or("").to_string();
        self.emitted = text.len();
        Ok(Some(new))
    }

    /// Logits for the next token (after `start` or `next_token`), for tests.
    pub fn logits(&self) -> Result<Option<Vec<f32>>> {
        Ok(match &self.logits {
            Some(t) => Some(t.to_vec1::<f32>()?),
            None => None,
        })
    }

    pub fn generated(&self) -> &[u32] {
        &self.generated
    }
}

/// Index of the first maximum (same tie rule as torch.argmax).
pub fn argmax(xs: &[f32]) -> u32 {
    let mut best = 0;
    for (i, &x) in xs.iter().enumerate() {
        if x > xs[best] {
            best = i;
        }
    }
    best as u32
}
