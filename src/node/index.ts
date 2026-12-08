import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { convert, type ConvertResult, type Progress } from '../core/convert.ts';
import type { ConvertOptions } from '../core/options.ts';
import { createPool, type PoolResponse } from '../core/pool.ts';
import { processImage } from '../core/process.ts';
import { findImages } from './files.ts';
import { installNodeWasm } from './wasm.ts';

export * from '../core/index.ts';
export { findImages } from './files.ts';

export interface ConvertFilesOptions extends Partial<ConvertOptions> {
  /** Output PDF path. */
  output: string;
  recursive?: boolean;
  /** Worker threads. Default: CPU cores − 1 (max 8). 1 = run in this thread. */
  concurrency?: number;
  onProgress?: (p: Progress) => void;
}

export function defaultConcurrency(): number {
  return Math.max(1, Math.min(8, availableParallelism() - 1));
}

/** The built worker sits next to the bundle; when running from sources there is none. */
function workerUrl(): URL | undefined {
  const url = new URL('./worker.js', import.meta.url);
  return url.protocol === 'file:' && existsSync(fileURLToPath(url)) ? url : undefined;
}

/** Convert image files/folders into one PDF on disk. */
export async function convertFiles(
  inputs: readonly string[],
  options: ConvertFilesOptions,
): Promise<ConvertResult & { skipped: string[] }> {
  const { output, recursive, concurrency, onProgress, ...opts } = options;
  const found = await findImages(inputs, { recursive });
  if (found.sources.length === 0) throw new Error('No JPG, PNG or WebP images found');

  const size = Math.min(concurrency ?? defaultConcurrency(), found.sources.length);
  const url = size > 1 ? workerUrl() : undefined;

  let result: ConvertResult;
  if (url) {
    const pool = createPool(() => {
      const w = new Worker(url);
      return {
        post: (msg, transfer) => w.postMessage(msg, transfer as never),
        onMessage: (cb) => w.on('message', (m: PoolResponse) => cb(m)),
        onError: (cb) => w.on('error', cb),
        terminate: () => void w.terminate(),
      };
    }, size);
    try {
      result = await convert(found.sources, opts, {
        processor: pool.processor,
        concurrency: pool.size,
        onProgress,
      });
    } finally {
      pool.close();
    }
  } else {
    installNodeWasm();
    result = await convert(found.sources, opts, { processor: processImage, onProgress });
  }

  await writeFile(output, result.pdf);
  return { ...result, skipped: found.skipped };
}
