import {unzipSync} from 'fflate';
import type {
  DetectionResult,
  DetectionSignal,
  FormatId,
} from '../../types/document';
import {
  findFormatByExtension,
  findFormatByMimeType,
  getFormatCapability,
} from '../registry/formatRegistry';
import {isSafeArchivePath} from '../security/fileSecurity';

export interface DetectionInput {
  fileName: string;
  mimeType?: string | null;
  headerBytes?: Uint8Array | null;
  /** Optional full/partial bytes when container inspection (ZIP) is needed */
  containerBytes?: Uint8Array | null;
}

function bytesMatch(
  bytes: Uint8Array,
  offset: number,
  pattern: number[],
): boolean {
  if (bytes.length < offset + pattern.length) {
    return false;
  }
  for (let i = 0; i < pattern.length; i += 1) {
    if (bytes[offset + i] !== pattern[i]) {
      return false;
    }
  }
  return true;
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.length < offset + length) {
    return '';
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function extractExtension(fileName: string): string {
  const clean = fileName.trim();
  const base = clean.split(/[\\/]/).pop() ?? '';
  if (base.toLowerCase().endsWith('.tar.gz')) {
    return 'gz';
  }
  const idx = base.lastIndexOf('.');
  if (idx <= 0 && base.startsWith('.')) {
    // Dotfiles such as .gitignore, .env
    return base.slice(1).toLowerCase();
  }
  if (idx < 0) {
    return '';
  }
  return base.slice(idx + 1).toLowerCase();
}

/**
 * Inspects ZIP container entry names without decompressing payloads
 * to identify OOXML, OpenDocument, EPUB, XPS/OXPS, or Apple iWork formats.
 */
function inspectZipContainerFormat(
  bytes: Uint8Array,
  extensionHint: string,
): {formatId: FormatId; entries: string[]} | null {
  try {
    const entryNames: string[] = [];
    unzipSync(bytes, {
      filter(file) {
        if (entryNames.length < 200 && isSafeArchivePath(file.name)) {
          entryNames.push(file.name);
        }
        // Only decompress mimetype file if present for OpenDocument/EPUB
        return file.name === 'mimetype';
      },
    });

    const lowerSet = new Set(entryNames.map(n => n.toLowerCase()));

    // Check OpenDocument / EPUB mimetype entries or XML paths
    if (lowerSet.has('meta-inf/container.xml') && lowerSet.has('mimetype')) {
      try {
        const mimeFiles = unzipSync(bytes, {
          filter: f => f.name === 'mimetype' && f.originalSize < 256,
        });
        if (mimeFiles.mimetype) {
          const mimeText = new TextDecoder().decode(mimeFiles.mimetype).trim();
          const byMime = findFormatByMimeType(mimeText);
          if (byMime) {
            return {formatId: byMime, entries: entryNames};
          }
        }
      } catch {
        // Fallback to structural markers below
      }
    }

    if (lowerSet.has('word/document.xml')) {
      return {
        formatId: extensionHint === 'docm' ? 'docm' : 'docx',
        entries: entryNames,
      };
    }
    if (lowerSet.has('xl/workbook.xml')) {
      return {
        formatId: extensionHint === 'xlsm' ? 'xlsm' : 'xlsx',
        entries: entryNames,
      };
    }
    if (lowerSet.has('ppt/presentation.xml')) {
      return {
        formatId: extensionHint === 'ppsx' ? 'ppsx' : 'pptx',
        entries: entryNames,
      };
    }
    if (lowerSet.has('fixeddocumentsequence.fdseq') || lowerSet.has('documents/1/fixeddocument.fdoc')) {
      return {
        formatId: extensionHint === 'oxps' ? 'oxps' : 'xps',
        entries: entryNames,
      };
    }
    if (lowerSet.has('index/document.iwa') || entryNames.some(n => /^Index\/.*\.iwa$/i.test(n))) {
      if (extensionHint === 'numbers') {
        return {formatId: 'numbers', entries: entryNames};
      }
      if (extensionHint === 'key') {
        return {formatId: 'key', entries: entryNames};
      }
      return {formatId: 'pages', entries: entryNames};
    }
    if (lowerSet.has('meta-inf/container.xml') && entryNames.some(n => n.toLowerCase().endsWith('.opf'))) {
      return {formatId: 'epub', entries: entryNames};
    }
    if (lowerSet.has('content.xml') && lowerSet.has('meta.xml')) {
      if (extensionHint === 'ods') {
        return {formatId: 'ods', entries: entryNames};
      }
      if (extensionHint === 'odp') {
        return {formatId: 'odp', entries: entryNames};
      }
      return {formatId: 'odt', entries: entryNames};
    }

    return {formatId: 'zip', entries: entryNames};
  } catch {
    return null;
  }
}

function detectMagicFormat(
  bytes: Uint8Array,
  extensionHint: string,
): {formatId: FormatId; mimeType: string; signal: DetectionSignal} | null {
  if (bytes.length < 4) {
    return null;
  }

  // %PDF-
  if (bytesMatch(bytes, 0, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return {formatId: 'pdf', mimeType: 'application/pdf', signal: 'magic_bytes'};
  }

  // PNG
  if (bytesMatch(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return {formatId: 'png', mimeType: 'image/png', signal: 'magic_bytes'};
  }

  // JPEG
  if (bytesMatch(bytes, 0, [0xff, 0xd8, 0xff])) {
    return {
      formatId: extensionHint === 'jpeg' ? 'jpeg' : 'jpg',
      mimeType: 'image/jpeg',
      signal: 'magic_bytes',
    };
  }

  // GIF87a / GIF89a
  if (
    bytesMatch(bytes, 0, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    bytesMatch(bytes, 0, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return {formatId: 'gif', mimeType: 'image/gif', signal: 'magic_bytes'};
  }

  // WEBP (RIFF....WEBP)
  if (
    asciiAt(bytes, 0, 4) === 'RIFF' &&
    asciiAt(bytes, 8, 4) === 'WEBP'
  ) {
    return {formatId: 'webp', mimeType: 'image/webp', signal: 'magic_bytes'};
  }

  // BMP
  if (bytesMatch(bytes, 0, [0x42, 0x4d])) {
    return {formatId: 'bmp', mimeType: 'image/bmp', signal: 'magic_bytes'};
  }

  // TIFF (II*\0 or MM\0*)
  if (
    bytesMatch(bytes, 0, [0x49, 0x49, 0x2a, 0x00]) ||
    bytesMatch(bytes, 0, [0x4d, 0x4d, 0x00, 0x2a])
  ) {
    return {formatId: 'tiff', mimeType: 'image/tiff', signal: 'magic_bytes'};
  }

  // HEIC / HEIF (ftypheic, ftypheix, ftypmif1)
  if (asciiAt(bytes, 4, 4) === 'ftyp') {
    const brand = asciiAt(bytes, 8, 4);
    if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) {
      return {formatId: 'heic', mimeType: 'image/heic', signal: 'magic_bytes'};
    }
    if (['mif1', 'msf1'].includes(brand)) {
      return {formatId: 'heif', mimeType: 'image/heif', signal: 'magic_bytes'};
    }
  }

  // RAR (Rar!\x1a\x07)
  if (bytesMatch(bytes, 0, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) {
    return {formatId: 'rar', mimeType: 'application/vnd.rar', signal: 'magic_bytes'};
  }

  // 7Z (7z\xbc\xaf\x27\x1c)
  if (bytesMatch(bytes, 0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) {
    return {formatId: '7z', mimeType: 'application/x-7z-compressed', signal: 'magic_bytes'};
  }

  // GZIP (\x1f\x8b)
  if (bytesMatch(bytes, 0, [0x1f, 0x8b])) {
    return {formatId: 'gz', mimeType: 'application/gzip', signal: 'magic_bytes'};
  }

  // TAR (ustar at offset 257)
  if (asciiAt(bytes, 257, 5) === 'ustar') {
    return {formatId: 'tar', mimeType: 'application/x-tar', signal: 'magic_bytes'};
  }

  // OLE2 Compound File Binary (D0 CF 11 E0 A1 B1 1A E1) -> DOC, XLS, PPT, PPS
  if (bytesMatch(bytes, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    if (extensionHint === 'xls') {
      return {formatId: 'xls', mimeType: 'application/vnd.ms-excel', signal: 'ole2_container'};
    }
    if (extensionHint === 'ppt') {
      return {formatId: 'ppt', mimeType: 'application/vnd.ms-powerpoint', signal: 'ole2_container'};
    }
    if (extensionHint === 'pps') {
      return {formatId: 'pps', mimeType: 'application/vnd.ms-powerpoint', signal: 'ole2_container'};
    }
    return {formatId: 'doc', mimeType: 'application/msword', signal: 'ole2_container'};
  }

  // MOBI / PalmDOC (BOOKMOBI at offset 60)
  if (asciiAt(bytes, 60, 8) === 'BOOKMOBI' || asciiAt(bytes, 60, 8) === 'TEXtREAd') {
    return {
      formatId: 'mobi',
      mimeType: 'application/x-mobipocket-ebook',
      signal: 'magic_bytes',
    };
  }

  // RTF ({\rtf)
  if (asciiAt(bytes, 0, 5) === '{\\rtf') {
    return {formatId: 'rtf', mimeType: 'application/rtf', signal: 'magic_bytes'};
  }

  // ZIP signature (PK\x03\x04 or empty PK\x05\x06)
  if (
    bytesMatch(bytes, 0, [0x50, 0x4b, 0x03, 0x04]) ||
    bytesMatch(bytes, 0, [0x50, 0x4b, 0x05, 0x06])
  ) {
    return {formatId: 'zip', mimeType: 'application/zip', signal: 'magic_bytes'};
  }

  return null;
}

function detectTextHeuristic(
  bytes: Uint8Array,
  extensionHint: string,
): FormatId | null {
  const sampleLen = Math.min(bytes.length, 4096);
  if (sampleLen === 0) {
    return null;
  }
  // Reject binary buffers with null bytes (excluding UTF-16 BOM)
  let hasBomUtf16 =
    (bytes[0] === 0xff && bytes[1] === 0xfe) ||
    (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (!hasBomUtf16) {
    for (let i = 0; i < sampleLen; i += 1) {
      if (bytes[i] === 0) {
        return null;
      }
    }
  }

  const text = new TextDecoder('utf-8', {fatal: false})
    .decode(bytes.subarray(0, sampleLen))
    .trimStart();

  if (/^<svg[\s>]/i.test(text) || /<svg\b[^>]*xmlns=/i.test(text)) {
    return 'svg';
  }
  if (/^<!doctype\s+html/i.test(text) || /^<html[\s>]/i.test(text)) {
    return extensionHint === 'htm' ? 'htm' : 'html';
  }
  if (/^<FictionBook\b/i.test(text) || /<FictionBook\b/i.test(text)) {
    return 'fb2';
  }
  if (/^<\?xml\b/i.test(text)) {
    if (extensionHint === 'fb2') {
      return 'fb2';
    }
    if (extensionHint === 'svg') {
      return 'svg';
    }
    return 'xml';
  }
  if (/^BEGIN:VCARD/im.test(text)) {
    return 'vcf';
  }
  if (/^BEGIN:VCALENDAR/im.test(text)) {
    return 'ics';
  }
  if (/^(From|Subject|Date|MIME-Version):/m.test(text) && extensionHint === 'eml') {
    return 'eml';
  }
  if (
    (text.startsWith('{') || text.startsWith('[')) &&
    (extensionHint === 'json' || extensionHint === '')
  ) {
    try {
      JSON.parse(text);
      return 'json';
    } catch {
      // Partial sample may truncate JSON; trust json extension if present
      if (extensionHint === 'json') {
        return 'json';
      }
    }
  }

  return null;
}

/**
 * Central file-type detection engine.
 * Combines magic byte signatures, ZIP/OLE2 container structure, MIME types,
 * text heuristics, and file extensions.
 */
export function detectDocumentFormat(input: DetectionInput): DetectionResult {
  const extension = extractExtension(input.fileName);
  const signals: DetectionSignal[] = [];

  const extFormat = findFormatByExtension(extension);
  if (extFormat) {
    signals.push('extension');
  }

  const mimeFormat = input.mimeType ? findFormatByMimeType(input.mimeType) : null;
  if (mimeFormat) {
    signals.push('mime_type');
  }

  const bytes = input.containerBytes ?? input.headerBytes ?? null;
  let formatId: FormatId = extFormat ?? mimeFormat ?? 'unknown';
  let confidence: DetectionResult['confidence'] = extFormat || mimeFormat ? 'medium' : 'low';
  let containerEntries: string[] | undefined;
  let mismatchWarning: string | undefined;

  if (bytes && bytes.length > 0) {
    const magic = detectMagicFormat(bytes, extension);
    if (magic) {
      signals.unshift(magic.signal);

      if (magic.formatId === 'zip') {
        const zipInspection = inspectZipContainerFormat(bytes, extension);
        if (zipInspection) {
          formatId = zipInspection.formatId;
          containerEntries = zipInspection.entries;
          if (formatId !== 'zip') {
            signals.unshift('zip_container');
          }
          confidence = 'high';
        } else {
          // Header bytes might only be first 4KB, so fallback to ZIP-based extension if valid
          const zipBasedFormats: FormatId[] = [
            'docx',
            'docm',
            'xlsx',
            'xlsm',
            'pptx',
            'ppsx',
            'odt',
            'ods',
            'odp',
            'epub',
            'xps',
            'oxps',
            'pages',
            'numbers',
            'key',
            'zip',
          ];
          formatId =
            extFormat && zipBasedFormats.includes(extFormat) ? extFormat : 'zip';
          confidence = extFormat ? 'high' : 'medium';
        }
      } else {
        formatId = magic.formatId;
        confidence = 'high';
        if (extFormat && extFormat !== formatId) {
          const extCat = getFormatCapability(extFormat).category;
          const sigCat = getFormatCapability(formatId).category;
          if (extCat !== sigCat) {
            mismatchWarning = `File extension (.${extension}) does not match actual ${formatId.toUpperCase()} file signature. Using detected signature.`;
          }
        }
      }
    } else {
      const heuristic = detectTextHeuristic(bytes, extension);
      if (heuristic) {
        signals.unshift('text_heuristic');
        if (!extFormat || extFormat === 'txt' || extFormat === 'xml') {
          formatId = heuristic;
        }
        confidence = 'high';
      } else if (formatId === 'unknown') {
        // Check if plain UTF-8 text without null bytes
        const sample = bytes.subarray(0, Math.min(bytes.length, 1024));
        const hasNull = sample.includes(0);
        if (!hasNull) {
          formatId = 'txt';
          signals.push('text_heuristic');
          confidence = 'low';
        }
      }
    }
  }

  const cap = getFormatCapability(formatId);
  return {
    formatId,
    category: cap.category,
    detectedMimeType:
      input.mimeType && input.mimeType !== 'application/octet-stream'
        ? input.mimeType
        : cap.mimeTypes[0] ?? 'application/octet-stream',
    extension,
    confidence,
    signals,
    containerEntries,
    mismatchWarning,
  };
}
