import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import encodeJpeg, { init as initJpegEnc } from '@jsquash/jpeg/encode.js';
import encodePng, { init as initPngEnc } from '@jsquash/png/encode.js';
import { makePixels, type Pixels } from '../src/core/pixels.ts';
import { installNodeWasm } from '../src/node/wasm.ts';

/** A fake 300 DPI A4 scan: off-white paper with dark "text lines". */
export function fakeScan(width = 2480, height = 3508, seed = 1): Pixels {
  const p = makePixels(width, height);
  const d = p.data;
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < d.length; i += 4) {
    const n = 225 + rnd() * 20; // paper noise
    d[i] = n;
    d[i + 1] = n - 3;
    d[i + 2] = n - 10;
    d[i + 3] = 255;
  }
  const margin = Math.round(width * 0.1);
  const lineH = Math.round(height / 60);
  for (let y = margin; y < height - margin; y += lineH * 2) {
    let x = margin;
    while (x < width - margin) {
      const word = Math.round(width * (0.02 + rnd() * 0.06));
      for (let yy = y; yy < y + lineH && yy < height; yy++) {
        for (let xx = x; xx < Math.min(x + word, width - margin); xx++) {
          if (rnd() < 0.55) {
            const o = (yy * width + xx) * 4;
            d[o] = d[o + 1] = d[o + 2] = 30;
          }
        }
      }
      x += word + Math.round(width * 0.012);
    }
  }
  return p;
}

const require = createRequire(import.meta.url);
const wasm = async (id: string) => WebAssembly.compile(await readFile(require.resolve(id)));

export async function writeFixtures(dir: string): Promise<string[]> {
  installNodeWasm();
  await initJpegEnc(await wasm('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'));
  await initPngEnc((await wasm('@jsquash/png/codec/pkg/squoosh_png_bg.wasm')) as never);
  await mkdir(dir, { recursive: true });
  const files: Array<[string, () => Promise<ArrayBuffer>]> = [
    ['page1.jpg', () => encodeJpeg(fakeScan(2480, 3508, 1) as ImageData, { quality: 92 })],
    ['page2.png', () => encodePng(fakeScan(1240, 1754, 2) as ImageData)],
    ['page10.jpg', () => encodeJpeg(fakeScan(3508, 2480, 3) as ImageData, { quality: 92 })],
  ];
  const out: string[] = [];
  for (const [name, make] of files) {
    const path = join(dir, name);
    await writeFile(path, new Uint8Array(await make()));
    out.push(path);
  }
  await writeFile(join(dir, 'notes.txt'), 'not an image');
  return out;
}
