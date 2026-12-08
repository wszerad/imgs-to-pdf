import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join, relative, resolve } from 'node:path';
import type { ImageSource } from '../core/convert.ts';
import { SUPPORTED_EXTENSIONS, naturalCompare } from '../core/sort.ts';

export interface FoundImages {
  sources: ImageSource[];
  /** Files that were skipped because their format isn't supported. */
  skipped: string[];
  totalBytes: number;
}

const isSupported = (file: string) =>
  (SUPPORTED_EXTENSIONS as readonly string[]).includes(extname(file).toLowerCase());

const IGNORED = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

async function walk(dir: string, recursive: boolean, out: string[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (e.name.startsWith('.') || IGNORED.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (recursive) await walk(full, recursive, out);
    } else if (e.isFile()) {
      out.push(full);
    }
  }
}

/**
 * Collect images from files and/or folders. Folder contents are naturally
 * sorted by relative path ("2.jpg" before "10.jpg"); explicit files keep their order.
 */
export async function findImages(
  inputs: readonly string[],
  opts: { recursive?: boolean } = {},
): Promise<FoundImages> {
  const files: string[] = [];
  const skipped: string[] = [];

  for (const input of inputs) {
    const path = resolve(input);
    const s = await stat(path).catch(() => undefined);
    if (!s) throw new Error(`Not found: ${input}`);
    if (s.isDirectory()) {
      const inDir: string[] = [];
      await walk(path, opts.recursive ?? false, inDir);
      inDir.sort((a, b) => naturalCompare(relative(path, a), relative(path, b)));
      for (const f of inDir) (isSupported(f) ? files : skipped).push(f);
    } else {
      (isSupported(path) ? files : skipped).push(path);
    }
  }

  let totalBytes = 0;
  const sources: ImageSource[] = [];
  for (const f of files) {
    totalBytes += (await stat(f)).size;
    sources.push({
      name: basename(f),
      read: async () => new Uint8Array(await readFile(f)),
    });
  }
  return { sources, skipped, totalBytes };
}
