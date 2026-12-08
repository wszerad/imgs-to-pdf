import { readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { A4_PT } from '../src/core/layout.ts';
import { convertFiles, findImages } from '../src/node/index.ts';
import { writeFixtures } from './helpers.ts';

const dir = join(import.meta.dirname, 'output', 'fixtures');
const out = join(import.meta.dirname, 'output');

beforeAll(async () => {
  await writeFixtures(dir);
});

afterAll(async () => {
  await rm(out, { recursive: true, force: true });
});

describe('findImages', () => {
  it('finds images in natural order and skips other files', async () => {
    const found = await findImages([dir]);
    expect(found.sources.map((s) => s.name)).toEqual(['page1.jpg', 'page2.png', 'page10.jpg']);
    expect(found.skipped.map((s) => s.split(/[\\/]/).pop())).toEqual(['notes.txt']);
  });
});

describe('convertFiles', () => {
  for (const mode of ['gray', 'color', 'bw'] as const) {
    it(`builds a smaller A4 PDF (${mode})`, async () => {
      const output = join(out, `out-${mode}.pdf`);
      const progress: number[] = [];
      const res = await convertFiles([dir], {
        output,
        mode,
        concurrency: 1,
        onProgress: (p) => progress.push(p.done),
      });

      expect(res.pages).toBe(3);
      expect(progress).toEqual([1, 2, 3]);
      expect(res.outputBytes).toBeLessThan(res.inputBytes);
      expect((await stat(output)).size).toBe(res.outputBytes);

      const pdf = await PDFDocument.load(await readFile(output));
      const sizes = pdf.getPages().map((p) => p.getSize());
      expect(sizes[0]).toEqual({ width: A4_PT.width, height: A4_PT.height });
      // page10 is landscape
      expect(sizes[2]).toEqual({ width: A4_PT.height, height: A4_PT.width });
    });
  }
});
