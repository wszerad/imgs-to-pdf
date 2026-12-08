import { parentPort } from 'node:worker_threads';
import type { ConvertOptions } from '../core/options.ts';
import { processImage, type ImageInput } from '../core/process.ts';
import { installNodeWasm } from './wasm.ts';

export interface WorkerRequest {
  id: number;
  input: ImageInput;
  opts: ConvertOptions;
}

export type WorkerResponse =
  | { id: number; ok: true; page: Awaited<ReturnType<typeof processImage>> }
  | { id: number; ok: false; error: string };

installNodeWasm();

parentPort?.on('message', async ({ id, input, opts }: WorkerRequest) => {
  try {
    const page = await processImage(input, opts);
    const msg: WorkerResponse = { id, ok: true, page };
    parentPort!.postMessage(msg, [page.data.buffer as ArrayBuffer]);
  } catch (e) {
    const msg: WorkerResponse = {
      id,
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
    parentPort!.postMessage(msg);
  }
});
