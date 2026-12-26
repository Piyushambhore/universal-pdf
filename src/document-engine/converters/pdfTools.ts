import {PDFDocument, StandardFonts, degrees, rgb} from '@cantoo/pdf-lib';
import {readFileAsUint8} from '../../utils/base64';
import type {FormatId} from '../../types/document';

export async function mergePdfFiles(filePaths: string[]): Promise<Uint8Array> {
  if (filePaths.length < 2) {
    throw new Error('Select at least two PDF files to merge.');
  }
  const merged = await PDFDocument.create();
  for (const path of filePaths) {
    const bytes = await readFileAsUint8(path);
    const src = await PDFDocument.load(bytes);
    const indices = src.getPageIndices();
    const pages = await merged.copyPages(src, indices);
    for (const p of pages) {
      merged.addPage(p);
    }
  }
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
  // Rebuild clean document with compressed object streams to strip orphaned objects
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
    page.drawText(cleanText, {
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
  // Re-saving without calling encrypt produces an unencrypted copy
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
  const pageWidth = 595.28; // A4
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
    // Strip characters outside WinAnsi encoding to prevent font encoding throw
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
