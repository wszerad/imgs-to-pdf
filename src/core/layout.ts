import type { PageMode } from './options.ts';

export const PT_PER_INCH = 72;
export const MM_PER_INCH = 25.4;
/** A4 in PDF points (1/72 inch). */
export const A4_PT = { width: 595.28, height: 841.89 } as const;

export interface Layout {
  /** Pixel size the image should be resized to (never larger than the source). */
  targetWidth: number;
  targetHeight: number;
  /** Page size in points. */
  pageWidth: number;
  pageHeight: number;
  /** Image placement on the page, in points (origin bottom-left). */
  x: number;
  y: number;
  drawWidth: number;
  drawHeight: number;
}

/**
 * Work out the output pixel size and the page geometry for one image.
 *
 * a4:  page is A4, rotated to landscape when the image is wider than tall.
 *      The image is scaled to fit inside the margins and centred.
 * fit: the image is limited to the A4 area at the given DPI, and the page
 *      takes the image's size.
 */
export function computeLayout(
  srcWidth: number,
  srcHeight: number,
  opts: { dpi: number; page: PageMode; margin: number },
): Layout {
  if (srcWidth <= 0 || srcHeight <= 0) throw new Error('Image has no pixels');
  const landscape = srcWidth > srcHeight;
  const a4w = landscape ? A4_PT.height : A4_PT.width;
  const a4h = landscape ? A4_PT.width : A4_PT.height;
  const marginPt = opts.page === 'a4' ? (opts.margin / MM_PER_INCH) * PT_PER_INCH : 0;
  const boxW = Math.max(1, a4w - 2 * marginPt);
  const boxH = Math.max(1, a4h - 2 * marginPt);

  // Size of the image on the page in points: fit into the box, keep aspect ratio.
  const fit = Math.min(boxW / srcWidth, boxH / srcHeight);
  const drawWidth = srcWidth * fit;
  const drawHeight = srcHeight * fit;

  // Pixel size for that physical size at the requested DPI; only ever downscale.
  const pxPerPt = opts.dpi / PT_PER_INCH;
  const scale = Math.min(1, (drawWidth * pxPerPt) / srcWidth);
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  if (opts.page === 'fit') {
    // Page is exactly the image size (at the DPI of the output pixels).
    const w = (targetWidth / opts.dpi) * PT_PER_INCH;
    const h = (targetHeight / opts.dpi) * PT_PER_INCH;
    return {
      targetWidth,
      targetHeight,
      pageWidth: w,
      pageHeight: h,
      x: 0,
      y: 0,
      drawWidth: w,
      drawHeight: h,
    };
  }

  return {
    targetWidth,
    targetHeight,
    pageWidth: a4w,
    pageHeight: a4h,
    x: (a4w - drawWidth) / 2,
    y: (a4h - drawHeight) / 2,
    drawWidth,
    drawHeight,
  };
}
