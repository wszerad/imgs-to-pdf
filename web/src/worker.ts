import jpegDec from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?url';
import jpegEnc from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url';
import pngDec from '@jsquash/png/codec/pkg/squoosh_png_bg.wasm?url';
import webpDec from '@jsquash/webp/codec/dec/webp_dec.wasm?url';
import resize from '@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm?url';
import { preloadCodecs, setWasmLoader, type WasmName } from '../../src/core/codec.ts';
import type { ConvertOptions } from '../../src/core/options.ts';
import type { PoolResponse } from '../../src/core/pool.ts';
import { processImage, type ImageInput } from '../../src/core/process.ts';

const URLS: Record<WasmName, string> = { jpegDec, jpegEnc, pngDec, webpDec, resize };

// WASM is fetched from this site only (same origin), then compiled once per worker.
setWasmLoader((name) => WebAssembly.compileStreaming(fetch(URLS[name])));

interface Request {
  id: number;
  input: ImageInput;
  opts: ConvertOptions;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Request | 'warmup'>) => void) | null;
  postMessage(msg: unknown, transfer?: Transferable[]): void;
};

ctx.onmessage = async (e) => {
  if (e.data === 'warmup') {
    // Load every codec now, so conversion works even if the connection drops later.
    await preloadCodecs();
    return;
  }
  const { id, input, opts } = e.data;
  try {
    const page = await processImage(input, opts);
    const msg: PoolResponse = { id, ok: true, page };
    ctx.postMessage(msg, [page.data.buffer as ArrayBuffer]);
  } catch (err) {
    const msg: PoolResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    ctx.postMessage(msg);
  }
};
