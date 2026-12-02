#![allow(non_snake_case, non_camel_case_types, dead_code)]

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::dsp::{DspPipeline, SpectrumShared, FFT_SIZE};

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

pub fn trigger_media_action(action: &str) -> bool {
    let vk = match action {
        "play" | "pause" | "playPause" => VK_MEDIA_PLAY_PAUSE,
        "skipNext" => VK_MEDIA_NEXT_TRACK,
        "skipPrevious" => VK_MEDIA_PREV_TRACK,
        "stop" => VK_MEDIA_STOP,
        _ => return false,
    };
    unsafe {
        keybd_event(vk, 0, 0, 0);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
    }
    true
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
    GetDefaultAudioEndpoint: unsafe extern "system" fn(*mut c_void, u32, u32, *mut *mut c_void) -> i32,
    GetDevice: unsafe extern "system" fn(*mut c_void, *const u16, *mut *mut c_void) -> i32,
    RegisterEndpointNotificationCallback: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32,
    UnregisterEndpointNotificationCallback: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32,
}

#[repr(C)]
struct IMMDeviceVtbl {
    base: IUnknownVtbl,
    Activate: unsafe extern "system" fn(*mut c_void, *const GUID, u32, *mut c_void, *mut *mut c_void) -> i32,
    OpenPropertyStore: unsafe extern "system" fn(*mut c_void, u32, *mut *mut c_void) -> i32,
    GetId: unsafe extern "system" fn(*mut c_void, *mut *mut u16) -> i32,
    GetState: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32,
}

#[repr(C)]
struct IAudioClientVtbl {
    base: IUnknownVtbl,
    Initialize: unsafe extern "system" fn(*mut c_void, u32, u32, i64, i64, *const WAVEFORMATEX, *const GUID) -> i32,
    GetBufferSize: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32,
    GetStreamLatency: unsafe extern "system" fn(*mut c_void, *mut i64) -> i32,
    GetCurrentPadding: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32,
    IsFormatSupported: unsafe extern "system" fn(*mut c_void, u32, *const WAVEFORMATEX, *mut *mut WAVEFORMATEX) -> i32,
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
                let b = [*ptr, *ptr.add(1), *ptr.add(2), *ptr.add(3)];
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

fn current_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn capture_loop(
    shared: Arc<Mutex<SpectrumShared>>,
    stop_flag: Arc<AtomicBool>,
    last_poll_ms: Arc<AtomicU64>,
    fft_hop: usize,
) {
    let mut dsp = DspPipeline::new(fft_hop);
    unsafe {
        let _ = CoInitializeEx(std::ptr::null_mut(), COINIT_MULTITHREADED);
    }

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
        let period_100ns = if hr_period >= 0 && default_period > 0 {
            default_period.max(minimum_period)
        } else {
            100_000
        };
        let buf_100ns = (period_100ns * 2).max(200_000);

        let mut event_driven = false;
        let Some(event) = EventGuard::new() else {
            thread::sleep(Duration::from_millis(600));
            continue;
        };

        let mut hr_init = unsafe {
            ((*vtbl).Initialize)(
                guard.client,
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
                buf_100ns,
                0,
                guard.mix_fmt,
                std::ptr::null(),
            )
        };
        if hr_init >= 0 {
            let hr_ev = unsafe { ((*vtbl).SetEventHandle)(guard.client, event.handle) };
            if hr_ev >= 0 {
                event_driven = true;
            } else {
                hr_init = -1;
            }
        }
        if hr_init < 0 {
            let flags = if hr_init == E_INVALIDARG_HR {
                AUDCLNT_STREAMFLAGS_LOOPBACK
            } else {
                AUDCLNT_STREAMFLAGS_LOOPBACK
            };
            hr_init = unsafe {
                ((*vtbl).Initialize)(
                    guard.client,
                    AUDCLNT_SHAREMODE_SHARED,
                    flags,
                    buf_100ns,
                    0,
                    guard.mix_fmt,
                    std::ptr::null(),
                )
            };
        }
        if hr_init < 0 {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let hr_srv = unsafe {
            ((*vtbl).GetService)(guard.client, &IID_IAUDIO_CAPTURE_CLIENT, &mut guard.capture)
        };
        if hr_srv < 0 || guard.capture.is_null() {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let hr_start = unsafe { ((*vtbl).Start)(guard.client) };
        if hr_start < 0 {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        dsp.set_sample_rate(sample_rate);
        dsp.reset_stream();
        if let Ok(mut st) = shared.try_lock() {
            st.device_gen = st.device_gen.saturating_add(1);
        }

        let mut need_reinit = false;
        while !stop_flag.load(Ordering::Relaxed) && !need_reinit {
            let now_ms_inner = current_millis();
            let last_p = last_poll_ms.load(Ordering::Relaxed);
            if last_p != 0 && now_ms_inner.saturating_sub(last_p) > 4000 {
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
                    dsp.clear_rings();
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
                        dsp.push_frame(sl, sr);
                    }
                }

                unsafe {
                    let vtbl = *(guard.capture as *const *const IAudioCaptureClientVtbl);
                    ((*vtbl).ReleaseBuffer)(guard.capture, num_frames);
                }
                dsp.advance_samples(num_frames as usize);
                got_new = true;
            }

            dsp.flush(&shared, got_new);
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
