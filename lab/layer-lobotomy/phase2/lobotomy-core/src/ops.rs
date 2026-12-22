//! Platform-independent float ops: every sum has a fixed order in the source
//! and transcendentals come from the pure-Rust `libm` crate, so wasm32 and
//! native produce identical bits. (Candle's versions call the platform libm
//! and per-architecture SIMD reductions.)

/// candle's tanh-GELU formula, with libm's tanhf.
pub fn gelu_tanh(xs: &mut [f32]) {
    const SQRT_TWO_OVER_PI: f32 = 0.797_884_6;
    for v in xs.iter_mut() {
        let x = *v;
        *v = 0.5 * x * (1.0 + libm::tanhf(SQRT_TWO_OVER_PI * x * (1.0 + 0.044715 * x * x)));
    }
}

/// In-place softmax: max, exp(x - max), sequential sum, divide (candle's order).
pub fn softmax(xs: &mut [f32]) {
    let max = xs.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let mut sum = 0f32;
    for v in xs.iter_mut() {
        *v = libm::expf(*v - max);
        sum += *v;
    }
    for v in xs.iter_mut() {
        *v /= sum;
    }
}

/// Sequential dot product.
#[inline]
pub fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut s = 0f32;
    for (x, y) in a.iter().zip(b) {
        s += x * y;
    }
    s
}

/// Rotary tables (sin, cos) of shape [positions, head_dim / 2], row-major.
pub fn rope_tables(head_dim: usize, freq: f32, positions: usize) -> (Vec<f32>, Vec<f32>) {
    let theta: Vec<f32> = (0..head_dim)
        .step_by(2)
        .map(|i| 1f32 / libm::powf(freq, i as f32 / head_dim as f32))
        .collect();
    let mut sin = Vec::with_capacity(positions * theta.len());
    let mut cos = Vec::with_capacity(positions * theta.len());
    for p in 0..positions {
        for &t in &theta {
            let a = p as f32 * t;
            sin.push(libm::sinf(a));
            cos.push(libm::cosf(a));
        }
    }
    (sin, cos)
}

/// Shapes for [`attention`].
pub struct AttnShape {
    pub n_head: usize,
    pub n_kv_head: usize,
    pub head_dim: usize,
    pub seq: usize,   // new query positions
    pub total: usize, // cached + new key positions
    pub pos: usize,   // absolute position of the first query
    pub window: Option<usize>,
}

/// Causal (optionally sliding-window) attention.
/// q: [n_head, seq, d]; k, v: [n_kv_head, total, d]; returns [seq, n_head * d].
pub fn attention(q: &[f32], k: &[f32], v: &[f32], s: &AttnShape) -> Vec<f32> {
    let d = s.head_dim;
    let rep = s.n_head / s.n_kv_head;
    let scale = 1f32 / (d as f32).sqrt();
    let mut out = vec![0f32; s.seq * s.n_head * d];
    let mut w = vec![0f32; s.total];
    for h in 0..s.n_head {
        let kv = h / rep;
        let kh = &k[kv * s.total * d..(kv + 1) * s.total * d];
        let vh = &v[kv * s.total * d..(kv + 1) * s.total * d];
        for i in 0..s.seq {
            let qi = &q[(h * s.seq + i) * d..(h * s.seq + i + 1) * d];
            let abs_i = s.pos + i;
            for (j, wj) in w.iter_mut().enumerate() {
                let visible = j <= abs_i && s.window.is_none_or(|win| j + win >= abs_i);
                *wj = if visible { dot(qi, &kh[j * d..(j + 1) * d]) * scale } else { f32::NEG_INFINITY };
            }
            softmax(&mut w);
            let o = &mut out[(i * s.n_head + h) * d..(i * s.n_head + h + 1) * d];
            for (j, &wj) in w.iter().enumerate() {
                let vj = &vh[j * d..(j + 1) * d];
                for (oc, vc) in o.iter_mut().zip(vj) {
                    *oc += wj * vc;
                }
            }
        }
    }
    out
}
