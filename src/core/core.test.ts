import { describe, expect, it } from 'vite-plus/test';
import { A4_PT, computeLayout } from './layout.ts';
import { resolveOptions } from './options.ts';
import { makePixels, otsuThreshold, rotate, toBilevel, whiten } from './pixels.ts';
import { formatFromName, naturalCompare, sniffFormat, sortNatural } from './sort.ts';

describe('computeLayout', () => {
  it('downscales a 300 DPI A4 scan to 150 DPI', () => {
    const l = computeLayout(2480, 3508, { dpi: 150, page: 'a4', margin: 0 });
    expect(l.targetWidth).toBe(1240);
    expect(l.targetHeight).toBe(1754);
    expect(l.pageWidth).toBe(A4_PT.width);
    expect(l.pageHeight).toBe(A4_PT.height);
  });

  it('never upscales small images', () => {
    const l = computeLayout(600, 800, { dpi: 300, page: 'a4', margin: 0 });
    expect(l.targetWidth).toBe(600);
    expect(l.targetHeight).toBe(800);
  });

  it('uses a landscape page for wide images and centres them', () => {
    const l = computeLayout(4000, 1000, { dpi: 150, page: 'a4', margin: 0 });
    expect(l.pageWidth).toBe(A4_PT.height);
    expect(l.pageHeight).toBe(A4_PT.width);
    expect(l.drawWidth).toBeCloseTo(A4_PT.height);
    expect(l.y).toBeGreaterThan(0);
    expect(l.x).toBeCloseTo(0);
  });

  it('applies margins', () => {
    const l = computeLayout(2480, 3508, { dpi: 150, page: 'a4', margin: 10 });
    const m = (10 / 25.4) * 72;
    expect(l.x).toBeGreaterThanOrEqual(m - 0.01);
    expect(l.y).toBeGreaterThanOrEqual(m - 0.01);
  });

  it('fit mode sizes the page to the image', () => {
    const l = computeLayout(1240, 1754, { dpi: 150, page: 'fit', margin: 5 });
    expect(l.pageWidth).toBeCloseTo((1240 / 150) * 72);
    expect(l.x).toBe(0);
  });
});

describe('options', () => {
  it('fills defaults', () => {
    expect(resolveOptions()).toMatchObject({ dpi: 150, mode: 'gray', quality: 70, page: 'a4' });
  });
  it('rejects bad values', () => {
    expect(() => resolveOptions({ quality: 0 })).toThrow(/quality/);
    expect(() => resolveOptions({ dpi: 5 })).toThrow(/dpi/);
    expect(() => resolveOptions({ mode: 'sepia' as never })).toThrow(/mode/);
  });
  it('ignores undefined fields', () => {
    expect(resolveOptions({ dpi: undefined }).dpi).toBe(150);
  });
});

describe('sorting and formats', () => {
  it('sorts naturally', () => {
    const names = ['page10.jpg', 'page2.jpg', 'Page1.jpg'];
    expect(sortNatural(names, (n) => n)).toEqual(['Page1.jpg', 'page2.jpg', 'page10.jpg']);
    expect(naturalCompare('scan 9', 'scan 10')).toBeLessThan(0);
  });
  it('detects formats', () => {
    expect(formatFromName('A.JPEG')).toBe('jpeg');
    expect(formatFromName('a.tiff')).toBeUndefined();
    expect(sniffFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniffFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe('png');
  });
});

describe('pixels', () => {
  const px = () => {
    // 2×1: red, green
    const p = makePixels(2, 1);
    p.data.set([255, 0, 0, 255, 0, 255, 0, 255]);
    return p;
  };

  it('rotates 90° clockwise', () => {
    const r = rotate(px(), 90);
    expect([r.width, r.height]).toEqual([1, 2]);
    expect(Array.from(r.data.slice(0, 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(r.data.slice(4, 8))).toEqual([0, 255, 0, 255]);
  });

  it('rotates 180° and 270°', () => {
    expect(Array.from(rotate(px(), 180).data.slice(0, 4))).toEqual([0, 255, 0, 255]);
    const r = rotate(px(), 270);
    expect([r.width, r.height]).toEqual([1, 2]);
    expect(Array.from(r.data.slice(0, 4))).toEqual([0, 255, 0, 255]);
  });

  it('finds a threshold between ink and paper', () => {
    const lum = new Uint8Array(1000).fill(230);
    lum.fill(30, 0, 100);
    const t = otsuThreshold(lum);
    expect(t).toBeGreaterThanOrEqual(30);
    expect(t).toBeLessThan(230);
  });

  it('packs 1-bit rows MSB first with white = 1', () => {
    const p = makePixels(10, 1);
    for (let x = 0; x < 10; x++) {
      const v = x === 0 || x === 9 ? 0 : 255;
      p.data.set([v, v, v, 255], x * 4);
    }
    const bits = toBilevel(p, 128);
    expect(bits.length).toBe(2);
    expect(bits[0]).toBe(0b0111_1111);
    expect(bits[1]).toBe(0b1000_0000);
  });

  it('whiten turns grey paper white', () => {
    const p = makePixels(100, 1);
    for (let x = 0; x < 100; x++) {
      const v = x < 10 ? 40 : 200;
      p.data.set([v, v, v, 255], x * 4);
    }
    whiten(p);
    expect(p.data[50 * 4]).toBe(255);
    expect(p.data[0]).toBe(0);
  });
});
