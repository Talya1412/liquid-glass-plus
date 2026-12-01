#![allow(non_snake_case, non_camel_case_types, dead_code)]

use std::env;
use std::f32::consts::PI;
use std::ffi::c_void;
use std::io::{Cursor, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const FFT_SIZE: usize = 1024;
const BANDS: usize = 64;
const SAMPLE_CHANNELS: usize = 2;

#[repr(C)]
#[derive(Copy, Clone)]
struct GUID {
    data1: u32,
    data2: u16,
    data3: u16,
    data4: [u8; 8],
}

#[repr(C)]
struct WAVEFORMATEX {
    wFormatTag: u16,
    nChannels: u16,
    nSamplesPerSec: u32,
    nAvgBytesPerSec: u32,
    nBlockAlign: u16,
    wBitsPerSample: u16,
    cbSize: u16,
}

#[repr(C)]
struct WAVEFORMATEXTENSIBLE {
    Format: WAVEFORMATEX,
    wValidBitsPerSample: u16,
    dwChannelMask: u32,
    SubFormat: GUID,
}

const CLSID_MM_DEVICE_ENUMERATOR: GUID = GUID {
    data1: 0xBCDE_0395,
    data2: 0xE52F,
    data3: 0x467C,
    data4: [0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E],
};

const IID_IMM_DEVICE_ENUMERATOR: GUID = GUID {
    data1: 0xA956_64D2,
    data2: 0x9614,
    data3: 0x4F35,
    data4: [0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6],
};

const IID_IAUDIO_CLIENT: GUID = GUID {
    data1: 0x1CB9_AD4C,
    data2: 0xDBFA,
    data3: 0x4C32,
    data4: [0xB1, 0x78, 0xC2, 0xF5, 0x68, 0xA7, 0x03, 0xB2],
};

const IID_IAUDIO_CAPTURE_CLIENT: GUID = GUID {
    data1: 0xC8AD_BD64,
    data2: 0xE71E,
    data3: 0x48A0,
    data4: [0xA4, 0xDE, 0x18, 0x5C, 0x39, 0x5C, 0xD3, 0x17],
};

const COINIT_MULTITHREADED: u32 = 0x0;
const CLSCTX_ALL: u32 = 23;
const E_RENDER: u32 = 0;
const E_CONSOLE: u32 = 0;
const AUDCLNT_SHAREMODE_SHARED: u32 = 0;
const AUDCLNT_STREAMFLAGS_LOOPBACK: u32 = 0x0002_0000;
const AUDCLNT_STREAMFLAGS_EVENTCALLBACK: u32 = 0x0004_0000;
const AUDCLNT_BUFFERFLAGS_SILENT: u32 = 0x2;
const E_INVALIDARG_HR: i32 = -2_147_024_809;
const WAIT_OBJECT_0: u32 = 0;
const WAIT_TIMEOUT: u32 = 258;
const WAVE_FORMAT_PCM: u16 = 0x0001;
const WAVE_FORMAT_IEEE_FLOAT: u16 = 0x0003;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;

#[link(name = "user32")]
extern "system" {
    fn keybd_event(bVk: u8, bScan: u8, dwFlags: u32, dwExtraInfo: usize);
}

#[link(name = "kernel32")]
extern "system" {
    fn CreateEventW(
        lpEventAttributes: *mut c_void,
        bManualReset: i32,
        bInitialState: i32,
        lpName: *const u16,
    ) -> *mut c_void;
    fn WaitForSingleObject(hHandle: *mut c_void, dwMilliseconds: u32) -> u32;
    fn CloseHandle(hObject: *mut c_void) -> i32;
}

const VK_MEDIA_NEXT_TRACK: u8 = 0xB0;
const VK_MEDIA_PREV_TRACK: u8 = 0xB1;
const VK_MEDIA_STOP: u8 = 0xB2;
const VK_MEDIA_PLAY_PAUSE: u8 = 0xB3;
const KEYEVENTF_KEYUP: u32 = 0x0002;

fn trigger_media_key(vk: u8) {
    unsafe {
        keybd_event(vk, 0, 0, 0);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
    }
}

#[link(name = "ole32")]
extern "system" {
    fn CoInitializeEx(pvReserved: *mut c_void, dwCoInit: u32) -> i32;
    fn CoUninitialize();
    fn CoCreateInstance(
        rclsid: *const GUID,
        pUnkOuter: *mut c_void,
        dwClsContext: u32,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> i32;
    fn CoTaskMemFree(pv: *mut c_void);
}

#[repr(C)]
struct IUnknownVtbl {
    QueryInterface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> i32,
    AddRef: unsafe extern "system" fn(*mut c_void) -> u32,
    Release: unsafe extern "system" fn(*mut c_void) -> u32,
}

#[repr(C)]
struct IMMDeviceEnumeratorVtbl {
    base: IUnknownVtbl,
    EnumAudioEndpoints: unsafe extern "system" fn(*mut c_void, u32, u32, *mut *mut c_void) -> i32,
    GetDefaultAudioEndpoint:
        unsafe extern "system" fn(*mut c_void, u32, u32, *mut *mut c_void) -> i32,
}

#[repr(C)]
struct IMMDeviceVtbl {
    base: IUnknownVtbl,
    Activate: unsafe extern "system" fn(
        *mut c_void,
        *const GUID,
        u32,
        *mut c_void,
        *mut *mut c_void,
    ) -> i32,
}

#[repr(C)]
struct IAudioClientVtbl {
    base: IUnknownVtbl,
    Initialize: unsafe extern "system" fn(
        *mut c_void,
        u32,
        u32,
        i64,
        i64,
        *const WAVEFORMATEX,
        *const GUID,
    ) -> i32,
    GetBufferSize: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32,
    GetStreamLatency: unsafe extern "system" fn(*mut c_void, *mut i64) -> i32,
    GetCurrentPadding: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32,
    IsFormatSupported:
        unsafe extern "system" fn(*mut c_void, u32, *const WAVEFORMATEX, *mut *mut WAVEFORMATEX) -> i32,
    GetMixFormat: unsafe extern "system" fn(*mut c_void, *mut *mut WAVEFORMATEX) -> i32,
    GetDevicePeriod: unsafe extern "system" fn(*mut c_void, *mut i64, *mut i64) -> i32,
    Start: unsafe extern "system" fn(*mut c_void) -> i32,
    Stop: unsafe extern "system" fn(*mut c_void) -> i32,
    Reset: unsafe extern "system" fn(*mut c_void) -> i32,
    SetEventHandle: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32,
    GetService: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> i32,
}

#[repr(C)]
struct IAudioCaptureClientVtbl {
    base: IUnknownVtbl,
    GetBuffer: unsafe extern "system" fn(
        *mut c_void,
        *mut *mut u8,
        *mut u32,
        *mut u32,
        *mut u64,
        *mut u64,
    ) -> i32,
    ReleaseBuffer: unsafe extern "system" fn(*mut c_void, u32) -> i32,
    GetNextPacketSize: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32,
}

unsafe fn com_release(ptr: *mut c_void) {
    if !ptr.is_null() {
        let vtbl = *(ptr as *const *const IUnknownVtbl);
        ((*vtbl).Release)(ptr);
    }
}

#[derive(Copy, Clone)]
enum SampleFmt {
    Float32,
    Pcm16,
    Pcm24,
    Pcm32,
}

struct SpectrumShared {
    bands: [f32; BANDS * SAMPLE_CHANNELS],
    peak: f32,
    bass: f32,
    mid: f32,
    treble: f32,
    beat: f32,
    rms: f32,
    device_gen: u64,
    active_audio: bool,
}

struct ComGuard {
    device: *mut c_void,
    client: *mut c_void,
    capture: *mut c_void,
    mix_fmt: *mut WAVEFORMATEX,
}

struct EventGuard {
    handle: *mut c_void,
}

impl EventGuard {
    fn new() -> Option<Self> {
        let handle = unsafe { CreateEventW(std::ptr::null_mut(), 0, 0, std::ptr::null()) };
        if handle.is_null() {
            None
        } else {
            Some(Self { handle })
        }
    }
}

impl Drop for EventGuard {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe {
                CloseHandle(self.handle);
            }
        }
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        unsafe {
            if !self.mix_fmt.is_null() {
                CoTaskMemFree(self.mix_fmt as *mut c_void);
            }
            com_release(self.capture);
            com_release(self.client);
            com_release(self.device);
        }
    }
}

fn detect_sample_fmt(wfx: *const WAVEFORMATEX) -> Option<(u32, usize, SampleFmt)> {
    unsafe {
        let wf = &*wfx;
        let sample_rate = wf.nSamplesPerSec.max(8000);
        let channels = (wf.nChannels as usize).max(1);
        let bits = wf.wBitsPerSample;
        if wf.wFormatTag == WAVE_FORMAT_IEEE_FLOAT && bits == 32 {
            return Some((sample_rate, channels, SampleFmt::Float32));
        }
        if wf.wFormatTag == WAVE_FORMAT_PCM {
            return match bits {
                16 => Some((sample_rate, channels, SampleFmt::Pcm16)),
                24 => Some((sample_rate, channels, SampleFmt::Pcm24)),
                32 => Some((sample_rate, channels, SampleFmt::Pcm32)),
                _ => None,
            };
        }
        if wf.wFormatTag == WAVE_FORMAT_EXTENSIBLE && wf.cbSize >= 22 {
            let ext = &*(wfx as *const WAVEFORMATEXTENSIBLE);
            if ext.SubFormat.data1 == 3 && bits == 32 {
                return Some((sample_rate, channels, SampleFmt::Float32));
            }
            if ext.SubFormat.data1 == 1 {
                return match bits {
                    16 => Some((sample_rate, channels, SampleFmt::Pcm16)),
                    24 => Some((sample_rate, channels, SampleFmt::Pcm24)),
                    32 => Some((sample_rate, channels, SampleFmt::Pcm32)),
                    _ => None,
                };
            }
        }
        None
    }
}

#[inline]
fn decode_sample(ptr: *const u8, fmt: SampleFmt) -> f32 {
    unsafe {
        match fmt {
            SampleFmt::Float32 => {
                let b = [ *ptr, *ptr.add(1), *ptr.add(2), *ptr.add(3) ];
                f32::from_le_bytes(b).clamp(-1.0, 1.0)
            }
            SampleFmt::Pcm16 => {
                let v = i16::from_le_bytes([*ptr, *ptr.add(1)]);
                (v as f32) / 32768.0
            }
            SampleFmt::Pcm24 => {
                let raw = ((*ptr as i32) << 8 | (*ptr.add(1) as i32) << 16 | (*ptr.add(2) as i32) << 24) >> 8;
                (raw as f32) / 8388608.0
            }
            SampleFmt::Pcm32 => {
                let v = i32::from_le_bytes([*ptr, *ptr.add(1), *ptr.add(2), *ptr.add(3)]);
                (v as f32) / 2147483648.0
            }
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
        Self { bit_rev, stage_cos, stage_sin }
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

fn wasapi_capture_loop(
    shared: Arc<Mutex<SpectrumShared>>,
    stop_flag: Arc<AtomicBool>,
    last_poll_ms: Arc<AtomicU64>,
    fft_hop: usize,
) {
    let fft_hop = fft_hop.max(1);
    let mut hann = [0.0f32; FFT_SIZE];
    for i in 0..FFT_SIZE {
        hann[i] = 0.5 * (1.0 - (2.0 * PI * (i as f32) / ((FFT_SIZE - 1) as f32)).cos());
    }
    let fft_plan = FftPlan::new();
    let mut band_plan: Option<BandPlan> = None;

    unsafe {
        let _ = CoInitializeEx(std::ptr::null_mut(), COINIT_MULTITHREADED);
    }

    let mut ring_l = [0.0f32; FFT_SIZE];
    let mut ring_r = [0.0f32; FFT_SIZE];
    let mut ring_pos = 0usize;
    let mut smooth_l = [0.0f32; BANDS];
    let mut smooth_r = [0.0f32; BANDS];
    let mut cur_l = [0.0f32; BANDS];
    let mut cur_r = [0.0f32; BANDS];
    let mut fft_re = [0.0f32; FFT_SIZE];
    let mut fft_im = [0.0f32; FFT_SIZE];

    while !stop_flag.load(Ordering::Relaxed) {
        let now_ms = current_millis();
        let prev_poll = last_poll_ms.load(Ordering::Relaxed);
        if prev_poll != 0 && now_ms.saturating_sub(prev_poll) > 4000 {
            thread::sleep(Duration::from_millis(80));
            continue;
        }

        let mut enumerator: *mut c_void = std::ptr::null_mut();
        let hr = unsafe {
            CoCreateInstance(
                &CLSID_MM_DEVICE_ENUMERATOR,
                std::ptr::null_mut(),
                CLSCTX_ALL,
                &IID_IMM_DEVICE_ENUMERATOR,
                &mut enumerator,
            )
        };
        if hr < 0 || enumerator.is_null() {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let mut device: *mut c_void = std::ptr::null_mut();
        let hr_ep = unsafe {
            let vtbl = *(enumerator as *const *const IMMDeviceEnumeratorVtbl);
            let res = ((*vtbl).GetDefaultAudioEndpoint)(enumerator, E_RENDER, E_CONSOLE, &mut device);
            com_release(enumerator);
            res
        };
        if hr_ep < 0 || device.is_null() {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let mut guard = ComGuard {
            device,
            client: std::ptr::null_mut(),
            capture: std::ptr::null_mut(),
            mix_fmt: std::ptr::null_mut(),
        };

        let hr_act = unsafe {
            let vtbl = *(guard.device as *const *const IMMDeviceVtbl);
            ((*vtbl).Activate)(
                guard.device,
                &IID_IAUDIO_CLIENT,
                CLSCTX_ALL,
                std::ptr::null_mut(),
                &mut guard.client,
            )
        };
        if hr_act < 0 || guard.client.is_null() {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let hr_fmt = unsafe {
            let vtbl = *(guard.client as *const *const IAudioClientVtbl);
            ((*vtbl).GetMixFormat)(guard.client, &mut guard.mix_fmt)
        };
        if hr_fmt < 0 || guard.mix_fmt.is_null() {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let Some((sample_rate, channels, fmt)) = detect_sample_fmt(guard.mix_fmt) else {
            thread::sleep(Duration::from_millis(800));
            continue;
        };
        let block_align = unsafe { (*guard.mix_fmt).nBlockAlign as usize };
        let bps = unsafe { ((*guard.mix_fmt).wBitsPerSample / 8) as usize };

        let mut default_period = 0i64;
        let mut minimum_period = 0i64;
        let vtbl = unsafe { *(guard.client as *const *const IAudioClientVtbl) };
        let hr_period = unsafe {
            ((*vtbl).GetDevicePeriod)(guard.client, &mut default_period, &mut minimum_period)
        };
        let fallback_buffer_duration = if hr_period >= 0 && default_period > 0 {
            default_period
        } else {
            400_000
        };
        let Some(event) = EventGuard::new() else {
            thread::sleep(Duration::from_millis(600));
            continue;
        };

        let hr_init = unsafe {
            ((*vtbl).Initialize)(
                guard.client,
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
                0,
                0,
                guard.mix_fmt,
                std::ptr::null(),
            )
        };
        let event_driven = if hr_init >= 0 {
            let hr_event = unsafe { ((*vtbl).SetEventHandle)(guard.client, event.handle) };
            if hr_event < 0 {
                thread::sleep(Duration::from_millis(600));
                continue;
            }
            true
        } else if hr_init == E_INVALIDARG_HR {
            // Some drivers reject event callback initialization for loopback.
            // Retry with a period-sized shared buffer and poll only in this case.
            let hr_fallback = unsafe {
                ((*vtbl).Initialize)(
                    guard.client,
                    AUDCLNT_SHAREMODE_SHARED,
                    AUDCLNT_STREAMFLAGS_LOOPBACK,
                    fallback_buffer_duration,
                    0,
                    guard.mix_fmt,
                    std::ptr::null(),
                )
            };
            if hr_fallback < 0 {
                thread::sleep(Duration::from_millis(600));
                continue;
            }
            false
        } else {
            thread::sleep(Duration::from_millis(600));
            continue;
        };

        let mut actual_buffer_frames = 0u32;
        let hr_buffer = unsafe { ((*vtbl).GetBufferSize)(guard.client, &mut actual_buffer_frames) };
        if hr_buffer < 0 || actual_buffer_frames == 0 {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let hr_svc = unsafe {
            let vtbl = *(guard.client as *const *const IAudioClientVtbl);
            ((*vtbl).GetService)(guard.client, &IID_IAUDIO_CAPTURE_CLIENT, &mut guard.capture)
        };
        if hr_svc < 0 || guard.capture.is_null() {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let hr_start = unsafe {
            let vtbl = *(guard.client as *const *const IAudioClientVtbl);
            ((*vtbl).Start)(guard.client)
        };
        if hr_start < 0 {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        if band_plan.as_ref().map(|p| p.sample_rate) != Some(sample_rate) {
            band_plan = Some(BandPlan::new(sample_rate));
        }
        if let Ok(mut st) = shared.try_lock() {
            st.device_gen = st.device_gen.saturating_add(1);
        }

        let mut prev_energy = 0.0f32;
        let mut avg_flux = 0.0f32;
        let mut beat_env = 0.0f32;
        let mut samples_since_fft = 0usize;
        let mut need_reinit = false;
        while !stop_flag.load(Ordering::Relaxed) && !need_reinit {
            let now_ms_inner = current_millis();
            let last_p = last_poll_ms.load(Ordering::Relaxed);
            if last_p != 0 && now_ms_inner.saturating_sub(last_p) > 4000 {
                // Idle pause when no wallpaper is consuming spectrum
                unsafe {
                    let vtbl = *(guard.client as *const *const IAudioClientVtbl);
                    ((*vtbl).Stop)(guard.client);
                }
                break;
            }

            if event_driven {
                let wait_result = unsafe { WaitForSingleObject(event.handle, 100) };
                if wait_result != WAIT_OBJECT_0 && wait_result != WAIT_TIMEOUT {
                    break;
                }
            } else {
                thread::sleep(Duration::from_millis(9));
            }

            let mut pkt_frames: u32 = 0;
            let mut got_new = false;
            loop {
                let hr_next = unsafe {
                    let vtbl = *(guard.capture as *const *const IAudioCaptureClientVtbl);
                    ((*vtbl).GetNextPacketSize)(guard.capture, &mut pkt_frames)
                };
                if hr_next < 0 {
                    need_reinit = true;
                    break;
                }
                if pkt_frames == 0 {
                    break;
                }
                let mut data_ptr: *mut u8 = std::ptr::null_mut();
                let mut num_frames: u32 = 0;
                let mut flags: u32 = 0;
                let hr_get = unsafe {
                    let vtbl = *(guard.capture as *const *const IAudioCaptureClientVtbl);
                    ((*vtbl).GetBuffer)(
                        guard.capture,
                        &mut data_ptr,
                        &mut num_frames,
                        &mut flags,
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                    )
                };
                if hr_get < 0 {
                    need_reinit = true;
                    break;
                }

                let is_silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0 || data_ptr.is_null();
                if is_silent && (num_frames as usize) >= FFT_SIZE {
                    ring_l.fill(0.0);
                    ring_r.fill(0.0);
                    ring_pos = 0;
                } else {
                    for f in 0..(num_frames as usize) {
                        let (sl, sr) = if is_silent {
                            (0.0, 0.0)
                        } else {
                            let base = unsafe { data_ptr.add(f * block_align) };
                            let l = decode_sample(base, fmt);
                            let r = if channels >= 2 {
                                decode_sample(unsafe { base.add(bps) }, fmt)
                            } else {
                                l
                            };
                            (l, r)
                        };
                        ring_l[ring_pos] = sl;
                        ring_r[ring_pos] = sr;
                        ring_pos = (ring_pos + 1) & (FFT_SIZE - 1);
                    }
                }

                unsafe {
                    let vtbl = *(guard.capture as *const *const IAudioCaptureClientVtbl);
                    ((*vtbl).ReleaseBuffer)(guard.capture, num_frames);
                }
                samples_since_fft = samples_since_fft.saturating_add(num_frames as usize);
                got_new = true;
            }

            let run_fft = got_new && samples_since_fft >= fft_hop;
            if run_fft {
                samples_since_fft %= fft_hop;
                if let Some(bp) = band_plan.as_ref() {
                    compute_bands(
                        &fft_plan,
                        bp,
                        &ring_l,
                        ring_pos,
                        &hann,
                        &mut cur_l,
                        &mut fft_re,
                        &mut fft_im,
                    );
                    compute_bands(
                        &fft_plan,
                        bp,
                        &ring_r,
                        ring_pos,
                        &hann,
                        &mut cur_r,
                        &mut fft_re,
                        &mut fft_im,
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
                    let tl = cur_l[b];
                    let tr = cur_r[b];
                    smooth_l[b] = if tl > smooth_l[b] {
                        smooth_l[b] * 0.35 + tl * 0.65
                    } else {
                        smooth_l[b] * 0.84 + tl * 0.16
                    };
                    smooth_r[b] = if tr > smooth_r[b] {
                        smooth_r[b] * 0.35 + tr * 0.65
                    } else {
                        smooth_r[b] * 0.84 + tr * 0.16
                    };
                }
                let avg_b = 0.5 * (smooth_l[b] + smooth_r[b]);
                sum_sq += avg_b * avg_b;
                if b < 10 {
                    bass_sum += avg_b;
                } else if b < 34 {
                    mid_sum += avg_b;
                } else {
                    treble_sum += avg_b;
                }
                if smooth_l[b] > peak {
                    peak = smooth_l[b];
                }
                if smooth_r[b] > peak {
                    peak = smooth_r[b];
                }
            }

            let bass = (bass_sum / 10.0).min(1.0);
            let mid = (mid_sum / 24.0).min(1.0);
            let treble = (treble_sum / 30.0).min(1.0);
            let rms = (sum_sq / (BANDS as f32)).sqrt().min(1.0);
            if run_fft {
                let low_energy = bass * 0.72 + mid * 0.28;
                let flux = (low_energy - prev_energy).max(0.0);
                prev_energy = low_energy;
                avg_flux = avg_flux * 0.90 + flux * 0.10;
                let onset = if flux > (avg_flux * 1.45 + 0.012) {
                    ((flux - avg_flux) * 6.0).min(1.0)
                } else {
                    0.0
                };
                beat_env = if onset > beat_env { onset } else { beat_env * 0.82 };
            }

            if let Ok(mut st) = shared.try_lock() {
                st.bands[..BANDS].copy_from_slice(&smooth_l);
                st.bands[BANDS..].copy_from_slice(&smooth_r);
                st.peak = peak;
                st.bass = bass;
                st.mid = mid;
                st.treble = treble;
                st.beat = beat_env;
                st.rms = rms;
                st.active_audio = peak > 0.002;
            }

        }

        unsafe {
            let vtbl = *(guard.client as *const *const IAudioClientVtbl);
            ((*vtbl).Stop)(guard.client);
        }
    }

    unsafe {
        CoUninitialize();
    }
}

fn current_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn extract_query_param<'a>(target: &'a str, key: &str) -> Option<&'a str> {
    let q = target.split('?').nth(1)?;
    for part in q.split('&') {
        if let Some((k, v)) = part.split_once('=') {
            if k == key {
                return Some(v);
            }
        }
    }
    None
}

fn contains_ascii_ci(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    haystack.windows(needle.len()).any(|w| w.eq_ignore_ascii_case(needle))
}

fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    keep_alive: bool,
) {
    let conn = if keep_alive { "keep-alive" } else { "close" };
    let mut hdr_buf = [0u8; 384];
    let mut cur = Cursor::new(&mut hdr_buf[..]);
    let _ = write!(
        cur,
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nCache-Control: no-store\r\nConnection: {conn}\r\n\r\n",
        body.len()
    );
    let hdr_len = cur.position() as usize;
    let _ = stream.write_all(&hdr_buf[..hdr_len]);
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn handle_client(
    mut stream: TcpStream,
    token: &str,
    shared: &Arc<Mutex<SpectrumShared>>,
    last_poll_ms: &Arc<AtomicU64>,
    stop_flag: &Arc<AtomicBool>,
) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let mut buf = [0u8; 4096];

    while !stop_flag.load(Ordering::Relaxed) {
        let n = match stream.read(&mut buf) {
            Ok(n) if n > 0 => n,
            _ => return,
        };
        let req_bytes = &buf[..n];
        let req = String::from_utf8_lossy(req_bytes);
        let line = req.lines().next().unwrap_or("");
        let mut parts = line.split_whitespace();
        let method = parts.next().unwrap_or("");
        let target = parts.next().unwrap_or("/");
        let path = target.split('?').next().unwrap_or("/");
        let keep_alive = !contains_ascii_ci(req_bytes, b"connection: close");

        if method == "OPTIONS" {
            write_http_response(&mut stream, "204 No Content", "text/plain", &[], keep_alive);
            if !keep_alive {
                return;
            }
            continue;
        }

        if !token.is_empty() && extract_query_param(target, "token") != Some(token) {
            write_http_response(&mut stream, "403 Forbidden", "text/plain", b"Forbidden", false);
            return;
        }

        if path == "/health" {
            let (active, peak, bass, mid, treble, beat, rms, dev_gen) = shared
                .try_lock()
                .map(|s| (s.active_audio, s.peak, s.bass, s.mid, s.treble, s.beat, s.rms, s.device_gen))
                .unwrap_or((false, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0));
            let body = format!(
                "{{\"ok\":true,\"pid\":{},\"activeAudio\":{},\"peak\":{:.4},\"bass\":{:.4},\"mid\":{:.4},\"treble\":{:.4},\"beat\":{:.4},\"rms\":{:.4},\"deviceGen\":{}}}",
                process::id(),
                active,
                peak,
                bass,
                mid,
                treble,
                beat,
                rms,
                dev_gen
            );
            write_http_response(&mut stream, "200 OK", "application/json", body.as_bytes(), keep_alive);
        } else if path == "/media-control" {
            let action = extract_query_param(target, "action").unwrap_or("");
            let triggered = match action {
                "play" | "pause" | "playPause" => {
                    trigger_media_key(VK_MEDIA_PLAY_PAUSE);
                    true
                }
                "skipNext" => {
                    trigger_media_key(VK_MEDIA_NEXT_TRACK);
                    true
                }
                "skipPrevious" => {
                    trigger_media_key(VK_MEDIA_PREV_TRACK);
                    true
                }
                "stop" => {
                    trigger_media_key(VK_MEDIA_STOP);
                    true
                }
                _ => false,
            };
            let body = format!("{{\"ok\":{triggered},\"action\":\"{action}\"}}");
            write_http_response(&mut stream, if triggered { "200 OK" } else { "400 Bad Request" }, "application/json", body.as_bytes(), keep_alive);
        } else if path == "/spectrum" {
            last_poll_ms.store(current_millis(), Ordering::Relaxed);
            let mut raw_bytes = [0u8; BANDS * SAMPLE_CHANNELS * 4];
            if let Ok(st) = shared.try_lock() {
                for (i, val) in st.bands.iter().enumerate() {
                    raw_bytes[i * 4..(i + 1) * 4].copy_from_slice(&val.to_le_bytes());
                }
            }
            write_http_response(&mut stream, "200 OK", "application/octet-stream", &raw_bytes, keep_alive);
        } else if path == "/spectrum-v2" {
            last_poll_ms.store(current_millis(), Ordering::Relaxed);
            let mut raw_bytes = [0u8; (BANDS * SAMPLE_CHANNELS + 5) * 4];
            if let Ok(st) = shared.try_lock() {
                for (i, val) in st.bands.iter().enumerate() {
                    raw_bytes[i * 4..(i + 1) * 4].copy_from_slice(&val.to_le_bytes());
                }
                let base = BANDS * SAMPLE_CHANNELS * 4;
                raw_bytes[base..base + 4].copy_from_slice(&st.bass.to_le_bytes());
                raw_bytes[base + 4..base + 8].copy_from_slice(&st.mid.to_le_bytes());
                raw_bytes[base + 8..base + 12].copy_from_slice(&st.treble.to_le_bytes());
                raw_bytes[base + 12..base + 16].copy_from_slice(&st.beat.to_le_bytes());
                raw_bytes[base + 16..base + 20].copy_from_slice(&st.peak.to_le_bytes());
            }
            write_http_response(&mut stream, "200 OK", "application/octet-stream", &raw_bytes, keep_alive);
        } else {
            write_http_response(&mut stream, "404 Not Found", "text/plain", b"Not Found", keep_alive);
        }

        if !keep_alive {
            return;
        }
    }
}

fn main() {
    let mut token = String::new();
    let mut fft_hop = FFT_SIZE / 2;
    let args: Vec<String> = env::args().collect();
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--token" && i + 1 < args.len() {
            token = args[i + 1].clone();
            i += 2;
        } else if args[i] == "--fft-hop" && i + 1 < args.len() {
            fft_hop = args[i + 1].parse::<usize>().unwrap_or(FFT_SIZE / 2).max(1);
            i += 2;
        } else {
            i += 1;
        }
    }

    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(e) => {
            eprintln!("bind failed: {e}");
            process::exit(1);
        }
    };
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
    let stop_flag = Arc::new(AtomicBool::new(false));
    let last_poll_ms = Arc::new(AtomicU64::new(current_millis()));
    let shared = Arc::new(Mutex::new(SpectrumShared {
        bands: [0.0; BANDS * SAMPLE_CHANNELS],
        peak: 0.0,
        bass: 0.0,
        mid: 0.0,
        treble: 0.0,
        beat: 0.0,
        rms: 0.0,
        device_gen: 0,
        active_audio: false,
    }));

    // Exit automatically when parent Electron closes stdin pipe
    let stop_stdin = stop_flag.clone();
    thread::spawn(move || {
        let mut stdin = std::io::stdin();
        let mut buf = [0u8; 16];
        loop {
            match stdin.read(&mut buf) {
                Ok(0) | Err(_) => {
                    stop_stdin.store(true, Ordering::Relaxed);
                    process::exit(0);
                }
                Ok(_) => {}
            }
        }
    });

    let shared_cap = shared.clone();
    let stop_cap = stop_flag.clone();
    let poll_cap = last_poll_ms.clone();
    thread::spawn(move || {
        wasapi_capture_loop(shared_cap, stop_cap, poll_cap, fft_hop);
    });

    println!("{{\"ok\":true,\"port\":{},\"pid\":{}}}", port, process::id());
    let _ = std::io::stdout().flush();

    for conn in listener.incoming() {
        if stop_flag.load(Ordering::Relaxed) {
            break;
        }
        if let Ok(stream) = conn {
            let t = token.clone();
            let sh = shared.clone();
            let lp = last_poll_ms.clone();
            let sf = stop_flag.clone();
            thread::spawn(move || {
                handle_client(stream, &t, &sh, &lp, &sf);
            });
        }
    }
}
