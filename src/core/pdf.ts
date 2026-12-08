import {
  PDFDocument,
  PDFName,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import type { ProcessedPage } from './process.ts';

const PRODUCER = 'imgs-to-pdf';

/** Assemble processed pages (in the given order) into a PDF file. */
export async function buildPdf(
  pages: readonly ProcessedPage[],
  meta: { title?: string } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setProducer(PRODUCER);
  doc.setCreator(PRODUCER);
  if (meta.title) doc.setTitle(meta.title);

  for (const p of pages) {
    const { layout } = p;
    const page = doc.addPage([layout.pageWidth, layout.pageHeight]);

    if (p.kind === 'jpeg') {
      // pdf-lib stores JPEG bytes as-is (DCTDecode) – no re-encoding.
      const img = await doc.embedJpg(p.data);
      page.drawImage(img, {
        x: layout.x,
        y: layout.y,
        width: layout.drawWidth,
        height: layout.drawHeight,
      });
      continue;
    }

    // 1-bit image XObject, Flate-compressed.
    const stream = doc.context.flateStream(p.data, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: p.width,
      Height: p.height,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 1,
    });
    const ref = doc.context.register(stream);
    const name = page.node.newXObject('Im', ref);
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(layout.drawWidth, 0, 0, layout.drawHeight, layout.x, layout.y),
      drawObject(name as PDFName),
      popGraphicsState(),
    );
  }

  return doc.save({ useObjectStreams: true });
}
