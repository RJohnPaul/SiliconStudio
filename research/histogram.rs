// Prototype for the Timing tab. Inputs are nonempty finite endpoint samples in ns.
use std::{hint::black_box, io::{self, Read}, time::Instant};

fn nice(raw: f64) -> f64 {
    let p = 10_f64.powi(raw.log10().floor() as i32);
    let m = raw / p;
    p * if m <= 1. { 1. } else if m <= 2. { 2. } else if m <= 5. { 5. } else { 10. }
}
fn clean(v: f64) -> f64 {
    if v == 0. { return 0.; }
    let s = 10_f64.powi(11 - v.abs().log10().floor() as i32);
    (v * s).round() / s
}

type Bin = (f64, f64, usize, &'static str);
struct Chart {
    bins: Vec<Bin>,
    ticks: Vec<f64>,
    step: f64,
    counts: Vec<usize>,
}
fn chart(values: &[f64]) -> Chart {
    let (mut min, mut max) = (f64::INFINITY, f64::NEG_INFINITY);
    for &v in values { min = min.min(v); max = max.max(v); }
    if max-min < 1e-9 {
        let pad = (min.abs()*0.05).max(0.005);
        min -= pad;
        max += pad;
    }
    let step = nice((max-min)/32.);
    let index = |v: f64| (v/step+1e-9).floor() as isize;
    let first = index(min);
    let mut bins: Vec<Bin> = (first..=index(max)).map(|i| {
        let lo = clean(i as f64 * step);
        let hi = clean((i+1) as f64 * step);
        (lo,hi,0,if hi <= 0. {"bad"} else if lo < 1. {"warn"} else {"ok"})
    }).collect();
    for &v in values { bins[(index(v)-first) as usize].2 += 1; }
    let (lo, hi) = (bins[0].0,bins.last().unwrap().1);
    let stride = nice((hi-lo)/10.);
    let mut ticks = vec![];
    let mut t = (lo/stride-1e-9).ceil();
    while t * stride <= hi+1e-9 { ticks.push(clean(t*stride)); t+=1.; }
    let most = bins.iter().map(|b|b.2).max().unwrap();
    let interval = nice(most as f64/3.).max(1.) as usize;
    let counts = (0..=most.div_ceil(interval)).map(|i|i*interval).collect();
    Chart { bins, ticks, step, counts }
}
fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    let values: Vec<f64> = input.split_whitespace().map(|x|x.parse().unwrap()).collect();
    let repetitions: usize = std::env::args().nth(1).unwrap().parse().unwrap();
    let c = chart(&values);
    let mut samples = vec![];
    for round in 0..24 {
        let start = Instant::now();
        for _ in 0..repetitions { black_box(chart(black_box(&values))); }
        if round >= 3 { samples.push(start.elapsed().as_secs_f64()*1e6/repetitions as f64); }
    }
    let bins: Vec<_> = c.bins.iter().map(|(l,h,n,s)|format!("[{l},{h},{n},\"{s}\"]")).collect();
    println!("[[{}],{:?},{},{:?},{:?}]", bins.join(","),c.ticks,c.step,c.counts,samples);
}
