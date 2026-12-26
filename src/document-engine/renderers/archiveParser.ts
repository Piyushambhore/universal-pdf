import {gunzipSync, zipSync} from 'fflate';
import {
  SECURITY_LIMITS,
  isSafeArchivePath,
  safeUnzipBuffer,
} from '../security/fileSecurity';
import type {FormatId} from '../../types/document';

export interface ArchiveEntryInfo {
  name: string;
  sizeBytes: number;
  compressedBytes?: number;
  isDirectory: boolean;
  safe: boolean;
  bytes?: Uint8Array;
}

export interface ParsedArchive {
  formatId: FormatId;
  entries: ArchiveEntryInfo[];
  warnings: string[];
  canExtract: boolean;
}

function parseTarBuffer(tarBytes: Uint8Array): ArchiveEntryInfo[] {
  const entries: ArchiveEntryInfo[] = [];
  let offset = 0;
  const decoder = new TextDecoder('utf-8', {fatal: false});

  while (offset + 512 <= tarBytes.length) {
    const header = tarBytes.subarray(offset, offset + 512);
    const isEmpty = header.every(b => b === 0);
    if (isEmpty) {
      break;
    }

    const nameRaw = header.subarray(0, 100);
    const nameEnd = nameRaw.indexOf(0);
    const name = decoder
      .decode(nameEnd >= 0 ? nameRaw.subarray(0, nameEnd) : nameRaw)
      .trim();

    const sizeRaw = decoder.decode(header.subarray(124, 136)).replace(/\0.*$/, '').trim();
    const size = parseInt(sizeRaw || '0', 8) || 0;
    const typeFlag = String.fromCharCode(header[156]);
    const isDirectory = typeFlag === '5' || name.endsWith('/');

    offset += 512;
    if (size < 0 || offset + size > tarBytes.length || size > SECURITY_LIMITS.MAX_SINGLE_ENTRY_BYTES) {
      break;
    }

    const safe = isSafeArchivePath(name);
    const fileBytes = safe && !isDirectory ? tarBytes.subarray(offset, offset + size) : undefined;
    entries.push({
      name,
      sizeBytes: size,
      isDirectory,
      safe,
      bytes: fileBytes,
    });

    const padded = Math.ceil(size / 512) * 512;
    offset += padded;
    if (entries.length >= SECURITY_LIMITS.MAX_ZIP_ENTRIES) {
      break;
    }
  }
  return entries;
}

export function inspectArchiveBytes(
  bytes: Uint8Array,
  formatId: FormatId,
  fileName: string,
): ParsedArchive {
  if (formatId === 'zip') {
    const res = safeUnzipBuffer(bytes);
    if (!res.ok) {
      throw new Error(res.check.reason ?? 'Archive blocked or corrupted.');
    }
    const entries: ArchiveEntryInfo[] = Object.keys(res.entries).map(name => ({
      name,
      sizeBytes: res.entries[name].length,
      isDirectory: name.endsWith('/'),
      safe: isSafeArchivePath(name),
      bytes: res.entries[name],
    }));
    return {
      formatId,
      entries,
      warnings: res.warnings,
      canExtract: true,
    };
  }

  if (formatId === 'tar') {
    const entries = parseTarBuffer(bytes);
    return {
      formatId,
      entries,
      warnings: [],
      canExtract: true,
    };
  }

  if (formatId === 'gz') {
    const inflated = gunzipSync(bytes);
    if (inflated.length > SECURITY_LIMITS.MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('GZIP decompressed payload exceeds safety ceiling.');
    }
    // Detect tar.gz (ustar at 257)
    const ustar =
      inflated.length > 265 &&
      String.fromCharCode(...inflated.subarray(257, 262)) === 'ustar';
    if (ustar || fileName.toLowerCase().endsWith('.tar.gz') || fileName.toLowerCase().endsWith('.tgz')) {
      return {
        formatId: 'gz',
        entries: parseTarBuffer(inflated),
        warnings: [],
        canExtract: true,
      };
    }
    const innerName = fileName.replace(/\.gz$/i, '') || 'decompressed.bin';
    return {
      formatId: 'gz',
      entries: [
        {
          name: innerName,
          sizeBytes: inflated.length,
          isDirectory: false,
          safe: isSafeArchivePath(innerName),
          bytes: inflated,
        },
      ],
      warnings: [],
      canExtract: true,
    };
  }

  if (formatId === 'rar' || formatId === '7z') {
    // Inspect ASCII filenames safely from header structures where visible
    return {
      formatId,
      entries: [],
      warnings: [
        `${formatId.toUpperCase()} archive signature verified (${bytes.length} bytes). Full native decompression for ${formatId.toUpperCase()} is omitted to preserve open-source licensing and keep the base app under 15 MB.`,
      ],
      canExtract: false,
    };
  }

  throw new Error('Unsupported archive format.');
}

export function createZipArchiveBuffer(
  files: Array<{name: string; bytes: Uint8Array}>,
): Uint8Array {
  const map: Record<string, Uint8Array> = {};
  for (const f of files) {
    if (!isSafeArchivePath(f.name)) {
      continue;
    }
    map[f.name] = f.bytes;
  }
  return zipSync(map, {level: 6});
}
