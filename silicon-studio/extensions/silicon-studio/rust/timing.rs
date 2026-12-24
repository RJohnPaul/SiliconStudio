// Shared scratch space for a synchronous call in one extension host.
// Build from this directory's parent with scripts/build-timing.sh.
use core::ptr::addr_of_mut;


const LIMIT: usize = 262144;
static mut VALUES: [f64; LIMIT] = [0.; LIMIT];
static mut COUNTS: [u32; 64] = [0; 64];
static mut HIGH: f64 = 0.;

#[no_mangle]
pub extern "C" fn input() -> *mut f64 { addr_of_mut!(VALUES).cast() }

#[no_mangle]
pub extern "C" fn maximum() -> f64 { unsafe { HIGH } }

#[no_mangle]
pub extern "C" fn range(len: usize) -> f64 {
    let (mut min, mut max) = (f64::INFINITY, f64::NEG_INFINITY);
    for &v in unsafe { &VALUES[..len] } {
        if v.is_finite() {
            if v < min { min = v; }
            if v > max { max = v; }
        }
    }
    unsafe { HIGH = max; }
    min
}

#[no_mangle]
pub extern "C" fn histogram(len: usize, step: f64, first: f64, bins: usize) -> *mut u32 {
    let counts = unsafe { &mut COUNTS[..bins] };
    counts.fill(0);
    for &v in unsafe { &VALUES[..len] } {
        if v.is_finite() {
            let idx = ((v / step + 1e-9).floor() - first) as usize;
            counts[idx.min(bins - 1)] += 1;
        }
    }
    counts.as_mut_ptr()
}
