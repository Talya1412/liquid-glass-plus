#![allow(dead_code)]

use std::io::Read;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::dsp::{DspPipeline, SpectrumShared};

fn current_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(target_os = "linux")]
pub fn trigger_media_action(action: &str) -> bool {
    let playerctl_cmd = match action {
        "play" => "play",
        "pause" => "pause",
        "playPause" => "play-pause",
        "skipNext" => "next",
        "skipPrevious" => "previous",
        "stop" => "stop",
        _ => return false,
    };
    if let Ok(status) = Command::new("playerctl")
        .arg(playerctl_cmd)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
    {
        if status.success() {
            return true;
        }
    }
    let mpris_method = match action {
        "play" => "Play",
        "pause" => "Pause",
        "playPause" => "PlayPause",
        "skipNext" => "Next",
        "skipPrevious" => "Previous",
        "stop" => "Stop",
        _ => return false,
    };
    let dest = "org.mpris.MediaPlayer2.spotify";
    let ok = Command::new("dbus-send")
        .args([
            "--type=method_call",
            &format!("--dest={dest}"),
            "/org/mpris/MediaPlayer2",
            &format!("org.mpris.MediaPlayer2.Player.{mpris_method}"),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    ok
}

#[cfg(target_os = "linux")]
fn resolve_default_monitor() -> Option<String> {
    let out = Command::new("pactl")
        .arg("get-default-sink")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let sink = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if sink.is_empty() {
        None
    } else {
        Some(format!("{sink}.monitor"))
    }
}

#[cfg(target_os = "linux")]
fn spawn_linux_loopback() -> Option<Child> {
    let monitor = resolve_default_monitor();
    let mut cmd = Command::new("parec");
    cmd.args([
        "--format=float32le",
        "--rate=48000",
        "--channels=2",
        "--raw",
        "--latency-msec=16",
    ]);
    if let Some(m) = monitor {
        cmd.arg("-d").arg(m);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if let Ok(child) = cmd.spawn() {
        return Some(child);
    }
    Command::new("pw-record")
        .args(["--rate=48000", "--channels=2", "--format=f32", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()
}

#[cfg(target_os = "linux")]
pub fn capture_loop(
    shared: Arc<Mutex<SpectrumShared>>,
    stop_flag: Arc<AtomicBool>,
    last_poll_ms: Arc<AtomicU64>,
    fft_hop: usize,
) {
    let mut dsp = DspPipeline::new(fft_hop);
    dsp.set_sample_rate(48000);
    let mut buf = [0u8; 4096];

    while !stop_flag.load(Ordering::Relaxed) {
        let now_ms = current_millis();
        let prev_poll = last_poll_ms.load(Ordering::Relaxed);
        if prev_poll != 0 && now_ms.saturating_sub(prev_poll) > 4000 {
            thread::sleep(Duration::from_millis(80));
            continue;
        }

        let Some(mut child) = spawn_linux_loopback() else {
            thread::sleep(Duration::from_millis(1200));
            continue;
        };

        dsp.reset_stream();
        if let Ok(mut st) = shared.try_lock() {
            st.device_gen = st.device_gen.saturating_add(1);
        }

        if let Some(mut stdout) = child.stdout.take() {
            let mut carry = [0u8; 8];
            let mut carry_len = 0usize;
            while !stop_flag.load(Ordering::Relaxed) {
                let last_p = last_poll_ms.load(Ordering::Relaxed);
                if last_p != 0 && current_millis().saturating_sub(last_p) > 4000 {
                    break;
                }
                let n = match stdout.read(&mut buf) {
                    Ok(n) if n > 0 => n,
                    _ => break,
                };
                let mut offset = 0usize;
                if carry_len > 0 {
                    let need = 8 - carry_len;
                    if n < need {
                        carry[carry_len..carry_len + n].copy_from_slice(&buf[..n]);
                        carry_len += n;
                        continue;
                    }
                    carry[carry_len..8].copy_from_slice(&buf[..need]);
                    let l = f32::from_le_bytes([carry[0], carry[1], carry[2], carry[3]]).clamp(-1.0, 1.0);
                    let r = f32::from_le_bytes([carry[4], carry[5], carry[6], carry[7]]).clamp(-1.0, 1.0);
                    dsp.push_frame(l, r);
                    dsp.advance_samples(1);
                    carry_len = 0;
                    offset = need;
                }
                let rem = &buf[offset..n];
                let frames = rem.len() / 8;
                for f in 0..frames {
                    let b = &rem[f * 8..(f + 1) * 8];
                    let l = f32::from_le_bytes([b[0], b[1], b[2], b[3]]).clamp(-1.0, 1.0);
                    let r = f32::from_le_bytes([b[4], b[5], b[6], b[7]]).clamp(-1.0, 1.0);
                    dsp.push_frame(l, r);
                }
                let tail = rem.len() % 8;
                if tail > 0 {
                    carry[..tail].copy_from_slice(&rem[rem.len() - tail..]);
                    carry_len = tail;
                }
                if frames > 0 {
                    dsp.advance_samples(frames);
                    dsp.flush(&shared, true);
                }
            }
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(target_os = "macos")]
pub fn trigger_media_action(action: &str) -> bool {
    let script = match action {
        "play" => "tell application \"Spotify\" to play",
        "pause" => "tell application \"Spotify\" to pause",
        "playPause" => "tell application \"Spotify\" to playpause",
        "skipNext" => "tell application \"Spotify\" to next track",
        "skipPrevious" => "tell application \"Spotify\" to previous track",
        "stop" => "tell application \"Spotify\" to pause",
        _ => return false,
    };
    if let Ok(st) = Command::new("osascript")
        .args(["-e", script])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
    {
        if st.success() {
            return true;
        }
    }
    let fallback = match action {
        "playPause" | "play" | "pause" | "stop" => "tell application \"Music\" to playpause",
        "skipNext" => "tell application \"Music\" to next track",
        "skipPrevious" => "tell application \"Music\" to previous track",
        _ => return false,
    };
    Command::new("osascript")
        .args(["-e", fallback])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(target_os = "macos")]
pub fn capture_loop(
    _shared: Arc<Mutex<SpectrumShared>>,
    stop_flag: Arc<AtomicBool>,
    _last_poll_ms: Arc<AtomicU64>,
    _fft_hop: usize,
) {
    while !stop_flag.load(Ordering::Relaxed) {
        thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn trigger_media_action(_action: &str) -> bool {
    false
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn capture_loop(
    _shared: Arc<Mutex<SpectrumShared>>,
    stop_flag: Arc<AtomicBool>,
    _last_poll_ms: Arc<AtomicU64>,
    _fft_hop: usize,
) {
    while !stop_flag.load(Ordering::Relaxed) {
        thread::sleep(Duration::from_millis(250));
    }
}
