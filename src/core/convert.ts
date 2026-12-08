import { resolveOptions, type ConvertOptions, type Rotation } from './options.ts';
import { buildPdf } from './pdf.ts';
import type { ImageInput, ProcessedPage } from './process.ts';

/** An image that is read only when it's its turn, so big folders don't fill memory. */
export interface ImageSource {
  name: string;
  rotation?: Rotation;
  read(): Promise<Uint8Array>;
}

/** Processes one image: `processImage` in this thread, or a worker pool. */
export type Processor = (input: ImageInput, opts: ConvertOptions) => Promise<ProcessedPage>;

export interface Progress {
  done: number;
  total: number;
  /** Name of the image that just finished. */
  name: string;
}

export interface ConvertResult {
  pdf: Uint8Array;
  pages: number;
  inputBytes: number;
  outputBytes: number;
}

export interface ConvertRunOptions {
  /** Usually `processImage` (same thread) or a worker pool's processor. */
  processor: Processor;
  /** How many images are processed at once (should match the processor's capacity). */
  concurrency?: number;
  onProgress?: (p: Progress) => void;
  signal?: AbortSignal;
}

export async function convert(
  sources: readonly ImageSource[],
  options: Partial<ConvertOptions> = {},
  run: ConvertRunOptions,
): Promise<ConvertResult> {
  if (sources.length === 0) throw new Error('No images to convert');
  const opts = resolveOptions(options);
  const { processor } = run;
  const concurrency = Math.max(1, Math.min(run.concurrency ?? 1, sources.length));

  const results: ProcessedPage[] = [];
  let next = 0;
  let done = 0;

  async function lane(): Promise<void> {
    while (next < sources.length) {
      run.signal?.throwIfAborted();
      const i = next++;
      const src = sources[i]!;
      const bytes = await src.read();
      const page = await processor({ name: src.name, bytes, rotation: src.rotation }, opts);
      results[i] = page;
      done++;
      run.onProgress?.({ done, total: sources.length, name: src.name });
    }
  }

  await Promise.all(Array.from({ length: concurrency }, lane));
  run.signal?.throwIfAborted();

  const pdf = await buildPdf(results, { title: opts.title });
  return {
    pdf,
    pages: results.length,
    inputBytes: results.reduce((s, p) => s + p.inputBytes, 0),
    outputBytes: pdf.byteLength,
  };
}
