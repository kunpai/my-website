//! logits <model.gguf> <tokenizer.json> <out.f32>: prefill logits of the fixed probe prompt, raw f32 LE.
use lobotomy_core::Session;
fn main() -> anyhow::Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let mut s = Session::new(&mut std::fs::File::open(&a[1])?, &std::fs::read(&a[2])?, 40)?;
    s.start("Write a haiku about the ocean.")?;
    let l = s.logits()?.unwrap();
    std::fs::write(&a[3], l.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>())?;
    Ok(())
}
