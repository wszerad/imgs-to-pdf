import type { Rotation } from './options.ts';

/** RGBA pixels, structurally compatible with ImageData. */
export interface Pixels {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export function makePixels(width: number, height: number, data?: Uint8ClampedArray): Pixels {
  return { width, height, data: data ?? new Uint8ClampedArray(width * height * 4) };
}

/** Rotate clockwise by 0/90/180/270 degrees. */
export function rotate(src: Pixels, deg: Rotation): Pixels {
  if (deg === 0) return src;
  const { width: w, height: h } = src;
  const s = new Uint32Array(src.data.buffer, src.data.byteOffset, w * h);
  const swap = deg === 90 || deg === 270;
  const ow = swap ? h : w;
  const oh = swap ? w : h;
  const out = new Uint32Array(ow * oh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx: number;
      let ny: number;
      if (deg === 90) {
        nx = h - 1 - y;
        ny = x;
      } else if (deg === 180) {
        nx = w - 1 - x;
        ny = h - 1 - y;
      } else {
        nx = y;
        ny = w - 1 - x;
      }
      out[ny * ow + nx] = s[y * w + x]!;
    }
  }
  return makePixels(ow, oh, new Uint8ClampedArray(out.buffer));
}

/** Rec. 601 luma of every pixel (alpha composited onto white). */
export function luminance(src: Pixels): Uint8Array {
  const { data } = src;
  const n = src.width * src.height;
  const out = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = data[p + 3]! / 255;
    const l = 0.299 * data[p]! + 0.587 * data[p + 1]! + 0.114 * data[p + 2]!;
    out[i] = l * a + 255 * (1 - a);
  }
  return out;
}

function histogram(lum: Uint8Array): Uint32Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < lum.length; i++) hist[lum[i]!]!++;
  return hist;
}

function percentile(hist: Uint32Array, total: number, p: number): number {
  const target = total * p;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= target) return v;
  }
  return 255;
}

/**
 * Levels adjustment for scanned paper: the darkest 1% becomes black and
 * the typical paper tone becomes pure white. Modifies pixels in place.
 */
export function whiten(src: Pixels): Pixels {
  const lum = luminance(src);
  const hist = histogram(lum);
  const total = lum.length;
  const black = percentile(hist, total, 0.01);
  // Paper is usually the majority of a text page; its tone sits around the median.
  let white = percentile(hist, total, 0.5) - 10;
  if (white < black + 48) white = Math.min(255, black + 48);
  const range = white - black;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = ((v - black) / range) * 255;
  const d = src.data;
  for (let p = 0; p < d.length; p += 4) {
    d[p] = lut[d[p]!]!;
    d[p + 1] = lut[d[p + 1]!]!;
    d[p + 2] = lut[d[p + 2]!]!;
  }
  return src;
}

/** Otsu's method: the threshold that best separates ink from paper. */
export function otsuThreshold(lum: Uint8Array): number {
  const hist = histogram(lum);
  const total = lum.length;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v]!;
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let v = 0; v < 256; v++) {
    wB += hist[v]!;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += v * hist[v]!;
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = v;
    }
  }
  return threshold;
}

/**
 * Pack to 1 bit per pixel, rows padded to whole bytes, MSB first.
 * Bit 1 = white, 0 = black (PDF DeviceGray convention).
 */
export function toBilevel(src: Pixels, threshold?: number): Uint8Array {
  const lum = luminance(src);
  const t = threshold ?? otsuThreshold(lum);
  const { width: w, height: h } = src;
  const rowBytes = Math.ceil(w / 8);
  const out = new Uint8Array(rowBytes * h);
  for (let y = 0; y < h; y++) {
    const row = y * rowBytes;
    for (let x = 0; x < w; x++) {
      if (lum[y * w + x]! > t) out[row + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return out;
}
