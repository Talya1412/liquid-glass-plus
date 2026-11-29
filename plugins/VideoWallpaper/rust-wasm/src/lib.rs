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
            rgba.fill(255);
            let copy_row = out_w * 4;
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
            rgba.fill(255);
            let blocks_x = ((mip_w + 3) / 4).max(1);
            let blocks_y = ((mip_h + 3) / 4).max(1);
            for by in 0..blocks_y {
                if by * 4 >= out_h {
                    break;
                }
                for bx in 0..blocks_x {
                    if bx * 4 >= out_w {
                        break;
                    }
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
            rgba.fill(255);
            let blocks_x = ((mip_w + 3) / 4).max(1);
            let blocks_y = ((mip_h + 3) / 4).max(1);
            for by in 0..blocks_y {
                if by * 4 >= out_h {
                    break;
                }
                for bx in 0..blocks_x {
                    if bx * 4 >= out_w {
                        break;
                    }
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
