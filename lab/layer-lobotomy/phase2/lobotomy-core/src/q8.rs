//! Q8_0 weights x f32 activations, with a summation order fixed in the source.
//!
//! Why not candle's QMatMul: on aarch64 it takes a repacked kernel, on wasm32
//! the generic Q8_0 x Q8_0 path (activations quantized to int8 too). The two
//! disagree by up to ~3 logits, so the browser could never match native Rust.
//! Here activations stay f32 and every sum has an explicit order (8 lanes per
//! 32-element block, pairwise lane reduction, blocks in sequence). Rust does
//! not reassociate float math, so native and wasm produce identical bits.

use candle_core::quantized::{GgmlDType, QTensor};
use candle_core::{Result, Tensor};
use half::f16;

const QK: usize = 32;
const BLOCK_BYTES: usize = 2 + QK; // f16 scale + 32 x i8

#[derive(Debug, Clone)]
pub struct Q8Matrix {
    raw: std::sync::Arc<Vec<u8>>, // GGUF block layout, rows contiguous
    rows: usize,
    cols: usize,
}

impl Q8Matrix {
    /// Wrap a Q8_0 [rows, cols] tensor; None for any other dtype.
    pub fn from_qtensor(t: &QTensor) -> Result<Option<Self>> {
        if t.dtype() != GgmlDType::Q8_0 {
            return Ok(None);
        }
        let (rows, cols) = t.shape().dims2()?;
        if cols % QK != 0 {
            candle_core::bail!("Q8_0 cols {cols} not a multiple of {QK}");
        }
        let raw = t.data()?.into_owned();
        debug_assert_eq!(raw.len(), rows * cols / QK * BLOCK_BYTES);
        Ok(Some(Self { raw: std::sync::Arc::new(raw), rows, cols }))
    }

    /// Read a Q8_0 [rows, cols] matrix's raw blocks starting at byte `start`.
    pub fn read<R: std::io::Read + std::io::Seek>(r: &mut R, start: u64, rows: usize, cols: usize) -> Result<Self> {
        if cols % QK != 0 {
            candle_core::bail!("Q8_0 cols {cols} not a multiple of {QK}");
        }
        let mut raw = vec![0u8; rows * cols / QK * BLOCK_BYTES];
        r.seek(std::io::SeekFrom::Start(start))?;
        r.read_exact(&mut raw)?;
        Ok(Self { raw: std::sync::Arc::new(raw), rows, cols })
    }

    pub fn rows(&self) -> usize {
        self.rows
    }

    fn row(&self, r: usize) -> &[u8] {
        let n = self.cols / QK * BLOCK_BYTES;
        &self.raw[r * n..(r + 1) * n]
    }

    /// Dot product of weight row `r` with `x` (len = cols).
    #[inline]
    pub fn dot(&self, r: usize, x: &[f32]) -> f32 {
        dot_row(self.row(r), x)
    }

    /// Dequantize row `r` (used for the tied token-embedding lookup).
    pub fn row_f32(&self, r: usize, out: &mut [f32]) {
        for (blk, o) in self.row(r).chunks_exact(BLOCK_BYTES).zip(out.chunks_exact_mut(QK)) {
            let d = f16::from_le_bytes([blk[0], blk[1]]).to_f32();
            for i in 0..QK {
                o[i] = (blk[2 + i] as i8) as f32 * d;
            }
        }
    }

    /// xs: [.., cols] -> [.., rows]
    pub fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let dims = xs.dims().to_vec();
        let k = *dims.last().unwrap();
        if k != self.cols {
            candle_core::bail!("q8 matmul: input has {k} cols, weight has {}", self.cols);
        }
        let x = xs.flatten_all()?.to_vec1::<f32>()?;
        let m = x.len() / k;
        let mut out = vec![0f32; m * self.rows];
        for (xi, oi) in x.chunks_exact(k).zip(out.chunks_exact_mut(self.rows)) {
            for (r, o) in oi.iter_mut().enumerate() {
                *o = self.dot(r, xi);
            }
        }
        let mut od = dims;
        *od.last_mut().unwrap() = self.rows;
        Tensor::from_vec(out, od, xs.device())
    }

    /// ids: u32 [..] -> [.., cols]
    pub fn embedding(&self, ids: &Tensor) -> Result<Tensor> {
        let idv = ids.flatten_all()?.to_vec1::<u32>()?;
        let mut out = vec![0f32; idv.len() * self.cols];
        for (&id, o) in idv.iter().zip(out.chunks_exact_mut(self.cols)) {
            self.row_f32(id as usize, o);
        }
        let mut od = ids.dims().to_vec();
        od.push(self.cols);
        Tensor::from_vec(out, od, ids.device())
    }
}

/// Reference order: per 32-block, lane `i % 8` accumulates `q[i] * x[i]`
/// (multiply, then add; no FMA), lanes reduce pairwise, blocks add in sequence.
#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
#[inline]
fn dot_row(row: &[u8], x: &[f32]) -> f32 {
    let mut acc = 0f32;
    for (blk, xb) in row.chunks_exact(BLOCK_BYTES).zip(x.chunks_exact(QK)) {
        let d = f16::from_le_bytes([blk[0], blk[1]]).to_f32();
        let q = &blk[2..];
        let mut lanes = [0f32; 8];
        for i in 0..QK {
            lanes[i % 8] += (q[i] as i8) as f32 * xb[i];
        }
        let s = ((lanes[0] + lanes[1]) + (lanes[2] + lanes[3]))
            + ((lanes[4] + lanes[5]) + (lanes[6] + lanes[7]));
        acc += d * s;
    }
    acc
}

/// Same arithmetic as the reference, in two f32x4 registers (lanes 0-3, 4-7).
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline]
fn dot_row(row: &[u8], x: &[f32]) -> f32 {
    use core::arch::wasm32::*;
    let mut acc = 0f32;
    for (blk, xb) in row.chunks_exact(BLOCK_BYTES).zip(x.chunks_exact(QK)) {
        let d = f16::from_le_bytes([blk[0], blk[1]]).to_f32();
        let (mut lo, mut hi) = (f32x4_splat(0.0), f32x4_splat(0.0));
        unsafe {
            let qp = blk.as_ptr().add(2);
            let xp = xb.as_ptr();
            for j in 0..4 {
                // 8 int8 -> i16x8 -> two i32x4 -> two f32x4 (exact conversions)
                let q16 = i16x8_load_extend_i8x8(qp.add(8 * j) as *const i8);
                let qlo = f32x4_convert_i32x4(i32x4_extend_low_i16x8(q16));
                let qhi = f32x4_convert_i32x4(i32x4_extend_high_i16x8(q16));
                let xlo = v128_load(xp.add(8 * j) as *const v128);
                let xhi = v128_load(xp.add(8 * j + 4) as *const v128);
                lo = f32x4_add(lo, f32x4_mul(qlo, xlo));
                hi = f32x4_add(hi, f32x4_mul(qhi, xhi));
            }
        }
        let l = |v: v128, i: usize| match i {
            0 => f32x4_extract_lane::<0>(v),
            1 => f32x4_extract_lane::<1>(v),
            2 => f32x4_extract_lane::<2>(v),
            _ => f32x4_extract_lane::<3>(v),
        };
        let s = ((l(lo, 0) + l(lo, 1)) + (l(lo, 2) + l(lo, 3)))
            + ((l(hi, 0) + l(hi, 1)) + (l(hi, 2) + l(hi, 3)));
        acc += d * s;
    }
    acc
}
