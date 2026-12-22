//! Native check against the Phase 1 PyTorch fixtures.
//!
//! LOBOTOMY_GGUF       path to a GGUF (F32 for the exact-match test)
//! LOBOTOMY_TOKENIZER  path to tokenizer.json
//! LOBOTOMY_EXACT=1    require token-exact equality (set for F32)

use std::fs;
use std::path::PathBuf;

use lobotomy_core::Session;
use serde::Deserialize;

#[derive(Deserialize)]
struct Fixture {
    name: String,
    gates: Vec<f32>,
    max_new_tokens: usize,
    prompts: Vec<String>,
    input_ids: Vec<Vec<u32>>,
    output_ids: Vec<Vec<u32>>,
}

fn env(k: &str) -> String {
    std::env::var(k).unwrap_or_else(|_| panic!("set {k} (see tests/fixtures.rs)"))
}

fn fixtures() -> Vec<Fixture> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../phase1/fixtures");
    let mut v: Vec<Fixture> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| serde_json::from_slice(&fs::read(e.unwrap().path()).unwrap()).unwrap())
        .collect();
    v.sort_by(|a, b| a.name.cmp(&b.name));
    assert_eq!(v.len(), 6, "expected 6 fixtures in {dir:?}");
    v
}

fn session(max_new: usize) -> Session {
    let mut f = fs::File::open(env("LOBOTOMY_GGUF")).unwrap();
    let tok = fs::read(env("LOBOTOMY_TOKENIZER")).unwrap();
    Session::new(&mut f, &tok, max_new).unwrap()
}

/// Index of the first differing token, or None if equal.
fn first_diff(a: &[u32], b: &[u32]) -> Option<usize> {
    (0..a.len().max(b.len())).find(|&i| a.get(i) != b.get(i))
}

#[test]
fn matches_pytorch_fixtures() {
    let fx = fixtures();
    let exact = std::env::var("LOBOTOMY_EXACT").is_ok_and(|v| v == "1");
    let mut s = session(fx[0].max_new_tokens);
    assert_eq!(s.num_layers(), 18);
    let (mut total, mut same, mut report) = (0, 0, Vec::new());
    for f in &fx {
        s.set_gates(&f.gates).unwrap();
        for (j, prompt) in f.prompts.iter().enumerate() {
            assert_eq!(s.encode_prompt(prompt).unwrap(), f.input_ids[j], "chat template, prompt {j}");
            s.start(prompt).unwrap();
            while s.next_token().unwrap().is_some() {}
            total += 1;
            match first_diff(s.generated(), &f.output_ids[j]) {
                None => same += 1,
                Some(i) => report.push(format!("{} prompt {j}: first diff at token {i}", f.name)),
            }
        }
    }
    println!("identical: {same}/{total}");
    for r in &report {
        println!("  {r}");
    }
    if exact {
        assert!(report.is_empty(), "{} of {total} runs differ", report.len());
    }
}
