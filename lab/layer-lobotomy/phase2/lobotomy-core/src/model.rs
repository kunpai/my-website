//! Gemma 3 (text) with per-layer residual gates, for GGUF weights.
//!
//! Vendored from candle-transformers 0.11.1 `src/models/quantized_gemma3.rs`
//! (crates.io, checksum 2b1e1abeac23…, Apache-2.0 / MIT). Changes:
//!
//! 1. Gates: after decoder block i, `h = h + g[i] * (block_i(h) - h)`. When
//!    `g[i] == 1` the block output is used as is: in f32 `h + 1*(y-h)` is not
//!    bit-identical to `y` (Phase 1 measured up to 6e-5), which flips greedy tokens.
//! 2. MLP activation is tanh-GELU (`gelu_pytorch_tanh` in the HF config).
//!    Upstream uses SiLU, which does not match the reference model.
//! 3. Rotary tables cover `MAX_CTX` positions and are shared by all layers.
//!    Upstream builds a 131072-position table per layer (~2.3 GB for this model).
//! 4. Token embeddings stay quantized and share one copy with the tied output
//!    head (`QMatMul::embedding`). Upstream dequantizes the 262144x640 table to f32.
//! 5. Reads `rope.freq_base_swa` (current llama.cpp) as well as `rope.local_freq_base`.
//! 6. Q8_0 matrices go through [`crate::q8`] (f32 activations, fixed summation
//!    order) so wasm and native agree bit for bit; other dtypes use QMatMul.
//! 7. Attention, softmax, GELU and rotary tables use [`crate::ops`]
//!    (fixed summation order, libm transcendentals) for the same reason.
//! 8. Tracing spans and multi-model prefix probing removed.

use std::sync::Arc;

use candle_core::quantized::{gguf_file, QMatMul, QTensor};
use candle_core::{Device, IndexOp, Module, Result, Tensor};

use crate::ops::{self, AttnShape};
use crate::q8::Q8Matrix;

/// A weight matrix: our deterministic Q8_0 kernel, or candle for other dtypes.
#[derive(Debug, Clone)]
enum Linear {
    Q8(Q8Matrix),
    Candle(QMatMul),
}

/// Reads tensors from a GGUF. Q8_0 matrices are read straight into a
/// [`Q8Matrix`] so the bytes are held once (a QTensor plus a copy would
/// briefly double the 178 MB embedding and inflate peak WASM memory).
struct Loader<'a, R> {
    ct: &'a gguf_file::Content,
    reader: &'a mut R,
    device: &'a Device,
}

impl<R: std::io::Seek + std::io::Read> Loader<'_, R> {
    fn qtensor(&mut self, name: &str) -> Result<QTensor> {
        self.ct.tensor(self.reader, name, self.device)
    }

    fn linear(&mut self, name: &str) -> Result<Linear> {
        let Some(info) = self.ct.tensor_infos.get(name) else {
            candle_core::bail!("cannot find tensor {name}");
        };
        if info.ggml_dtype == candle_core::quantized::GgmlDType::Q8_0 {
            let (rows, cols) = info.shape.dims2()?;
            let start = self.ct.tensor_data_offset + info.offset;
            return Ok(Linear::Q8(Q8Matrix::read(self.reader, start, rows, cols)?));
        }
        Ok(Linear::Candle(QMatMul::from_arc(Arc::new(self.qtensor(name)?))?))
    }

    fn norm(&mut self, name: &str, eps: f32) -> Result<RmsNorm> {
        RmsNorm::from_qtensor(self.qtensor(name)?, eps)
    }
}

impl Linear {

    fn embedding(&self, ids: &Tensor) -> Result<Tensor> {
        match self {
            Self::Q8(m) => m.embedding(ids),
            Self::Candle(m) => m.embedding(ids),
        }
    }
}

impl Module for Linear {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        match self {
            Self::Q8(m) => m.forward(xs),
            Self::Candle(m) => m.forward(xs),
        }
    }
}

/// Maximum context (prompt + generated tokens). Equal to the model's sliding
/// window, so the sliding-window mask never cuts anything and every layer
/// attends exactly like the reference implementation.
pub const MAX_CTX: usize = 512;

const DEFAULT_SLIDING_WINDOW_TYPE: usize = 6;
const DEFAULT_ROPE_FREQUENCY: f32 = 1_000_000.;
const DEFAULT_ROPE_FREQUENCY_SLIDING: f32 = 10_000.;

pub const G_MIN: f32 = -1.0;
pub const G_MAX: f32 = 2.0;

#[derive(Debug, Clone)]
struct RmsNorm {
    weight: Tensor,
    eps: f32,
}

impl RmsNorm {
    fn from_qtensor(w: QTensor, eps: f32) -> Result<Self> {
        Ok(Self { weight: w.dequantize(&w.device())?, eps })
    }
}

impl Module for RmsNorm {
    fn forward(&self, x: &Tensor) -> Result<Tensor> {
        candle_nn::ops::rms_norm(x, &self.weight, self.eps)
    }
}

#[derive(Debug, Clone)]
struct Mlp {
    gate: Linear,
    up: Linear,
    down: Linear,
}

impl Module for Mlp {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let gate = self.gate.forward(xs)?;
        let mut g = gate.flatten_all()?.to_vec1::<f32>()?;
        ops::gelu_tanh(&mut g);
        let gate = Tensor::from_vec(g, gate.shape(), gate.device())?;
        let up = self.up.forward(xs)?;
        self.down.forward(&(gate * up)?)
    }
}

#[derive(Debug, Clone)]
struct RotaryEmbedding {
    sin: Tensor,
    cos: Tensor,
}

impl RotaryEmbedding {
    fn new(head_dim: usize, freq: f32, device: &Device) -> Result<Self> {
        let (sin, cos) = ops::rope_tables(head_dim, freq, MAX_CTX);
        let shape = (MAX_CTX, head_dim / 2);
        Ok(Self { sin: Tensor::from_vec(sin, shape, device)?, cos: Tensor::from_vec(cos, shape, device)? })
    }

    fn apply(&self, q: &Tensor, k: &Tensor, pos: usize) -> Result<(Tensor, Tensor)> {
        let (_b, _h, seq_len, _d) = q.dims4()?;
        let cos = self.cos.narrow(0, pos, seq_len)?;
        let sin = self.sin.narrow(0, pos, seq_len)?;
        let q = candle_nn::rotary_emb::rope(&q.contiguous()?, &cos, &sin)?;
        let k = candle_nn::rotary_emb::rope(&k.contiguous()?, &cos, &sin)?;
        Ok((q, k))
    }
}

#[derive(Debug, Clone)]
struct Layer {
    wq: Linear,
    wk: Linear,
    wv: Linear,
    wo: Linear,
    q_norm: RmsNorm,
    k_norm: RmsNorm,
    attn_norm: RmsNorm,
    post_attn_norm: RmsNorm,
    ffn_norm: RmsNorm,
    post_ffn_norm: RmsNorm,
    mlp: Mlp,
    n_head: usize,
    n_kv_head: usize,
    head_dim: usize,
    sliding_window: Option<usize>,
    rope: RotaryEmbedding,
    kv_cache: Option<(Tensor, Tensor)>,
}

impl Layer {
    fn attn(&mut self, x: &Tensor, pos: usize) -> Result<Tensor> {
        let (b, seq_len, _) = x.dims3()?;
        let shape = |t: Tensor, heads| t.reshape((b, seq_len, heads, self.head_dim))?.transpose(1, 2);
        let q = shape(self.wq.forward(x)?, self.n_head)?;
        let k = shape(self.wk.forward(x)?, self.n_kv_head)?;
        let v = shape(self.wv.forward(x)?, self.n_kv_head)?;
        let q = self.q_norm.forward(&q.contiguous()?)?;
        let k = self.k_norm.forward(&k.contiguous()?)?;
        let (q, k) = self.rope.apply(&q, &k, pos)?;

        let (k, v) = match (&self.kv_cache, pos) {
            (Some((kc, vc)), p) if p > 0 => (Tensor::cat(&[kc, &k], 2)?, Tensor::cat(&[vc, &v], 2)?),
            _ => (k, v),
        };
        self.kv_cache = Some((k.clone(), v.clone()));

        let total = k.dim(2)?;
        let shape = AttnShape {
            n_head: self.n_head,
            n_kv_head: self.n_kv_head,
            head_dim: self.head_dim,
            seq: seq_len,
            total,
            pos,
            window: self.sliding_window,
        };
        let vec = |t: &Tensor| t.flatten_all()?.to_vec1::<f32>();
        let out = ops::attention(&vec(&q)?, &vec(&k)?, &vec(&v)?, &shape);
        let out = Tensor::from_vec(out, (b, seq_len, self.n_head * self.head_dim), x.device())?;
        self.wo.forward(&out)
    }

    /// The full decoder block, without gating: returns block(h).
    fn forward(&mut self, h: &Tensor, pos: usize) -> Result<Tensor> {
        let x = self.attn_norm.forward(h)?;
        let x = self.attn(&x, pos)?;
        let x = (self.post_attn_norm.forward(&x)? + h)?;
        let y = self.ffn_norm.forward(&x)?;
        let y = self.mlp.forward(&y)?;
        self.post_ffn_norm.forward(&y)? + x
    }
}

/// Blend a block's input `h` and output `y` with gate `g` (see module docs).
pub fn gate(h: &Tensor, y: Tensor, g: f32) -> Result<Tensor> {
    if g == 1.0 {
        return Ok(y);
    }
    h + (y - h)?.affine(g as f64, 0.0)?
}

#[derive(Debug, Clone)]
pub struct Model {
    output: Linear, // tied with the token embeddings
    embed_scale: f64,
    layers: Vec<Layer>,
    norm: RmsNorm,
    gates: Vec<f32>,
}

impl Model {
    pub fn from_gguf<R: std::io::Seek + std::io::Read>(
        ct: gguf_file::Content,
        reader: &mut R,
        device: &Device,
    ) -> Result<Self> {
        let md = |k: &str| match ct.metadata.get(&format!("gemma3.{k}")) {
            Some(v) => Ok(v),
            None => candle_core::bail!("cannot find gemma3.{k} in GGUF metadata"),
        };
        let n_head = md("attention.head_count")?.to_u32()? as usize;
        let n_kv_head = md("attention.head_count_kv")?.to_u32()? as usize;
        let n_layer = md("block_count")?.to_u32()? as usize;
        let n_embd = md("embedding_length")?.to_u32()? as usize;
        let head_dim = md("attention.key_length")?.to_u32()? as usize;
        let eps = md("attention.layer_norm_rms_epsilon")?.to_f32()?;
        let window = md("attention.sliding_window")?.to_u32()? as usize;
        let window_type = md("attention.sliding_window_type")
            .and_then(|m| Ok(m.to_u32()? as usize))
            .unwrap_or(DEFAULT_SLIDING_WINDOW_TYPE);
        let rope_global = md("rope.freq_base").and_then(|m| m.to_f32()).unwrap_or(DEFAULT_ROPE_FREQUENCY);
        let rope_local = md("rope.freq_base_swa")
            .or_else(|_| md("rope.local_freq_base"))
            .and_then(|m| m.to_f32())
            .unwrap_or(DEFAULT_ROPE_FREQUENCY_SLIDING);

        let rope_g = RotaryEmbedding::new(head_dim, rope_global, device)?;
        let rope_l = RotaryEmbedding::new(head_dim, rope_local, device)?;

        let mut ld = Loader { ct: &ct, reader, device };
        let output = ld.linear("token_embd.weight")?;
        let norm = ld.norm("output_norm.weight", eps)?;
        let mut layers = Vec::with_capacity(n_layer);
        for i in 0..n_layer {
            let n = |s: &str| format!("blk.{i}.{s}.weight");
            let sliding = (i + 1) % window_type > 0;
            layers.push(Layer {
                wq: ld.linear(&n("attn_q"))?,
                wk: ld.linear(&n("attn_k"))?,
                wv: ld.linear(&n("attn_v"))?,
                wo: ld.linear(&n("attn_output"))?,
                q_norm: ld.norm(&n("attn_q_norm"), eps)?,
                k_norm: ld.norm(&n("attn_k_norm"), eps)?,
                attn_norm: ld.norm(&n("attn_norm"), eps)?,
                post_attn_norm: ld.norm(&n("post_attention_norm"), eps)?,
                ffn_norm: ld.norm(&n("ffn_norm"), eps)?,
                post_ffn_norm: ld.norm(&n("post_ffw_norm"), eps)?,
                mlp: Mlp {
                    gate: ld.linear(&n("ffn_gate"))?,
                    up: ld.linear(&n("ffn_up"))?,
                    down: ld.linear(&n("ffn_down"))?,
                },
                n_head,
                n_kv_head,
                head_dim,
                sliding_window: sliding.then_some(window),
                rope: if sliding { rope_l.clone() } else { rope_g.clone() },
                kv_cache: None,
            });
        }
        Ok(Self {
            output,
            embed_scale: (n_embd as f64).sqrt(),
            layers,
            norm,
            gates: vec![1.0; n_layer],
        })
    }

    pub fn num_layers(&self) -> usize {
        self.layers.len()
    }

    pub fn gates(&self) -> &[f32] {
        &self.gates
    }

    /// Set every layer's gate and clear the KV cache (cached keys/values were
    /// computed under the old gates and would mix two models).
    pub fn set_gates(&mut self, gates: &[f32]) -> Result<()> {
        if gates.len() != self.layers.len() {
            candle_core::bail!("need {} gates, got {}", self.layers.len(), gates.len());
        }
        if let Some(g) = gates.iter().find(|g| !(G_MIN..=G_MAX).contains(*g)) {
            candle_core::bail!("gate {g} outside [{G_MIN}, {G_MAX}]");
        }
        self.gates = gates.to_vec();
        self.clear_kv_cache();
        Ok(())
    }

    pub fn clear_kv_cache(&mut self) {
        for l in self.layers.iter_mut() {
            l.kv_cache = None;
        }
    }

    /// Run `ids` (shape [1, seq]) starting at position `pos`; returns the logits
    /// of the last position as a [vocab] f32 tensor.
    pub fn forward(&mut self, ids: &Tensor, pos: usize) -> Result<Tensor> {
        let (_b, seq_len) = ids.dims2()?;
        if pos + seq_len > MAX_CTX {
            candle_core::bail!("context {} exceeds {MAX_CTX}", pos + seq_len);
        }
        let mut h = (self.output.embedding(ids)? * self.embed_scale)?;
        for (layer, &g) in self.layers.iter_mut().zip(self.gates.iter()) {
            let y = layer.forward(&h, pos)?;
            h = gate(&h, y, g)?;
        }
        let x = self.norm.forward(&h.i((.., seq_len - 1, ..))?)?;
        self.output.forward(&x)?.squeeze(0)
    }
}
