#![allow(non_snake_case, non_camel_case_types, dead_code)]

mod dsp;
#[cfg(not(target_os = "windows"))]
mod unix_audio;
#[cfg(target_os = "windows")]
mod win_wasapi;

use std::env;
use std::io::{Cursor, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use dsp::{SpectrumShared, BANDS, FFT_SIZE, SAMPLE_CHANNELS};

#[cfg(target_os = "windows")]
use win_wasapi::{capture_loop, trigger_media_action};

#[cfg(not(target_os = "windows"))]
use unix_audio::{capture_loop, trigger_media_action};

const MAX_CONCURRENT_CONNS: usize = 16;

#[cfg(target_os = "windows")]
const PLATFORM_NAME: &str = "windows";
#[cfg(target_os = "linux")]
const PLATFORM_NAME: &str = "linux";
#[cfg(target_os = "macos")]
const PLATFORM_NAME: &str = "macos";
#[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
const PLATFORM_NAME: &str = "other";

struct ConnGuard<'a>(&'a AtomicUsize);

impl<'a> Drop for ConnGuard<'a> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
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

fn sanitize_ascii_token(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(32)
        .collect()
}

fn contains_ascii_ci(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    haystack
        .windows(needle.len())
        .any(|w| w.eq_ignore_ascii_case(needle))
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
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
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
                .map(|s| {
                    (
                        s.active_audio,
                        s.peak,
                        s.bass,
                        s.mid,
                        s.treble,
                        s.beat,
                        s.rms,
                        s.device_gen,
                    )
                })
                .unwrap_or((false, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0));
            let body = format!(
                "{{\"ok\":true,\"platform\":\"{}\",\"pid\":{},\"activeAudio\":{},\"peak\":{:.4},\"bass\":{:.4},\"mid\":{:.4},\"treble\":{:.4},\"beat\":{:.4},\"rms\":{:.4},\"deviceGen\":{}}}",
                PLATFORM_NAME,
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
            write_http_response(
                &mut stream,
                "200 OK",
                "application/json",
                body.as_bytes(),
                keep_alive,
            );
        } else if path == "/media-control" {
            let raw_action = extract_query_param(target, "action").unwrap_or("");
            let action = sanitize_ascii_token(raw_action);
            let triggered = trigger_media_action(&action);
            let body = format!("{{\"ok\":{triggered},\"action\":\"{action}\"}}");
            write_http_response(
                &mut stream,
                if triggered { "200 OK" } else { "400 Bad Request" },
                "application/json",
                body.as_bytes(),
                keep_alive,
            );
        } else if path == "/spectrum" {
            last_poll_ms.store(current_millis(), Ordering::Relaxed);
            let mut raw_bytes = [0u8; BANDS * SAMPLE_CHANNELS * 4];
            if let Ok(st) = shared.try_lock() {
                for (i, val) in st.bands.iter().enumerate() {
                    raw_bytes[i * 4..(i + 1) * 4].copy_from_slice(&val.to_le_bytes());
                }
            }
            write_http_response(
                &mut stream,
                "200 OK",
                "application/octet-stream",
                &raw_bytes,
                keep_alive,
            );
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
            write_http_response(
                &mut stream,
                "200 OK",
                "application/octet-stream",
                &raw_bytes,
                keep_alive,
            );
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
    let active_conns = Arc::new(AtomicUsize::new(0));
    let shared = Arc::new(Mutex::new(SpectrumShared::new()));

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
        capture_loop(shared_cap, stop_cap, poll_cap, fft_hop);
    });

    println!("{{\"ok\":true,\"port\":{},\"pid\":{},\"platform\":\"{}\"}}", port, process::id(), PLATFORM_NAME);
    let _ = std::io::stdout().flush();

    for conn in listener.incoming() {
        if stop_flag.load(Ordering::Relaxed) {
            break;
        }
        if let Ok(mut stream) = conn {
            if active_conns.load(Ordering::Relaxed) >= MAX_CONCURRENT_CONNS {
                write_http_response(&mut stream, "503 Busy", "text/plain", b"Busy", false);
                continue;
            }
            active_conns.fetch_add(1, Ordering::Relaxed);
            let t = token.clone();
            let sh = shared.clone();
            let lp = last_poll_ms.clone();
            let sf = stop_flag.clone();
            let ac = active_conns.clone();
            thread::spawn(move || {
                let _guard = ConnGuard(&ac);
                handle_client(stream, &t, &sh, &lp, &sf);
            });
        }
    }
}
