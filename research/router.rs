// Learned branch only. The host handles explicit overrides and length limits.
use std::{collections::HashSet, io::{self, BufRead}};
include!("weights.rs");
fn classify(line: &str) -> usize {
    let lower = line.to_lowercase();
    let words = lower.split(|c: char| !c.is_ascii_alphanumeric())
        .map(|s| s.trim_start_matches(|c: char| c.is_ascii_digit()))
        .filter(|s| !s.is_empty());
    let mut previous = "";
    let mut seen = HashSet::new();
    let mut scores = [0.0_f64; 8];
    for word in words {
        for key in [word.to_owned(), format!("{previous} {word}")] {
            if let Some((index, weights)) = lookup(&key) {
                if seen.insert(index) {
                    for i in 0..8 { scores[i] += weights[i]; }
                }
            }
        }
        previous = word;
    }
    let best = scores.iter().enumerate().max_by(|a,b| a.1.total_cmp(b.1)).unwrap().0;
    if 1.0/scores.iter().map(|s| (s-scores[best]).exp()).sum::<f64>() >= 0.55 {best} else {7}
}
fn main() {
    for line in io::stdin().lock().lines() { println!("{}", classify(&line.unwrap())); }
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub static mut INPUT: [u8; 2400] = [0; 2400];

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub fn route(len: usize) -> usize {
    if len > 2400 {return 7;}
    let bytes = unsafe { std::slice::from_raw_parts(std::ptr::addr_of!(INPUT).cast::<u8>(), len) };
    std::str::from_utf8(bytes).map_or(7, classify)
}
