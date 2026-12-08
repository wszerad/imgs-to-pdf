export type ColorMode = 'color' | 'gray' | 'bw';
export type PageMode = 'a4' | 'fit';
export type Rotation = 0 | 90 | 180 | 270;

export interface ConvertOptions {
  /** Target resolution of the page images, in dots per inch. Images are never upscaled. */
  dpi: number;
  /** color: keep colour, gray: 8-bit grayscale JPEG, bw: 1-bit black & white (lossless, Flate). */
  mode: ColorMode;
  /** JPEG quality 1–100 (ignored for bw). */
  quality: number;
  /** a4: every page is A4 (portrait/landscape follows the image). fit: page = image size. */
  page: PageMode;
  /** Page margin in millimetres (a4 mode only). */
  margin: number;
  /** Stretch levels so paper becomes white and ink dark. Helps scans compress much better. */
  whiten: boolean;
  /** PDF title metadata. */
  title?: string;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  dpi: 150,
  mode: 'gray',
  quality: 70,
  page: 'a4',
  margin: 0,
  whiten: false,
};

export const PRESETS = {
  small: { dpi: 150, mode: 'bw', quality: 70, whiten: true },
  balanced: { dpi: 150, mode: 'gray', quality: 70, whiten: false },
  high: { dpi: 200, mode: 'gray', quality: 80, whiten: false },
  color: { dpi: 150, mode: 'color', quality: 75, whiten: false },
} as const satisfies Record<string, Partial<ConvertOptions>>;

export type PresetName = keyof typeof PRESETS;

export const PRESET_LABELS: Record<PresetName, string> = {
  small: 'Small – 150 DPI, black & white',
  balanced: 'Balanced – 150 DPI, grayscale, quality 70',
  high: 'High – 200 DPI, grayscale, quality 80',
  color: 'Color – 150 DPI, colour, quality 75',
};

/** Merge partial options over defaults and validate them. Throws on invalid input. */
export function resolveOptions(partial: Partial<ConvertOptions> = {}): ConvertOptions {
  const o: ConvertOptions = { ...DEFAULT_OPTIONS };
  for (const [k, v] of Object.entries(partial)) {
    if (v !== undefined) (o as unknown as Record<string, unknown>)[k] = v;
  }
  if (!Number.isFinite(o.dpi) || o.dpi < 36 || o.dpi > 1200) {
    throw new Error(`dpi must be between 36 and 1200 (got ${o.dpi})`);
  }
  if (!Number.isFinite(o.quality) || o.quality < 1 || o.quality > 100) {
    throw new Error(`quality must be between 1 and 100 (got ${o.quality})`);
  }
  if (!['color', 'gray', 'bw'].includes(o.mode)) {
    throw new Error(`mode must be color, gray or bw (got ${o.mode})`);
  }
  if (!['a4', 'fit'].includes(o.page)) {
    throw new Error(`page must be a4 or fit (got ${o.page})`);
  }
  if (!Number.isFinite(o.margin) || o.margin < 0 || o.margin > 50) {
    throw new Error(`margin must be between 0 and 50 mm (got ${o.margin})`);
  }
  o.dpi = Math.round(o.dpi);
  o.quality = Math.round(o.quality);
  return o;
}
