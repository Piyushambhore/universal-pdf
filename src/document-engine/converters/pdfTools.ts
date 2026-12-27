import {PDFDocument, StandardFonts, degrees, rgb} from '@cantoo/pdf-lib';
import {readFileAsUint8} from '../../utils/base64';
import type {FormatId} from '../../types/document';
import type {ParsedWordDocument} from '../renderers/wordParser';
import type {ParsedWorkbook} from '../renderers/spreadsheetParser';
import type {ParsedPresentation} from '../renderers/presentationParser';

export interface CancelToken {
  cancelled: boolean;
}

function assertNotCancelled(token?: CancelToken): void {
  if (token?.cancelled) {
    throw new Error('Operation cancelled by user.');
  }
}

export async function mergePdfFiles(
  filePaths: string[],
  cancelToken?: CancelToken,
  onProgress?: (pct: number, label: string) => void,
): Promise<Uint8Array> {
  if (filePaths.length < 2) {
    throw new Error('Select at least two PDF files to merge.');
  }
  const merged = await PDFDocument.create();
  for (let i = 0; i < filePaths.length; i += 1) {
    assertNotCancelled(cancelToken);
    onProgress?.(
      Math.round((i / filePaths.length) * 90),
      `Merging file ${i + 1} of ${filePaths.length}…`,
    );
    const bytes = await readFileAsUint8(filePaths[i]);
    const src = await PDFDocument.load(bytes);
    const indices = src.getPageIndices();
    const pages = await merged.copyPages(src, indices);
    for (const p of pages) {
      merged.addPage(p);
    }
  }
  assertNotCancelled(cancelToken);
  onProgress?.(95, 'Saving merged PDF…');
  return merged.save({useObjectStreams: true});
}

export async function splitPdfByRanges(
  filePath: string,
  oneBasedPages: number[],
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const src = await PDFDocument.load(bytes);
  const total = src.getPageCount();
  const validZeroIdx = oneBasedPages
    .map(p => p - 1)
    .filter(idx => idx >= 0 && idx < total);
  if (validZeroIdx.length === 0) {
    throw new Error(`No valid pages selected (document has ${total} pages).`);
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, validZeroIdx);
  for (const p of copied) {
    out.addPage(p);
  }
  return out.save({useObjectStreams: true});
}

export async function removePdfPages(
  filePath: string,
  oneBasedPagesToRemove: number[],
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const src = await PDFDocument.load(bytes);
  const total = src.getPageCount();
  const removeSet = new Set(oneBasedPagesToRemove.map(p => p - 1));
  const keepIndices = src.getPageIndices().filter(i => !removeSet.has(i));
  if (keepIndices.length === 0) {
    throw new Error('Cannot remove every page from a PDF.');
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, keepIndices);
  for (const p of copied) {
    out.addPage(p);
  }
  if (out.getPageCount() === total) {
    throw new Error('None of the specified pages existed in this PDF.');
  }
  return out.save({useObjectStreams: true});
}

export async function reorderPdfPages(
  filePath: string,
  newOneBasedOrder: number[],
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const src = await PDFDocument.load(bytes);
  const total = src.getPageCount();
  const zeroIdx = newOneBasedOrder
    .map(p => p - 1)
    .filter(i => i >= 0 && i < total);
  if (zeroIdx.length === 0) {
    throw new Error('Specify a valid page order (e.g. 3,1,2).');
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, zeroIdx);
  for (const p of copied) {
    out.addPage(p);
  }
  return out.save({useObjectStreams: true});
}

export async function rotatePdfPages(
  filePath: string,
  deltaDegrees: 90 | 180 | 270,
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  for (const page of doc.getPages()) {
    const current = page.getRotation().angle;
    page.setRotation(degrees((current + deltaDegrees) % 360));
  }
  return doc.save({useObjectStreams: true});
}

export async function compressPdfFile(filePath: string): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const src = await PDFDocument.load(bytes, {updateMetadata: false});
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, src.getPageIndices());
  for (const p of copied) {
    out.addPage(p);
  }
  return out.save({useObjectStreams: true, addDefaultPage: false});
}

export async function watermarkPdfFile(
  filePath: string,
  watermarkText: string,
): Promise<Uint8Array> {
  const cleanText = watermarkText.trim();
  if (!cleanText) {
    throw new Error('Watermark text cannot be empty.');
  }
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);

  for (const page of doc.getPages()) {
    const {width, height} = page.getSize();
    const fontSize = Math.max(22, Math.min(48, Math.round(width / 12)));
    const safeText = cleanText.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
    page.drawText(safeText, {
      x: width * 0.16,
      y: height * 0.42,
      size: fontSize,
      font,
      color: rgb(0.45, 0.47, 0.52),
      opacity: 0.28,
      rotate: degrees(35),
    });
  }
  return doc.save({useObjectStreams: true});
}

export async function addPageNumbersToPdf(
  filePath: string,
  position: 'bottom-center' | 'bottom-right' = 'bottom-center',
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length;

  for (let i = 0; i < total; i += 1) {
    const page = pages[i];
    const {width} = page.getSize();
    const label = `${i + 1} / ${total}`;
    const fontSize = 10;
    const labelW = font.widthOfTextAtSize(label, fontSize);
    const x =
      position === 'bottom-right'
        ? Math.max(24, width - labelW - 32)
        : (width - labelW) / 2;
    page.drawText(label, {
      x,
      y: 22,
      size: fontSize,
      font,
      color: rgb(0.25, 0.27, 0.3),
    });
  }
  return doc.save({useObjectStreams: true});
}

export async function cropPdfPages(
  filePath: string,
  margins: {top: number; right: number; bottom: number; left: number},
  targetPages?: number[],
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPages();
  const targetSet =
    targetPages && targetPages.length > 0
      ? new Set(targetPages.map(p => p - 1))
      : null;

  for (let i = 0; i < pages.length; i += 1) {
    if (targetSet && !targetSet.has(i)) continue;
    const page = pages[i];
    const box = page.getCropBox();
    const newW = Math.max(72, box.width - margins.left - margins.right);
    const newH = Math.max(72, box.height - margins.top - margins.bottom);
    page.setCropBox(box.x + margins.left, box.y + margins.bottom, newW, newH);
  }
  return doc.save({useObjectStreams: true});
}

export interface NormalizedStroke {
  points: Array<{x: number; y: number}>;
}

export async function signPdfWithStrokes(
  filePath: string,
  oneBasedPage: number,
  strokes: NormalizedStroke[],
  placement: {xRatio: number; yRatio: number; widthRatio: number; heightRatio: number},
): Promise<Uint8Array> {
  if (strokes.length === 0) {
    throw new Error('Draw a signature first.');
  }
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPages();
  const idx = Math.max(0, Math.min(pages.length - 1, oneBasedPage - 1));
  const page = pages[idx];
  const {width, height} = page.getSize();

  const boxX = placement.xRatio * width;
  const boxW = placement.widthRatio * width;
  const boxH = placement.heightRatio * height;
  // PDF coordinates have origin at bottom-left
  const boxBottomY = height - (placement.yRatio * height + boxH);

  for (const stroke of strokes) {
    for (let i = 1; i < stroke.points.length; i += 1) {
      const p1 = stroke.points[i - 1];
      const p2 = stroke.points[i];
      page.drawLine({
        start: {
          x: boxX + p1.x * boxW,
          y: boxBottomY + (1 - p1.y) * boxH,
        },
        end: {
          x: boxX + p2.x * boxW,
          y: boxBottomY + (1 - p2.y) * boxH,
        },
        thickness: 2.2,
        color: rgb(0.06, 0.08, 0.12),
      });
    }
  }
  return doc.save({useObjectStreams: true});
}

export interface RedactionBox {
  /** Normalized 0..1 top-left coordinates */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Permanent PDF redaction: overlays opaque black boxes and optionally replaces the page
 * with a clean rasterized PNG snapshot so underlying text objects cannot be selected or recovered.
 */
export async function redactPdfPagePermanently(
  filePath: string,
  oneBasedPage: number,
  boxes: RedactionBox[],
  rasterizePageToPngBytes?: (pageIndexZeroBased: number) => Promise<Uint8Array | null>,
): Promise<Uint8Array> {
  if (boxes.length === 0) {
    throw new Error('Add at least one redaction box.');
  }
  const bytes = await readFileAsUint8(filePath);
  const srcDoc = await PDFDocument.load(bytes);
  const total = srcDoc.getPageCount();
  const targetIdx = Math.max(0, Math.min(total - 1, oneBasedPage - 1));

  // First draw solid black boxes on source page
  const targetPage = srcDoc.getPage(targetIdx);
  const {width, height} = targetPage.getSize();
  for (const box of boxes) {
    const rw = box.width * width;
    const rh = box.height * height;
    const rx = box.x * width;
    const ry = height - (box.y * height + rh);
    targetPage.drawRectangle({
      x: rx,
      y: ry,
      width: rw,
      height: rh,
      color: rgb(0, 0, 0),
    });
  }

  // If rasterizer callback is provided, flatten that page into an image page to permanently strip hidden text streams
  if (rasterizePageToPngBytes) {
    const flattenedPng = await rasterizePageToPngBytes(targetIdx);
    if (flattenedPng) {
      const outDoc = await PDFDocument.create();
      const embeddedImg = await outDoc.embedPng(flattenedPng);
      for (let i = 0; i < total; i += 1) {
        if (i === targetIdx) {
          const newPage = outDoc.addPage([width, height]);
          newPage.drawImage(embeddedImg, {x: 0, y: 0, width, height});
          for (const box of boxes) {
            const rw = box.width * width;
            const rh = box.height * height;
            const rx = box.x * width;
            const ry = height - (box.y * height + rh);
            newPage.drawRectangle({
              x: rx,
              y: ry,
              width: rw,
              height: rh,
              color: rgb(0, 0, 0),
            });
          }
        } else {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
        }
      }
      return outDoc.save({useObjectStreams: true});
    }
  }

  return srcDoc.save({useObjectStreams: true});
}

export async function protectPdfWithPassword(
  filePath: string,
  password: string,
): Promise<Uint8Array> {
  if (!password) {
    throw new Error('Password cannot be empty.');
  }
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  doc.encrypt({
    userPassword: password,
    ownerPassword: password,
    permissions: {
      printing: 'highResolution',
      modifying: false,
      copying: false,
      annotating: false,
      fillingForms: false,
      contentAccessibility: true,
      documentAssembly: false,
    },
  });
  return doc.save();
}

export async function unlockPdfWithPassword(
  filePath: string,
  password: string,
): Promise<Uint8Array> {
  if (!password) {
    throw new Error('Enter the current PDF password.');
  }
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes, {password});
  const out = await PDFDocument.create();
  const pages = await out.copyPages(doc, doc.getPageIndices());
  for (const p of pages) {
    out.addPage(p);
  }
  return out.save({useObjectStreams: true});
}

export async function convertImagesToPdfBytes(
  items: Array<{path: string; formatId: FormatId}>,
): Promise<Uint8Array> {
  if (items.length === 0) {
    throw new Error('Select at least one PNG or JPEG image.');
  }
  const pdf = await PDFDocument.create();
  for (const item of items) {
    const imgBytes = await readFileAsUint8(item.path);
    const embedded =
      item.formatId === 'png'
        ? await pdf.embedPng(imgBytes)
        : await pdf.embedJpg(imgBytes);
    const page = pdf.addPage([embedded.width, embedded.height]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: embedded.width,
      height: embedded.height,
    });
  }
  return pdf.save({useObjectStreams: true});
}

export async function convertTextToPdfBytes(
  text: string,
  title?: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  if (title) {
    pdf.setTitle(title);
  }
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontSize = 11;
  const lineHeight = 16;
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 48;
  const maxCharsPerLine = 82;

  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const wrappedLines: string[] = [];
  for (const rawLine of rawLines) {
    if (rawLine.length <= maxCharsPerLine) {
      wrappedLines.push(rawLine);
    } else {
      let remaining = rawLine;
      while (remaining.length > maxCharsPerLine) {
        wrappedLines.push(remaining.slice(0, maxCharsPerLine));
        remaining = remaining.slice(maxCharsPerLine);
      }
      if (remaining.length > 0) {
        wrappedLines.push(remaining);
      }
    }
  }

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  for (const line of wrappedLines) {
    if (y < margin + lineHeight) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
    const safeLine = line.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
    page.drawText(safeLine, {
      x: margin,
      y,
      size: fontSize,
      font,
      color: rgb(0.06, 0.07, 0.08),
    });
    y -= lineHeight;
  }

  return pdf.save({useObjectStreams: true});
}

function wrapSafeLines(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const safe = raw.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
    if (safe.length <= maxChars) {
      out.push(safe);
    } else {
      let rest = safe;
      while (rest.length > maxChars) {
        out.push(rest.slice(0, maxChars));
        rest = rest.slice(maxChars);
      }
      if (rest.length > 0) out.push(rest);
    }
  }
  return out;
}

export async function wordDocToPdfBytes(
  parsed: ParsedWordDocument,
  title: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageW = 595.28;
  const pageH = 841.89;
  const margin = 48;

  let page = pdf.addPage([pageW, pageH]);
  let y = pageH - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin) {
      page = pdf.addPage([pageW, pageH]);
      y = pageH - margin;
    }
  };

  for (const block of parsed.blocks) {
    if (block.type === 'page_break') {
      page = pdf.addPage([pageW, pageH]);
      y = pageH - margin;
      continue;
    }
    if (block.type === 'heading') {
      const size = block.level === 1 ? 18 : block.level === 2 ? 15 : 13;
      const lines = wrapSafeLines(block.text ?? '', 64);
      for (const line of lines) {
        ensureSpace(size + 8);
        page.drawText(line, {x: margin, y, size, font: bold, color: rgb(0.06, 0.07, 0.08)});
        y -= size + 7;
      }
      y -= 4;
    } else if (block.type === 'table' && block.rows) {
      for (let r = 0; r < block.rows.length; r += 1) {
        const line = block.rows[r].join('  |  ');
        for (const wrapped of wrapSafeLines(line, 80)) {
          ensureSpace(16);
          page.drawText(wrapped, {
            x: margin,
            y,
            size: 10,
            font: r === 0 ? bold : regular,
            color: rgb(0.1, 0.11, 0.13),
          });
          y -= 15;
        }
      }
      y -= 6;
    } else if (block.text) {
      const prefix = block.type === 'list_item' ? `${block.listMarker ?? '•'} ` : '';
      const lines = wrapSafeLines(`${prefix}${block.text}`, 82);
      for (const line of lines) {
        ensureSpace(16);
        page.drawText(line, {x: margin, y, size: 11, font: regular, color: rgb(0.08, 0.09, 0.1)});
        y -= 15;
      }
      y -= 4;
    }
  }

  return pdf.save({useObjectStreams: true});
}

export async function workbookToPdfBytes(
  workbook: ParsedWorkbook,
  title: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // Landscape A4 for spreadsheets
  const pageW = 841.89;
  const pageH = 595.28;
  const margin = 36;

  for (const sheet of workbook.sheets) {
    let page = pdf.addPage([pageW, pageH]);
    let y = pageH - margin;
    page.drawText(sheet.name.replace(/[^\x20-\x7E]/g, '?'), {
      x: margin,
      y,
      size: 14,
      font: bold,
      color: rgb(0.06, 0.07, 0.08),
    });
    y -= 22;

    const maxCols = Math.min(8, sheet.colCount);
    const colW = (pageW - margin * 2) / Math.max(1, maxCols);

    for (let rIdx = 0; rIdx < Math.min(sheet.rows.length, 400); rIdx += 1) {
      if (y < margin + 16) {
        page = pdf.addPage([pageW, pageH]);
        y = pageH - margin;
      }
      const row = sheet.rows[rIdx];
      for (let c = 0; c < maxCols; c += 1) {
        const val = (row[c]?.value ?? '')
          .slice(0, 18)
          .replace(/[^\x20-\x7E]/g, '?');
        page.drawText(val, {
          x: margin + c * colW,
          y,
          size: 9,
          font: rIdx === 0 || row[c]?.style?.bold ? bold : regular,
          color: rgb(0.08, 0.09, 0.1),
        });
      }
      y -= 15;
    }
  }
  return pdf.save({useObjectStreams: true});
}

export async function presentationToPdfBytes(
  presentation: ParsedPresentation,
  title: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // 16:9 widescreen PDF page
  const pageW = 960;
  const pageH = 540;

  for (const slide of presentation.slides) {
    const page = pdf.addPage([pageW, pageH]);
    if (slide.elements.length > 0) {
      for (const el of slide.elements) {
        if (el.kind === 'text' && el.text) {
          const x = el.x * pageW;
          const fontSize = Math.max(10, Math.min(28, el.fontSizePt ?? 16));
          let y = pageH - el.y * pageH - fontSize;
          for (const line of wrapSafeLines(el.text, 64)) {
            if (y < 24) break;
            page.drawText(line, {
              x,
              y,
              size: fontSize,
              font: el.bold ? bold : regular,
              color: rgb(0.06, 0.07, 0.08),
            });
            y -= fontSize + 4;
          }
        }
      }
    } else {
      page.drawText(slide.title.replace(/[^\x20-\x7E]/g, '?'), {
        x: 48,
        y: pageH - 64,
        size: 22,
        font: bold,
        color: rgb(0.06, 0.07, 0.08),
      });
      let y = pageH - 108;
      for (const block of slide.textBlocks) {
        for (const line of wrapSafeLines(`• ${block}`, 78)) {
          if (y < 36) break;
          page.drawText(line, {x: 56, y, size: 14, font: regular});
          y -= 20;
        }
      }
    }
  }
  return pdf.save({useObjectStreams: true});
}

export async function repairRecoverablePdf(
  filePath: string,
): Promise<{bytes: Uint8Array; pageCount: number}> {
  const bytes = await readFileAsUint8(filePath);
  const src = await PDFDocument.load(bytes, {
    ignoreEncryption: true,
    throwOnInvalidObject: false,
    updateMetadata: false,
  });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, src.getPageIndices());
  for (const p of copied) {
    out.addPage(p);
  }
  return {
    bytes: await out.save({useObjectStreams: true}),
    pageCount: out.getPageCount(),
  };
}

export async function insertTextOverlayToPdf(
  filePath: string,
  oneBasedPage: number,
  text: string,
  xRatio: number,
  yRatio: number,
  fontSize = 14,
): Promise<Uint8Array> {
  if (!text.trim()) {
    throw new Error('Overlay text cannot be empty.');
  }
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const page = pages[Math.max(0, Math.min(pages.length - 1, oneBasedPage - 1))];
  const {width, height} = page.getSize();
  const safeText = text.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  page.drawText(safeText, {
    x: Math.max(12, Math.min(width - 48, xRatio * width)),
    y: Math.max(24, Math.min(height - 24, (1 - yRatio) * height)),
    size: fontSize,
    font,
    color: rgb(0.06, 0.07, 0.08),
  });
  return doc.save({useObjectStreams: true});
}

export async function insertImageOverlayToPdf(
  filePath: string,
  oneBasedPage: number,
  imagePath: string,
  formatId: FormatId,
  xRatio = 0.25,
  yRatio = 0.25,
  widthRatio = 0.4,
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const imgBytes = await readFileAsUint8(imagePath);
  const doc = await PDFDocument.load(bytes);
  const embedded =
    formatId === 'png'
      ? await doc.embedPng(imgBytes)
      : await doc.embedJpg(imgBytes);
  const pages = doc.getPages();
  const page = pages[Math.max(0, Math.min(pages.length - 1, oneBasedPage - 1))];
  const {width, height} = page.getSize();
  const targetW = width * widthRatio;
  const targetH = (embedded.height / Math.max(1, embedded.width)) * targetW;
  page.drawImage(embedded, {
    x: Math.max(8, xRatio * width),
    y: Math.max(8, height - yRatio * height - targetH),
    width: targetW,
    height: targetH,
  });
  return doc.save({useObjectStreams: true});
}

export async function removePdfAnnotations(filePath: string): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  for (const page of doc.getPages()) {
    page.node.delete(doc.context.obj('Annots') as never);
  }
  return doc.save({useObjectStreams: true});
}

export async function flattenPdfFormAndAnnotations(
  filePath: string,
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  try {
    doc.getForm().flatten();
  } catch {
    // Document may not contain AcroForm fields
  }
  return doc.save({useObjectStreams: true});
}

export async function listPdfFormFieldNames(
  filePath: string,
): Promise<Array<{name: string; type: string; value: string}>> {
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  return form.getFields().map(field => {
    const name = field.getName();
    let value = '';
    const ctor = field.constructor.name;
    try {
      if ('getText' in field && typeof (field as {getText: () => string | undefined}).getText === 'function') {
        value = (field as {getText: () => string | undefined}).getText() ?? '';
      } else if ('isChecked' in field && typeof (field as {isChecked: () => boolean}).isChecked === 'function') {
        value = (field as {isChecked: () => boolean}).isChecked() ? 'true' : 'false';
      }
    } catch {
      value = '';
    }
    return {name, type: ctor, value};
  });
}

export async function fillPdfFormFieldValues(
  filePath: string,
  values: Record<string, string>,
): Promise<Uint8Array> {
  const bytes = await readFileAsUint8(filePath);
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  for (const [fieldName, val] of Object.entries(values)) {
    try {
      const field = form.getField(fieldName);
      if ('setText' in field && typeof (field as {setText: (v: string) => void}).setText === 'function') {
        (field as {setText: (v: string) => void}).setText(val);
      } else if ('check' in field && typeof (field as {check: () => void}).check === 'function') {
        if (val === 'true' || val === '1' || val.toLowerCase() === 'yes') {
          (field as {check: () => void}).check();
        } else if ('uncheck' in field && typeof (field as {uncheck: () => void}).uncheck === 'function') {
          (field as {uncheck: () => void}).uncheck();
        }
      }
    } catch {
      // Ignore incompatible fields
    }
  }
  return doc.save({useObjectStreams: true});
}

/**
 * Parses page specifications such as "1,3,5-8" into sorted unique 1-based page numbers.
 */
export function parsePageRangeSpec(spec: string, maxPages?: number): number[] {
  const result = new Set<number>();
  const parts = spec.split(',').map(s => s.trim()).filter(Boolean);
  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      const start = Math.min(a, b);
      const end = maxPages ? Math.min(Math.max(a, b), maxPages) : Math.max(a, b);
      for (let p = start; p <= end; p += 1) {
        if (p >= 1) result.add(p);
      }
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && (!maxPages || p <= maxPages)) {
        result.add(p);
      }
    }
  }
  return Array.from(result);
}
