import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setWasmLoader, type WasmName } from '../core/codec.ts';

const require = createRequire(import.meta.url);

const WASM_FILES: Record<WasmName, string> = {
  jpegDec: '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm',
  jpegEnc: '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm',
  pngDec: '@jsquash/png/codec/pkg/squoosh_png_bg.wasm',
  webpDec: '@jsquash/webp/codec/dec/webp_dec.wasm',
  resize: '@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm',
};

let installed = false;

/** Load jSquash WASM binaries from node_modules. Safe to call more than once. */
export function installNodeWasm(): void {
  if (installed) return;
  installed = true;

  // jSquash returns ImageData, which Node doesn't have.
  if (typeof globalThis.ImageData === 'undefined') {
    (globalThis as { ImageData?: unknown }).ImageData = class ImageData {
      readonly colorSpace = 'srgb';
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    };
  }

  setWasmLoader(async (name) => {
    const bytes = await readFile(require.resolve(WASM_FILES[name]));
    return WebAssembly.compile(bytes);
  });
}
