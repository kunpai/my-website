//! tokmem <tokenizer.json>: load only the tokenizer (run under /usr/bin/time -l for peak RSS)
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let t = tokenizers::Tokenizer::from_bytes(std::fs::read(&a[1]).unwrap()).unwrap();
    println!("vocab {}", t.get_vocab_size(true));
}
