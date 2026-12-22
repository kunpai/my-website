//! gen <model.gguf> <tokenizer.json> <fixture.json> [max_new]
//! Prints the decoded output for each fixture prompt, plus native tokens/sec.
use std::time::Instant;

use lobotomy_core::Session;

fn main() -> anyhow::Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let fx: serde_json::Value = serde_json::from_slice(&std::fs::read(&a[3])?)?;
    let max_new = a.get(4).map(|s| s.parse()).transpose()?.unwrap_or(40);
    let t0 = Instant::now();
    let mut s = Session::new(&mut std::fs::File::open(&a[1])?, &std::fs::read(&a[2])?, max_new)?;
    eprintln!("load {:.2}s", t0.elapsed().as_secs_f64());
    let gates: Vec<f32> = serde_json::from_value(fx["gates"].clone())?;
    s.set_gates(&gates)?;
    let (mut toks, mut secs) = (0usize, 0f64);
    for p in fx["prompts"].as_array().unwrap() {
        s.start(p.as_str().unwrap())?;
        let t = Instant::now();
        let mut out = String::new();
        while let Some(piece) = s.next_text()? {
            out.push_str(&piece);
        }
        secs += t.elapsed().as_secs_f64();
        toks += s.generated().len();
        println!("{out:?}");
    }
    eprintln!("decode {:.1} tok/s", toks as f64 / secs);
    Ok(())
}
