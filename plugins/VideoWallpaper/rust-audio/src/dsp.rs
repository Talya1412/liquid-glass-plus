#![allow(dead_code)]

use std::f32::consts::PI;
use std::sync::{Arc, Mutex};

pub const FFT_SIZE: usize = 1024;
pub const BANDS: usize = 64;
pub const SAMPLE_CHANNELS: usize = 2;

pub struct SpectrumShared {
    pub bands: [f32; BANDS * SAMPLE_CHANNELS],
    pub peak: f32,
    pub bass: f32,
    pub mid: f32,
    pub treble: f32,
    pub beat: f32,
    pub rms: f32,
    pub device_gen: u64,
    pub active_audio: bool,
}

impl SpectrumShared {
    pub fn new() -> Self {
        Self {
            bands: [0.0; BANDS * SAMPLE_CHANNELS],
            peak: 0.0,
            bass: 0.0,
            mid: 0.0,
            treble: 0.0,
            beat: 0.0,
            rms: 0.0,
            device_gen: 0,
            active_audio: false,
        }
    }
}

struct FftPlan {
    bit_rev: [usize; FFT_SIZE],
    stage_cos: [f32; 10],
    stage_sin: [f32; 10],
}

impl FftPlan {
    fn new() -> Self {
        let mut bit_rev = [0usize; FFT_SIZE];
        let mut j = 0usize;
        for i in 1..FFT_SIZE {
            let mut bit = FFT_SIZE >> 1;
            while (j & bit) != 0 {
                j ^= bit;
                bit >>= 1;
            }
            j ^= bit;
            bit_rev[i] = j;
        }
        let mut stage_cos = [0.0f32; 10];
        let mut stage_sin = [0.0f32; 10];
        for s in 0..10 {
            let len = 1usize << (s + 1);
            let angle = -2.0 * PI / (len as f32);
            stage_cos[s] = angle.cos();
            stage_sin[s] = angle.sin();
        }
        Self {
            bit_rev,
            stage_cos,
            stage_sin,
        }
    }
}

struct BandPlan {
    sample_rate: u32,
    bins: [(usize, usize, f32); BANDS],
}

impl BandPlan {
    fn new(sample_rate: u32) -> Self {
        let nyquist = (sample_rate as f32) * 0.5;
        let bin_hz = (sample_rate as f32) / (FFT_SIZE as f32);
        let min_hz = 28.0f32;
        let max_hz = nyquist.min(16500.0f32).max(1200.0);
        let ratio = (max_hz / min_hz).ln();
        let max_bin = (FFT_SIZE / 2) - 1;
        let norm_scale = 1.0f32 / (FFT_SIZE as f32 * 0.25);

        let mut bins = [(1usize, 1usize, 0.0f32); BANDS];
        for b in 0..BANDS {
            let f0 = min_hz * (ratio * (b as f32) / (BANDS as f32)).exp();
            let f1 = min_hz * (ratio * ((b + 1) as f32) / (BANDS as f32)).exp();
            let b0 = ((f0 / bin_hz).floor() as usize).clamp(1, max_bin);
            let b1 = ((f1 / bin_hz).ceil() as usize).clamp(b0, max_bin);
            let count = (b1 - b0 + 1) as f32;
            let tilt = 1.0 + (b as f32 / BANDS as f32) * 1.4;
            bins[b] = (b0, b1, (tilt * norm_scale) / count);
        }
        Self { sample_rate, bins }
    }
}

fn fft_in_place(plan: &FftPlan, re: &mut [f32; FFT_SIZE], im: &mut [f32; FFT_SIZE]) {
    for i in 1..FFT_SIZE {
        let j = plan.bit_rev[i];
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }

    for s in 0..10 {
        let len = 1usize << (s + 1);
        let half = len >> 1;
        let wlen_r = plan.stage_cos[s];
        let wlen_i = plan.stage_sin[s];
        let mut i = 0usize;
        while i < FFT_SIZE {
            let mut wr = 1.0f32;
            let mut wi = 0.0f32;
            for k in 0..half {
                let u_r = re[i + k];
                let u_i = im[i + k];
                let v_r = re[i + k + half] * wr - im[i + k + half] * wi;
                let v_i = re[i + k + half] * wi + im[i + k + half] * wr;
                re[i + k] = u_r + v_r;
                im[i + k] = u_i + v_i;
                re[i + k + half] = u_r - v_r;
                im[i + k + half] = u_i - v_i;
                let next_wr = wr * wlen_r - wi * wlen_i;
                wi = wr * wlen_i + wi * wlen_r;
                wr = next_wr;
            }
            i += len;
        }
    }
}

fn compute_bands(
    plan: &FftPlan,
    band_plan: &BandPlan,
    ring: &[f32; FFT_SIZE],
    ring_pos: usize,
    hann: &[f32; FFT_SIZE],
    out: &mut [f32; BANDS],
    re: &mut [f32; FFT_SIZE],
    im: &mut [f32; FFT_SIZE],
) {
    let first_len = FFT_SIZE - ring_pos;
    for i in 0..first_len {
        re[i] = ring[ring_pos + i] * hann[i];
    }
    for i in 0..ring_pos {
        re[first_len + i] = ring[i] * hann[first_len + i];
    }
    im.fill(0.0);
    fft_in_place(plan, re, im);

    let inv_ln29 = 1.0f32 / 29.0f32.ln();
    for b in 0..BANDS {
        let (b0, b1, weight) = band_plan.bins[b];
        let mut mag_sum = 0.0f32;
        for k in b0..=b1 {
            mag_sum += (re[k] * re[k] + im[k] * im[k]).sqrt();
        }
        let tilted = mag_sum * weight;
        out[b] = ((1.0 + tilted * 28.0).ln() * inv_ln29).clamp(0.0, 1.0);
    }
}

pub struct DspPipeline {
    fft_plan: FftPlan,
    band_plan: Option<BandPlan>,
    hann: [f32; FFT_SIZE],
    ring_l: [f32; FFT_SIZE],
    ring_r: [f32; FFT_SIZE],
    ring_pos: usize,
    smooth_l: [f32; BANDS],
    smooth_r: [f32; BANDS],
    cur_l: [f32; BANDS],
    cur_r: [f32; BANDS],
    fft_re: [f32; FFT_SIZE],
    fft_im: [f32; FFT_SIZE],
    prev_energy: f32,
    avg_flux: f32,
    beat_env: f32,
    samples_since_fft: usize,
    fft_hop: usize,
}

impl DspPipeline {
    pub fn new(fft_hop: usize) -> Self {
        let mut hann = [0.0f32; FFT_SIZE];
        for (i, slot) in hann.iter_mut().enumerate() {
            *slot = 0.5 * (1.0 - (2.0 * PI * (i as f32) / ((FFT_SIZE - 1) as f32)).cos());
        }
        Self {
            fft_plan: FftPlan::new(),
            band_plan: None,
            hann,
            ring_l: [0.0; FFT_SIZE],
            ring_r: [0.0; FFT_SIZE],
            ring_pos: 0,
            smooth_l: [0.0; BANDS],
            smooth_r: [0.0; BANDS],
            cur_l: [0.0; BANDS],
            cur_r: [0.0; BANDS],
            fft_re: [0.0; FFT_SIZE],
            fft_im: [0.0; FFT_SIZE],
            prev_energy: 0.0,
            avg_flux: 0.0,
            beat_env: 0.0,
            samples_since_fft: 0,
            fft_hop: fft_hop.max(1),
        }
    }

    pub fn set_sample_rate(&mut self, sample_rate: u32) {
        let needs_rebuild = match self.band_plan.as_ref() {
            Some(bp) => bp.sample_rate != sample_rate,
            None => true,
        };
        if needs_rebuild {
            self.band_plan = Some(BandPlan::new(sample_rate.max(8000)));
        }
    }

    pub fn reset_stream(&mut self) {
        self.prev_energy = 0.0;
        self.avg_flux = 0.0;
        self.beat_env = 0.0;
        self.samples_since_fft = 0;
    }

    pub fn clear_rings(&mut self) {
        self.ring_l.fill(0.0);
        self.ring_r.fill(0.0);
        self.ring_pos = 0;
    }

    #[inline]
    pub fn push_frame(&mut self, l: f32, r: f32) {
        self.ring_l[self.ring_pos] = l;
        self.ring_r[self.ring_pos] = r;
        self.ring_pos = (self.ring_pos + 1) & (FFT_SIZE - 1);
    }

    #[inline]
    pub fn advance_samples(&mut self, frames: usize) {
        self.samples_since_fft = self.samples_since_fft.saturating_add(frames);
    }

    pub fn flush(&mut self, shared: &Arc<Mutex<SpectrumShared>>, got_new: bool) {
        let run_fft = got_new && self.samples_since_fft >= self.fft_hop;
        if run_fft {
            self.samples_since_fft %= self.fft_hop;
            if let Some(bp) = self.band_plan.as_ref() {
                compute_bands(
                    &self.fft_plan,
                    bp,
                    &self.ring_l,
                    self.ring_pos,
                    &self.hann,
                    &mut self.cur_l,
                    &mut self.fft_re,
                    &mut self.fft_im,
                );
                compute_bands(
                    &self.fft_plan,
                    bp,
                    &self.ring_r,
                    self.ring_pos,
                    &self.hann,
                    &mut self.cur_r,
                    &mut self.fft_re,
                    &mut self.fft_im,
                );
            }
        }

        let mut peak = 0.0f32;
        let mut sum_sq = 0.0f32;
        let mut bass_sum = 0.0f32;
        let mut mid_sum = 0.0f32;
        let mut treble_sum = 0.0f32;

        for b in 0..BANDS {
            if run_fft {
                let tl = self.cur_l[b];
                let tr = self.cur_r[b];
                self.smooth_l[b] = if tl > self.smooth_l[b] {
                    self.smooth_l[b] * 0.35 + tl * 0.65
                } else {
                    self.smooth_l[b] * 0.84 + tl * 0.16
                };
                self.smooth_r[b] = if tr > self.smooth_r[b] {
                    self.smooth_r[b] * 0.35 + tr * 0.65
                } else {
                    self.smooth_r[b] * 0.84 + tr * 0.16
                };
            }
            let avg_b = 0.5 * (self.smooth_l[b] + self.smooth_r[b]);
            sum_sq += avg_b * avg_b;
            if b < 10 {
                bass_sum += avg_b;
            } else if b < 34 {
                mid_sum += avg_b;
            } else {
                treble_sum += avg_b;
            }
            if self.smooth_l[b] > peak {
                peak = self.smooth_l[b];
            }
            if self.smooth_r[b] > peak {
                peak = self.smooth_r[b];
            }
        }

        let bass = (bass_sum / 10.0).min(1.0);
        let mid = (mid_sum / 24.0).min(1.0);
        let treble = (treble_sum / 30.0).min(1.0);
        let rms = (sum_sq / (BANDS as f32)).sqrt().min(1.0);
        if run_fft {
            let low_energy = bass * 0.72 + mid * 0.28;
            let flux = (low_energy - self.prev_energy).max(0.0);
            self.prev_energy = low_energy;
            self.avg_flux = self.avg_flux * 0.90 + flux * 0.10;
            let onset = if flux > (self.avg_flux * 1.45 + 0.012) {
                ((flux - self.avg_flux) * 6.0).min(1.0)
            } else {
                0.0
            };
            self.beat_env = if onset > self.beat_env {
                onset
            } else {
                self.beat_env * 0.82
            };
        }

        if let Ok(mut st) = shared.try_lock() {
            st.bands[..BANDS].copy_from_slice(&self.smooth_l);
            st.bands[BANDS..].copy_from_slice(&self.smooth_r);
            st.peak = peak;
            st.bass = bass;
            st.mid = mid;
            st.treble = treble;
            st.beat = self.beat_env;
            st.rms = rms;
            st.active_audio = peak > 0.002;
        }
    }
}
