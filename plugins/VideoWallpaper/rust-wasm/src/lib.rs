#![no_std]
#![allow(clippy::too_many_arguments)]

use core::arch::wasm32::{memory_grow, memory_size};
use core::panic::PanicInfo;
use core::slice;

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    loop {}
}

const PAGE_SIZE: usize = 65536;
const MAX_DIM: usize = 8192;

static mut HEAP_BASE: usize = 0;
static mut HEAP_PTR: usize = 0;

#[inline(always)]
fn align16(v: usize) -> usize {
    (v + 15) & !15
}

#[no_mangle]
pub extern "C" fn wasm_reset() {
    unsafe {
        if HEAP_BASE == 0 {
            let pages = memory_size(0);
            let base = align16(pages * PAGE_SIZE);
            HEAP_BASE = base;
            HEAP_PTR = base;
        } else {
            HEAP_PTR = HEAP_BASE;
        }
    }
}

#[no_mangle]
pub extern "C" fn wasm_alloc(bytes: usize) -> *mut u8 {
    if bytes == 0 || bytes > (256 * 1024 * 1024) {
        return core::ptr::null_mut();
    }
    unsafe {
        if HEAP_BASE == 0 {
            let pages = memory_size(0);
            let base = align16(pages * PAGE_SIZE);
            HEAP_BASE = base;
            HEAP_PTR = base;
        }
        let ptr = align16(HEAP_PTR);
        let end = match ptr.checked_add(bytes) {
            Some(v) => v,
            None => return core::ptr::null_mut(),
        };
        let cur_bytes = memory_size(0) * PAGE_SIZE;
        if end > cur_bytes {
            let need = end - cur_bytes;
            let add_pages = (need + PAGE_SIZE - 1) / PAGE_SIZE;
            let prev = memory_grow(0, add_pages);
            if prev == usize::MAX {
                return core::ptr::null_mut();
            }
        }
        HEAP_PTR = end;
        ptr as *mut u8
    }
}

fn lz4_decompress_block(src: &[u8], expected_size: usize) -> Option<&'static mut [u8]> {
    let dst_ptr = wasm_alloc(expected_size);
    if dst_ptr.is_null() {
        return None;
    }
    let out = unsafe { slice::from_raw_parts_mut(dst_ptr, expected_size) };
    let mut sp = 0usize;
    let mut dp = 0usize;
    let slen = src.len();

    while sp < slen && dp < expected_size {
        let token = src[sp];
        sp += 1;
        let mut lit_len = (token >> 4) as usize;
        if lit_len == 15 {
            while sp < slen {
                let b = src[sp];
                sp += 1;
                lit_len = lit_len.saturating_add(b as usize);
                if b != 255 {
                    break;
                }
            }
        }
        if lit_len > 0 {
            let avail_in = slen.saturating_sub(sp);
            let avail_out = expected_size.saturating_sub(dp);
            let copy_len = lit_len.min(avail_in).min(avail_out);
            out[dp..dp + copy_len].copy_from_slice(&src[sp..sp + copy_len]);
            sp = sp.saturating_add(lit_len);
            dp = dp.saturating_add(copy_len);
        }
        if sp + 2 > slen || dp >= expected_size {
            break;
        }
        let match_offset = (src[sp] as usize) | ((src[sp + 1] as usize) << 8);
        sp += 2;
        if match_offset == 0 {
            break;
        }
        let mut match_len = ((token & 0x0f) as usize) + 4;
        if (token & 0x0f) == 15 {
            while sp < slen {
                let b = src[sp];
                sp += 1;
                match_len = match_len.saturating_add(b as usize);
                if b != 255 {
                    break;
                }
            }
        }
        let mut mp = dp as isize - match_offset as isize;
        let end_dp = (dp + match_len).min(expected_size);
        while dp < end_dp {
            out[dp] = if mp >= 0 { out[mp as usize] } else { 0 };
            dp += 1;
            mp += 1;
        }
    }
    Some(out)
}

#[inline(always)]
fn rgb565_to_rgb888(c: u16) -> (u32, u32, u32) {
    let r5 = ((c >> 11) & 31) as u32;
    let g6 = ((c >> 5) & 63) as u32;
    let b5 = (c & 31) as u32;
    ((r5 << 3) | (r5 >> 2), (g6 << 2) | (g6 >> 4), (b5 << 3) | (b5 >> 2))
}

#[inline(always)]
fn decode_dxt_color_block(
    block: &[u8],
    color_off: usize,
    out_rgba: &mut [u8],
    bx: usize,
    by: usize,
    width: usize,
    height: usize,
    is_dxt1: bool,
) {
    let c0 = (block[color_off] as u16) | ((block[color_off + 1] as u16) << 8);
    let c1 = (block[color_off + 2] as u16) | ((block[color_off + 3] as u16) << 8);
    let (r0, g0, b0) = rgb565_to_rgb888(c0);
    let (r1, g1, b1) = rgb565_to_rgb888(c1);

    let mut pr = [r0 as u8, r1 as u8, 0, 0];
    let mut pg = [g0 as u8, g1 as u8, 0, 0];
    let mut pb = [b0 as u8, b1 as u8, 0, 0];

    if !is_dxt1 || c0 > c1 {
        pr[2] = ((2 * r0 + r1) / 3) as u8;
        pg[2] = ((2 * g0 + g1) / 3) as u8;
        pb[2] = ((2 * b0 + b1) / 3) as u8;
        pr[3] = ((r0 + 2 * r1) / 3) as u8;
        pg[3] = ((g0 + 2 * g1) / 3) as u8;
        pb[3] = ((b0 + 2 * b1) / 3) as u8;
    } else {
        pr[2] = ((r0 + r1) >> 1) as u8;
        pg[2] = ((g0 + g1) >> 1) as u8;
        pb[2] = ((b0 + b1) >> 1) as u8;
    }

    let indices = (block[color_off + 4] as u32)
        | ((block[color_off + 5] as u32) << 8)
        | ((block[color_off + 6] as u32) << 16)
        | ((block[color_off + 7] as u32) << 24);

    let base_x = bx * 4;
    let base_y = by * 4;
    for py in 0..4usize {
        let y = base_y + py;
        if y >= height {
            continue;
        }
        let row_base = y * width * 4;
        for px in 0..4usize {
            let x = base_x + px;
            if x >= width {
                continue;
            }
            let code = ((indices >> (2 * (py * 4 + px))) & 3) as usize;
            let dst = row_base + x * 4;
            out_rgba[dst] = pr[code];
            out_rgba[dst + 1] = pg[code];
            out_rgba[dst + 2] = pb[code];
            out_rgba[dst + 3] = 255;
        }
    }
}

fn decode_tex_to_rgba(
    raw: &[u8],
    format: u32,
    mip_w: usize,
    mip_h: usize,
    out_w: usize,
    out_h: usize,
) -> Option<&'static mut [u8]> {
    if out_w == 0 || out_h == 0 || out_w > MAX_DIM || out_h > MAX_DIM {
        return None;
    }
    let rgba_len = out_w.checked_mul(out_h)?.checked_mul(4)?;
    let rgba_ptr = wasm_alloc(rgba_len);
    if rgba_ptr.is_null() {
        return None;
    }
    let rgba = unsafe { slice::from_raw_parts_mut(rgba_ptr, rgba_len) };

    match format {
        0 => {
            let copy_row = out_w * 4;
            let needed = out_h.saturating_sub(1).saturating_mul(mip_w * 4).saturating_add(copy_row);
            if needed > raw.len() {
                rgba.fill(255);
            }
            for y in 0..out_h {
                let src_row = y.saturating_mul(mip_w * 4);
                let dst_row = y * out_w * 4;
                if src_row + copy_row <= raw.len() {
                    rgba[dst_row..dst_row + copy_row]
                        .copy_from_slice(&raw[src_row..src_row + copy_row]);
                }
                for x in 0..out_w {
                    rgba[dst_row + x * 4 + 3] = 255;
                }
            }
            Some(rgba)
        }
        4 | 6 => {
            // Both DXT5 (4) and DXT3 (6) are 16 bytes/block with color data at byte offset +8
            let blocks_x = ((mip_w + 3) / 4).max(1);
            let blocks_y = ((mip_h + 3) / 4).max(1);
            let used_by = blocks_y.min((out_h + 3) / 4);
            let used_bx = blocks_x.min((out_w + 3) / 4);
            let needed = used_by.saturating_sub(1) * blocks_x * 16 + used_bx * 16;
            if needed > raw.len() {
                rgba.fill(255);
            }
            for by in 0..used_by {
                for bx in 0..used_bx {
                    let off = (by * blocks_x + bx) * 16;
                    if off + 16 > raw.len() {
                        break;
                    }
                    decode_dxt_color_block(&raw[off..off + 16], 8, rgba, bx, by, out_w, out_h, false);
                }
            }
            Some(rgba)
        }
        7 => {
            let blocks_x = ((mip_w + 3) / 4).max(1);
            let blocks_y = ((mip_h + 3) / 4).max(1);
            let used_by = blocks_y.min((out_h + 3) / 4);
            let used_bx = blocks_x.min((out_w + 3) / 4);
            let needed = used_by.saturating_sub(1) * blocks_x * 8 + used_bx * 8;
            if needed > raw.len() {
                rgba.fill(255);
            }
            for by in 0..used_by {
                for bx in 0..used_bx {
                    let off = (by * blocks_x + bx) * 8;
                    if off + 8 > raw.len() {
                        break;
                    }
                    decode_dxt_color_block(&raw[off..off + 8], 0, rgba, bx, by, out_w, out_h, true);
                }
            }
            Some(rgba)
        }
        8 => {
            for y in 0..out_h {
                let src_base = y.saturating_mul(mip_w * 2);
                let dst_base = y * out_w * 4;
                for x in 0..out_w {
                    let sidx = src_base + x * 2;
                    let l = if sidx < raw.len() { raw[sidx] } else { 0 };
                    let d = dst_base + x * 4;
                    rgba[d] = l;
                    rgba[d + 1] = l;
                    rgba[d + 2] = l;
                    rgba[d + 3] = 255;
                }
            }
            Some(rgba)
        }
        9 => {
            for y in 0..out_h {
                let src_base = y.saturating_mul(mip_w);
                let dst_base = y * out_w * 4;
                for x in 0..out_w {
                    let sidx = src_base + x;
                    let l = if sidx < raw.len() { raw[sidx] } else { 0 };
                    let d = dst_base + x * 4;
                    rgba[d] = l;
                    rgba[d + 1] = l;
                    rgba[d + 2] = l;
                    rgba[d + 3] = 255;
                }
            }
            Some(rgba)
        }
        _ => None,
    }
}

fn downsample_rgba_2x(
    rgba: &[u8],
    width: usize,
    height: usize,
) -> Option<(&'static mut [u8], usize, usize)> {
    let nw = (width / 2).max(1);
    let nh = (height / 2).max(1);
    let out_len = nw.checked_mul(nh)?.checked_mul(4)?;
    let out_ptr = wasm_alloc(out_len);
    if out_ptr.is_null() {
        return None;
    }
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, out_len) };
    for y in 0..nh {
        let r0 = y * 2 * width * 4;
        let r1 = (y * 2 + 1) * width * 4;
        let dst_row = y * nw * 4;
        for x in 0..nw {
            let x0 = x * 8;
            let p00 = r0 + x0;
            let p10 = p00 + 4;
            let p01 = r1 + x0;
            let p11 = p01 + 4;
            let d = dst_row + x * 4;
            out[d] = ((rgba[p00] as u16 + rgba[p10] as u16 + rgba[p01] as u16 + rgba[p11] as u16) >> 2) as u8;
            out[d + 1] = ((rgba[p00 + 1] as u16 + rgba[p10 + 1] as u16 + rgba[p01 + 1] as u16 + rgba[p11 + 1] as u16) >> 2) as u8;
            out[d + 2] = ((rgba[p00 + 2] as u16 + rgba[p10 + 2] as u16 + rgba[p01 + 2] as u16 + rgba[p11 + 2] as u16) >> 2) as u8;
            out[d + 3] = 255;
        }
    }
    Some((out, nw, nh))
}

#[no_mangle]
pub extern "C" fn wasm_decode_tex_rgba(
    in_ptr: *const u8,
    in_len: usize,
    is_lz4: u32,
    uncomp_size: usize,
    format: u32,
    mip_w: usize,
    mip_h: usize,
    img_w: usize,
    img_h: usize,
    out_meta_ptr: *mut u32,
) -> *const u8 {
    if in_ptr.is_null() || out_meta_ptr.is_null() || mip_w == 0 || mip_h == 0 || mip_w > MAX_DIM || mip_h > MAX_DIM {
        return core::ptr::null();
    }
    let payload = unsafe { slice::from_raw_parts(in_ptr, in_len) };
    let raw: &[u8] = if is_lz4 == 1 && uncomp_size > 0 && uncomp_size <= 256 * 1024 * 1024 {
        match lz4_decompress_block(payload, uncomp_size) {
            Some(buf) => buf,
            None => return core::ptr::null(),
        }
    } else {
        payload
    };

    let mut out_w = if img_w > 0 { img_w.min(mip_w) } else { mip_w };
    let mut out_h = if img_h > 0 { img_h.min(mip_h) } else { mip_h };
    let rgba = match decode_tex_to_rgba(raw, format, mip_w, mip_h, out_w, out_h) {
        Some(buf) => buf,
        None => return core::ptr::null(),
    };

    let final_slice: &[u8] = if out_w > 3840 || out_h > 2400 {
        match downsample_rgba_2x(rgba, out_w, out_h) {
            Some((down, nw, nh)) => {
                out_w = nw;
                out_h = nh;
                down
            }
            None => return core::ptr::null(),
        }
    } else {
        rgba
    };

    unsafe {
        *out_meta_ptr = out_w as u32;
        *out_meta_ptr.add(1) = out_h as u32;
        *out_meta_ptr.add(2) = final_slice.len() as u32;
    }
    final_slice.as_ptr()
}

/// Write PNG scanlines (filter byte 0 prepended per row) in WASM memory
#[no_mangle]
pub extern "C" fn wasm_prepare_png_scanlines(
    rgba_ptr: *const u8,
    width: usize,
    height: usize,
) -> *const u8 {
    if rgba_ptr.is_null() || width == 0 || height == 0 || width > MAX_DIM || height > MAX_DIM {
        return core::ptr::null();
    }
    let stride = width * 4;
    let scan_len = match (stride + 1).checked_mul(height) {
        Some(v) => v,
        None => return core::ptr::null(),
    };
    let out_ptr = wasm_alloc(scan_len);
    if out_ptr.is_null() {
        return core::ptr::null();
    }
    let rgba = unsafe { slice::from_raw_parts(rgba_ptr, stride * height) };
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, scan_len) };
    for y in 0..height {
        let dst = y * (stride + 1);
        out[dst] = 0;
        let src = y * stride;
        out[dst + 1..dst + 1 + stride].copy_from_slice(&rgba[src..src + stride]);
    }
    out.as_ptr()
}

const fn build_crc_table() -> [u32; 256] {
    let mut t = [0u32; 256];
    let mut n = 0usize;
    while n < 256 {
        let mut c = n as u32;
        let mut k = 0;
        while k < 8 {
            if (c & 1) != 0 {
                c = 0xedb8_8320 ^ (c >> 1);
            } else {
                c >>= 1;
            }
            k += 1;
        }
        t[n] = c;
        n += 1;
    }
    t
}

static CRC_TABLE: [u32; 256] = build_crc_table();

#[no_mangle]
pub extern "C" fn wasm_crc32(ptr: *const u8, len: usize, initial: u32) -> u32 {
    if ptr.is_null() {
        return initial;
    }
    let data = unsafe { slice::from_raw_parts(ptr, len) };
    let mut c = !initial;
    for &b in data {
        let idx = ((c ^ (b as u32)) & 0xff) as usize;
        c = CRC_TABLE[idx] ^ (c >> 8);
    }
    !c
}

#[no_mangle]
pub extern "C" fn wasm_downsample_rgba(
    src_ptr: *const u8,
    src_w: usize,
    src_h: usize,
    dst_w: usize,
    dst_h: usize,
) -> *mut u8 {
    if src_ptr.is_null() || src_w == 0 || src_h == 0 || dst_w == 0 || dst_h == 0 {
        return core::ptr::null_mut();
    }
    if src_w > MAX_DIM || src_h > MAX_DIM || dst_w > MAX_DIM || dst_h > MAX_DIM {
        return core::ptr::null_mut();
    }
    let Some(src_len) = src_w.checked_mul(src_h).and_then(|v| v.checked_mul(4)) else {
        return core::ptr::null_mut();
    };
    let Some(dst_len) = dst_w.checked_mul(dst_h).and_then(|v| v.checked_mul(4)) else {
        return core::ptr::null_mut();
    };

    let dst_ptr = wasm_alloc(dst_len);
    if dst_ptr.is_null() {
        return core::ptr::null_mut();
    }

    let src = unsafe { slice::from_raw_parts(src_ptr, src_len) };
    let dst = unsafe { slice::from_raw_parts_mut(dst_ptr, dst_len) };

    for dy in 0..dst_h {
        let sy0 = (dy * src_h) / dst_h;
        let mut sy1 = ((dy + 1) * src_h) / dst_h;
        if sy1 <= sy0 {
            sy1 = (sy0 + 1).min(src_h);
        }
        for dx in 0..dst_w {
            let sx0 = (dx * src_w) / dst_w;
            let mut sx1 = ((dx + 1) * src_w) / dst_w;
            if sx1 <= sx0 {
                sx1 = (sx0 + 1).min(src_w);
            }
            let mut sr = 0u32;
            let mut sg = 0u32;
            let mut sb = 0u32;
            let mut sa = 0u32;
            let mut cnt = 0u32;
            for sy in sy0..sy1 {
                let row = sy * src_w;
                for sx in sx0..sx1 {
                    let i = (row + sx) * 4;
                    sr += src[i] as u32;
                    sg += src[i + 1] as u32;
                    sb += src[i + 2] as u32;
                    sa += src[i + 3] as u32;
                    cnt += 1;
                }
            }
            let out_i = (dy * dst_w + dx) * 4;
            let div = cnt.max(1);
            dst[out_i] = (sr / div) as u8;
            dst[out_i + 1] = (sg / div) as u8;
            dst[out_i + 2] = (sb / div) as u8;
            dst[out_i + 3] = (sa / div) as u8;
        }
    }

    dst_ptr
}

#[inline]
fn hue_to_rgb_q(p: f32, q: f32, mut t: f32) -> f32 {
    if t < 0.0 {
        t += 1.0;
    }
    if t > 1.0 {
        t -= 1.0;
    }
    if t < (1.0 / 6.0) {
        return p + (q - p) * 6.0 * t;
    }
    if t < 0.5 {
        return q;
    }
    if t < (2.0 / 3.0) {
        return p + (q - p) * ((2.0 / 3.0) - t) * 6.0;
    }
    p
}

fn shape_glass_accent(r_in: u8, g_in: u8, b_in: u8) -> (u32, u32) {
    let r = (r_in as f32) / 255.0;
    let g = (g_in as f32) / 255.0;
    let b = (b_in as f32) / 255.0;
    let max_c = r.max(g).max(b);
    let min_c = r.min(g).min(b);
    let delta = max_c - min_c;
    let mut l = (max_c + min_c) * 0.5;
    if delta < 0.001 {
        return (0x0071e3, 0);
    }

    let mut s = if l > 0.5 {
        delta / (2.0 - max_c - min_c).max(0.0001)
    } else {
        delta / (max_c + min_c).max(0.0001)
    };
    let mut h = if (max_c - r).abs() < 0.0001 {
        ((g - b) / delta) + (if g < b { 6.0 } else { 0.0 })
    } else if (max_c - g).abs() < 0.0001 {
        ((b - r) / delta) + 2.0
    } else {
        ((r - g) / delta) + 4.0
    };
    h /= 6.0;

    let sat_milli = (s * 1000.0).clamp(0.0, 1000.0) as u32;
    if s < 0.42 {
        s = (s * 1.45).clamp(0.32, 0.72);
    } else if s > 0.92 {
        s = 0.92;
    }
    if l < 0.46 {
        l = 0.46 + (l * 0.14);
    } else if l > 0.68 {
        l = 0.68;
    }

    let q = if l < 0.5 {
        l * (1.0 + s)
    } else {
        l + s - l * s
    };
    let p = 2.0 * l - q;
    let nr = (hue_to_rgb_q(p, q, h + (1.0 / 3.0)) * 255.0 + 0.5).clamp(0.0, 255.0) as u32;
    let ng = (hue_to_rgb_q(p, q, h) * 255.0 + 0.5).clamp(0.0, 255.0) as u32;
    let nb = (hue_to_rgb_q(p, q, h - (1.0 / 3.0)) * 255.0 + 0.5).clamp(0.0, 255.0) as u32;
    (((nr << 16) | (ng << 8) | nb), sat_milli)
}

#[inline]
fn atan2_f32_deg(y: f32, x: f32) -> f32 {
    if x == 0.0 && y == 0.0 {
        return 0.0;
    }
    let ax = x.abs();
    let ay = y.abs();
    let (mn, mx) = if ax < ay { (ax, ay) } else { (ay, ax) };
    let a = mn / mx.max(1e-6);
    let s = a * a;
    let mut r = ((-0.0464964749 * s + 0.15931422) * s - 0.327622764) * s * a + a;
    if ay > ax {
        r = 1.5707963 - r;
    }
    if x < 0.0 {
        r = 3.1415927 - r;
    }
    if y < 0.0 {
        r = -r;
    }
    r * 57.29578
}

#[no_mangle]
pub extern "C" fn wasm_analyze_dominant_color(
    rgba_ptr: *const u8,
    width: usize,
    height: usize,
    out_meta_ptr: *mut u32,
) -> u32 {
    if rgba_ptr.is_null() || width == 0 || height == 0 || width > MAX_DIM || height > MAX_DIM {
        return 0x0071e3;
    }
    let Some(pixel_count) = width.checked_mul(height) else {
        return 0x0071e3;
    };
    let Some(byte_len) = pixel_count.checked_mul(4) else {
        return 0x0071e3;
    };
    let rgba = unsafe { slice::from_raw_parts(rgba_ptr, byte_len) };

    const BUCKETS: usize = 4096;
    let hist_ptr = wasm_alloc(BUCKETS * 16) as *mut u32;
    if hist_ptr.is_null() {
        return 0x0071e3;
    }
    let hist = unsafe { slice::from_raw_parts_mut(hist_ptr, BUCKETS * 4) };
    hist.fill(0);

    let step = (pixel_count / 4096).max(1);
    let mut luma_sum = 0u64;
    let mut luma_count = 0u64;
    let mut light_x_sum = 0.0f32;
    let mut light_y_sum = 0.0f32;
    let mut light_w_sum = 0.0f32;
    let inv_w = 1.0f32 / (width as f32);
    let inv_h = 1.0f32 / (height as f32);

    let mut idx = 0usize;
    while idx < pixel_count {
        let i = idx * 4;
        let r = rgba[i] as u32;
        let g = rgba[i + 1] as u32;
        let b = rgba[i + 2] as u32;
        let a = rgba[i + 3] as u32;
        if a >= 48 {
            let luma = (2126 * r + 7152 * g + 722 * b) / 10000;
            luma_sum += luma as u64;
            luma_count += 1;

            let lw = (luma * luma) as f32;
            if lw > 64.0 {
                let px = (((idx % width) as f32) + 0.5) * inv_w * 2.0 - 1.0;
                let py = (((idx / width) as f32) + 0.5) * inv_h * 2.0 - 1.0;
                light_x_sum += px * lw;
                light_y_sum += py * lw;
                light_w_sum += lw;
            }

            let max_c = r.max(g).max(b);
            let min_c = r.min(g).min(b);
            let chroma = max_c - min_c;
            if max_c >= 24 && !(min_c > 234 && chroma < 24) {
                let sat_w = if max_c > 0 { (chroma * 255) / max_c } else { 0 };
                let weight = 8 + ((sat_w * sat_w) >> 7);
                let bucket = (((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)) as usize;
                let base = bucket * 4;
                hist[base] = hist[base].saturating_add(weight);
                hist[base + 1] = hist[base + 1].saturating_add(r * weight);
                hist[base + 2] = hist[base + 2].saturating_add(g * weight);
                hist[base + 3] = hist[base + 3].saturating_add(b * weight);
            }
        }
        idx += step;
    }

    let light_angle_deg: u32 = if light_w_sum > 0.0 {
        let cx = light_x_sum / light_w_sum;
        let cy = light_y_sum / light_w_sum;
        let mag2 = cx * cx + cy * cy;
        if mag2 > 0.0064 {
            // Gradient shines away from bright centroid: vector = (-cx, -cy), CSS 0deg = up (0, -1)
            let mut deg = atan2_f32_deg(-cx, cy);
            if deg < 0.0 {
                deg += 360.0;
            }
            (deg + 0.5) as u32 % 360
        } else {
            135
        }
    } else {
        135
    };

    let mut best_bucket = 0usize;
    let mut best_score = 0u64;
    for b in 0..BUCKETS {
        let base = b * 4;
        let w = hist[base] as u64;
        if w == 0 {
            continue;
        }
        let br = ((b >> 8) & 15) as i32;
        let bg = ((b >> 4) & 15) as i32;
        let bb = (b & 15) as i32;
        let cmax = br.max(bg).max(bb);
        let cmin = br.min(bg).min(bb);
        let cdiff = (cmax - cmin) as u64;
        let score = w * (1 + cdiff * 2);
        if score > best_score {
            best_score = score;
            best_bucket = b;
        }
    }

    let avg_luma_milli = if luma_count > 0 {
        ((luma_sum * 1000) / (luma_count * 255)) as u32
    } else {
        500
    };

    let (rgb, sat_milli, is_vivid) = if best_score > 0 {
        let br = ((best_bucket >> 8) & 15) as i32;
        let bg = ((best_bucket >> 4) & 15) as i32;
        let bb = (best_bucket & 15) as i32;
        let mut tot_w = 0u64;
        let mut tot_r = 0u64;
        let mut tot_g = 0u64;
        let mut tot_b = 0u64;
        for dr in -1..=1 {
            for dg in -1..=1 {
                for db in -1..=1 {
                    let nr = br + dr;
                    let ng = bg + dg;
                    let nb = bb + db;
                    if (0..=15).contains(&nr) && (0..=15).contains(&ng) && (0..=15).contains(&nb) {
                        let b = ((nr as usize) << 8) | ((ng as usize) << 4) | (nb as usize);
                        let base = b * 4;
                        tot_w += hist[base] as u64;
                        tot_r += hist[base + 1] as u64;
                        tot_g += hist[base + 2] as u64;
                        tot_b += hist[base + 3] as u64;
                    }
                }
            }
        }
        let w = tot_w.max(1);
        let ar = (tot_r / w).min(255) as u8;
        let ag = (tot_g / w).min(255) as u8;
        let ab = (tot_b / w).min(255) as u8;
        let (shaped, sat_m) = shape_glass_accent(ar, ag, ab);
        (shaped, sat_m, if sat_m >= 180 { 1u32 } else { 0u32 })
    } else {
        (0x0071e3, 0, 0)
    };

    if !out_meta_ptr.is_null() {
        let meta = unsafe { slice::from_raw_parts_mut(out_meta_ptr, 5) };
        meta[0] = rgb;
        meta[1] = avg_luma_milli;
        meta[2] = sat_milli;
        meta[3] = is_vivid;
        meta[4] = light_angle_deg;
    }

    rgb
}

#[inline]
fn sqrt_f32(x: f32) -> f32 {
    if x <= 0.0 {
        return 0.0;
    }
    let mut y = f32::from_bits(0x1fbd_1df5 + (x.to_bits() >> 1));
    y = 0.5 * (y + x / y);
    y = 0.5 * (y + x / y);
    0.5 * (y + x / y)
}

#[inline]
fn sdf_squircle_box(px: f32, py: f32, half_w: f32, half_h: f32, radius: f32) -> f32 {
    let r = radius.max(1.0);
    let qx = px.abs() - (half_w - r);
    let qy = py.abs() - (half_h - r);
    if qx > 0.0 && qy > 0.0 {
        // G2-continuous p=4 superellipse squircle corner matching Apple ConcentricRectangle curvature
        let nx = qx / r;
        let ny = qy / r;
        let nx2 = nx * nx;
        let ny2 = ny * ny;
        let l4 = sqrt_f32(sqrt_f32(nx2 * nx2 + ny2 * ny2));
        return r * (l4 - 1.0);
    }
    let ox = if qx > 0.0 { qx } else { 0.0 };
    let oy = if qy > 0.0 { qy } else { 0.0 };
    let inside = if qx > qy { qx } else { qy };
    let clamp_in = if inside < 0.0 { inside } else { 0.0 };
    ox + oy + clamp_in - r
}

/// Generates an RGBA 2D Squircle SDF lens displacement map for SVG <feDisplacementMap>
/// using inward bezel compression and inverse-quadratic gravitational slope:
/// R = 128 + dx * 127, G = 128 + dy * 127, B = 128, A = 255.
#[no_mangle]
pub extern "C" fn wasm_generate_sdf_lens_rgba(
    width: usize,
    height: usize,
    radius: f32,
    bevel: f32,
    grav_strength: f32,
) -> *mut u8 {
    if width < 4 || height < 4 || width > MAX_DIM || height > MAX_DIM {
        return core::ptr::null_mut();
    }
    let Some(byte_len) = width.checked_mul(height).and_then(|v| v.checked_mul(4)) else {
        return core::ptr::null_mut();
    };
    let out_ptr = wasm_alloc(byte_len);
    if out_ptr.is_null() {
        return core::ptr::null_mut();
    }
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, byte_len) };

    let cx = (width as f32) * 0.5;
    let cy = (height as f32) * 0.5;
    let half_w = cx;
    let half_h = cy;
    let max_r = if half_w < half_h { half_w } else { half_h };
    let r = radius.clamp(1.0, max_r);
    let bev = bevel.clamp(2.0, max_r);
    let grav = grav_strength.clamp(0.0, 1.0);

    for y in 0..height {
        let py = (y as f32) + 0.5 - cy;
        for x in 0..width {
            let px = (x as f32) + 0.5 - cx;
            let d = sdf_squircle_box(px, py, half_w, half_h, r);
            let inset = -d;

            let mut dx = 0.0f32;
            let mut dy = 0.0f32;
            if inset >= 0.0 && inset < bev {
                let gx = sdf_squircle_box(px + 1.0, py, half_w, half_h, r)
                    - sdf_squircle_box(px - 1.0, py, half_w, half_h, r);
                let gy = sdf_squircle_box(px, py + 1.0, half_w, half_h, r)
                    - sdf_squircle_box(px, py - 1.0, half_w, half_h, r);
                let glen = sqrt_f32(gx * gx + gy * gy);
                if glen > 0.0001 {
                    let nx = gx / glen;
                    let ny = gy / glen;
                    let t = (inset / bev).clamp(0.0, 1.0);
                    let edge = 1.0 - t;
                    let quad_slope = edge * edge;
                    let inv_denom = 1.0 + 4.0 * t;
                    let inv_pow = ((1.0 / (inv_denom * inv_denom)) - 0.04) / 0.96;
                    let slope = quad_slope * (1.0 - grav) + inv_pow * grav;
                    dx = -nx * slope;
                    dy = -ny * slope;
                }
            }

            let i = (y * width + x) * 4;
            out[i] = (128.0 + dx * 127.0).clamp(0.0, 255.0) as u8;
            out[i + 1] = (128.0 + dy * 127.0).clamp(0.0, 255.0) as u8;
            out[i + 2] = 128;
            out[i + 3] = 255;
        }
    }

    out_ptr
}
