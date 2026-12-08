import decodeJpeg, { init as initJpegDec } from '@jsquash/jpeg/decode.js';
import encodeJpeg, { init as initJpegEnc } from '@jsquash/jpeg/encode.js';
import decodePng, { init as initPngDec } from '@jsquash/png/decode.js';
import decodeWebp, { init as initWebpDec } from '@jsquash/webp/decode.js';
import resizeImage, { initResize } from '@jsquash/resize';
import type { Pixels } from './pixels.ts';
import type { ImageFormat } from './sort.ts';

/** The WASM binaries the pipeline needs. Each environment knows how to load them. */
export type WasmName = 'jpegDec' | 'jpegEnc' | 'pngDec' | 'webpDec' | 'resize';

export type WasmLoader = (name: WasmName) => Promise<WebAssembly.Module>;

let loader: WasmLoader | undefined;
const ready = new Map<WasmName, Promise<unknown>>();

/** Register how WASM modules are loaded (Node: from disk, browser: fetched from the bundle). */
export function setWasmLoader(fn: WasmLoader): void {
  loader = fn;
  ready.clear();
}

function ensure(name: WasmName): Promise<unknown> {
  let p = ready.get(name);
  if (!p) {
    if (!loader) throw new Error('No WASM loader registered. Call setWasmLoader() first.');
    p = loader(name).then((mod) => {
      switch (name) {
        case 'jpegDec':
          return initJpegDec(mod);
        case 'jpegEnc':
          return initJpegEnc(mod);
        case 'pngDec':
          return initPngDec(mod as never);
        case 'webpDec':
          return initWebpDec(mod as never);
        case 'resize':
          return initResize(mod as never);
      }
    });
    ready.set(name, p);
  }
  return p;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : (bytes.slice().buffer as ArrayBuffer);
}

/** Decode to RGBA. JPEG EXIF orientation is applied. */
export async function decode(bytes: Uint8Array, format: ImageFormat): Promise<Pixels> {
  const buf = toArrayBuffer(bytes);
  switch (format) {
    case 'jpeg':
      await ensure('jpegDec');
      return decodeJpeg(buf, { preserveOrientation: true });
    case 'png':
      await ensure('pngDec');
      return decodePng(buf);
    case 'webp':
      await ensure('webpDec');
      return decodeWebp(buf);
  }
}

export async function resize(src: Pixels, width: number, height: number): Promise<Pixels> {
  if (src.width === width && src.height === height) return src;
  await ensure('resize');
  return resizeImage(src as ImageData, {
    width,
    height,
    method: 'lanczos3',
    fitMethod: 'stretch',
    premultiply: false,
    linearRGB: false,
  });
}

export async function encodeJpegBytes(
  src: Pixels,
  quality: number,
  grayscale: boolean,
): Promise<Uint8Array> {
  await ensure('jpegEnc');
  const buf = await encodeJpeg(src as ImageData, {
    quality,
    progressive: false,
    optimize_coding: true,
    // MozJpegColorSpace: 1 = GRAYSCALE, 3 = YCbCr
    color_space: grayscale ? 1 : 3,
  });
  return new Uint8Array(buf);
}

/** Load and initialise every codec up front (e.g. so the page keeps working offline). */
export async function preloadCodecs(): Promise<void> {
  await Promise.all((['jpegDec', 'jpegEnc', 'pngDec', 'webpDec', 'resize'] as const).map(ensure));
}
