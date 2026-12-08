import type { Processor } from './convert.ts';
import type { ConvertOptions } from './options.ts';
import type { ImageInput, ProcessedPage } from './process.ts';

/** Minimal adapter over a Node worker_thread or a browser Web Worker. */
export interface PoolWorker {
  post(msg: unknown, transfer: Transferable[]): void;
  onMessage(cb: (msg: PoolResponse) => void): void;
  onError(cb: (err: unknown) => void): void;
  terminate(): void;
}

export type PoolResponse =
  | { id: number; ok: true; page: ProcessedPage }
  | { id: number; ok: false; error: string };

export interface Pool {
  processor: Processor;
  size: number;
  close(): void;
}

/** A fixed set of workers; each runs one image at a time. */
export function createPool(spawn: () => PoolWorker, size: number): Pool {
  interface Slot {
    worker: PoolWorker;
    busy: boolean;
  }
  const pending = new Map<
    number,
    { resolve: (p: ProcessedPage) => void; reject: (e: Error) => void }
  >();
  const queue: Array<() => void> = [];
  const slots: Slot[] = [];
  let nextId = 0;

  for (let i = 0; i < size; i++) {
    const worker = spawn();
    const slot: Slot = { worker, busy: false };
    worker.onMessage((msg) => {
      const job = pending.get(msg.id);
      pending.delete(msg.id);
      slot.busy = false;
      queue.shift()?.();
      if (!job) return;
      if (msg.ok) job.resolve(msg.page);
      else job.reject(new Error(msg.error));
    });
    worker.onError((err) => {
      for (const job of pending.values())
        job.reject(err instanceof Error ? err : new Error(String(err)));
      pending.clear();
    });
    slots.push(slot);
  }

  function acquire(): Promise<Slot> {
    const free = slots.find((s) => !s.busy);
    if (free) {
      free.busy = true;
      return Promise.resolve(free);
    }
    return new Promise((resolve) => {
      queue.push(() => void acquire().then(resolve));
    });
  }

  const processor: Processor = async (input: ImageInput, opts: ConvertOptions) => {
    const slot = await acquire();
    const id = nextId++;
    return new Promise<ProcessedPage>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      // The input bytes aren't needed here any more – hand them over without copying
      // (only when the view owns its whole buffer; otherwise structured clone copies it).
      const b = input.bytes;
      const owns = b.byteOffset === 0 && b.byteLength === b.buffer.byteLength;
      slot.worker.post({ id, input, opts }, owns ? [b.buffer as ArrayBuffer] : []);
    });
  };

  return {
    processor,
    size,
    close() {
      for (const s of slots) s.worker.terminate();
    },
  };
}
