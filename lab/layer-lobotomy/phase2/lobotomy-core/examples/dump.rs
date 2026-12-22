//! dump <model.gguf> <tokenizer.json> <fixtures_dir> -> JSON {fixture: [[ids per prompt]]} on stdout
use std::collections::BTreeMap;

use lobotomy_core::Session;

fn main() -> anyhow::Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let mut s = Session::new(&mut std::fs::File::open(&a[1])?, &std::fs::read(&a[2])?, 40)?;
    let mut out: BTreeMap<String, Vec<Vec<u32>>> = BTreeMap::new();
    for e in std::fs::read_dir(&a[3])? {
        let fx: serde_json::Value = serde_json::from_slice(&std::fs::read(e?.path())?)?;
        let gates: Vec<f32> = serde_json::from_value(fx["gates"].clone())?;
        s.set_gates(&gates)?;
        let mut runs = Vec::new();
        for ids in fx["input_ids"].as_array().unwrap() {
            let ids: Vec<u32> = serde_json::from_value(ids.clone())?;
            s.start_ids(&ids)?;
            while s.next_token()?.is_some() {}
            runs.push(s.generated().to_vec());
        }
        out.insert(fx["name"].as_str().unwrap().to_string(), runs);
    }
    println!("{}", serde_json::to_string(&out)?);
    Ok(())
}
