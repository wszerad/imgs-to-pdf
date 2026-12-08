import { decode, encodeJpegBytes, resize } from './codec.ts';
import { computeLayout, type Layout } from './layout.ts';
import type { ConvertOptions, Rotation } from './options.ts';
import { rotate, toBilevel, whiten } from './pixels.ts';
import { formatFromName, sniffFormat } from './sort.ts';

export interface ImageInput {
  name: string;
  bytes: Uint8Array;
  /** Extra clockwise rotation chosen by the user. */
  rotation?: Rotation;
}

/** One finished page, ready to be placed in the PDF. Plain data, safe to post between workers. */
export interface ProcessedPage {
  name: string;
  kind: 'jpeg' | 'bilevel';
  /** JPEG file bytes, or 1-bit packed rows (bilevel). */
  data: Uint8Array;
  width: number;
  height: number;
  layout: Layout;
  inputBytes: number;
}

/** Decode → rotate → resize → (whiten) → encode one image. */
export async function processImage(
  input: ImageInput,
  opts: ConvertOptions,
): Promise<ProcessedPage> {
  const format = sniffFormat(input.bytes) ?? formatFromName(input.name);
  if (!format) throw new Error(`${input.name}: unsupported image format (use JPG, PNG or WebP)`);

  let px = await decode(input.bytes, format);
  px = rotate(px, input.rotation ?? 0);

  const layout = computeLayout(px.width, px.height, opts);
  px = await resize(px, layout.targetWidth, layout.targetHeight);
  if (opts.whiten) px = whiten(px);

  if (opts.mode === 'bw') {
    return {
      name: input.name,
      kind: 'bilevel',
      data: toBilevel(px),
      width: px.width,
      height: px.height,
      layout,
      inputBytes: input.bytes.byteLength,
    };
  }

  const data = await encodeJpegBytes(px, opts.quality, opts.mode === 'gray');
  return {
    name: input.name,
    kind: 'jpeg',
    data,
    width: px.width,
    height: px.height,
    layout,
    inputBytes: input.bytes.byteLength,
  };
}
