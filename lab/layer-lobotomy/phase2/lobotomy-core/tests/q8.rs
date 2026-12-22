use candle_core::quantized::{GgmlDType, QTensor};
use candle_core::{Device, Tensor};
use lobotomy_core::q8::Q8Matrix;

fn setup() -> (QTensor, Tensor, Tensor) {
    let dev = Device::Cpu;
    let w = Tensor::randn(0f32, 1.0, (48, 64), &dev).unwrap();
    let q = QTensor::quantize(&w, GgmlDType::Q8_0).unwrap();
    let wd = q.dequantize(&dev).unwrap();
    let x = Tensor::randn(0f32, 1.0, (1, 3, 64), &dev).unwrap();
    (q, wd, x)
}

#[test]
fn matmul_matches_dequantized_reference() {
    let (q, wd, x) = setup();
    let m = Q8Matrix::from_qtensor(&q).unwrap().unwrap();
    let got = m.forward(&x).unwrap();
    let want = x.broadcast_matmul(&wd.t().unwrap()).unwrap();
    assert_eq!(got.dims(), &[1, 3, 48]);
    let err: f32 = (got - want).unwrap().abs().unwrap().max_all().unwrap().to_scalar().unwrap();
    assert!(err < 1e-4, "max err {err}");
}

#[test]
fn embedding_is_exact_dequantized_rows() {
    let (q, wd, _) = setup();
    let m = Q8Matrix::from_qtensor(&q).unwrap().unwrap();
    let ids = Tensor::new(&[[5u32, 0, 47]], &Device::Cpu).unwrap();
    let got = m.embedding(&ids).unwrap();
    let want = wd.index_select(&ids.flatten_all().unwrap(), 0).unwrap().unsqueeze(0).unwrap();
    assert_eq!(got.to_vec3::<f32>().unwrap(), want.to_vec3::<f32>().unwrap());
}

#[test]
fn other_dtypes_are_not_wrapped() {
    let w = Tensor::zeros((4, 32), candle_core::DType::F32, &Device::Cpu).unwrap();
    let q = QTensor::quantize(&w, GgmlDType::F32).unwrap();
    assert!(Q8Matrix::from_qtensor(&q).unwrap().is_none());
}

#[test]
fn read_matches_from_qtensor() {
    let (q, _, x) = setup();
    let raw = q.data().unwrap().into_owned();
    let mut cur = std::io::Cursor::new([vec![9u8; 7], raw].concat());
    let a = Q8Matrix::read(&mut cur, 7, 48, 64).unwrap();
    let b = Q8Matrix::from_qtensor(&q).unwrap().unwrap();
    let fa = a.forward(&x).unwrap().flatten_all().unwrap().to_vec1::<f32>().unwrap();
    let fb = b.forward(&x).unwrap().flatten_all().unwrap().to_vec1::<f32>().unwrap();
    assert_eq!(fa, fb);
}
