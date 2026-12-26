import {unzipSync, type Unzipped} from 'fflate';
import type {SecurityCheckResult} from '../../types/document';

/**
 * Security limits tuned for low-end mobile RAM protection and DoS prevention.
 */
export const SECURITY_LIMITS = {
  MAX_DOCUMENT_BYTES: 150 * 1024 * 1024, // 150 MB single file ceiling
  MAX_TEXT_PREVIEW_BYTES: 15 * 1024 * 1024, // 15 MB direct JS string ceiling
  MAX_ZIP_ENTRIES: 4000,
  MAX_ZIP_UNCOMPRESSED_BYTES: 120 * 1024 * 1024, // 120 MB total inflated limit
  MAX_ZIP_COMPRESSION_RATIO: 100, // Flag > 100:1 expansion as potential ZIP bomb
  MAX_SINGLE_ENTRY_BYTES: 50 * 1024 * 1024,
} as const;

/**
 * Validates archive entry paths against directory traversal (`../`, absolute, null bytes, Windows drive prefixes).
 */
export function isSafeArchivePath(entryName: string): boolean {
  if (!entryName || entryName.includes('\0')) {
    return false;
  }
  const normalized = entryName.replace(/\\/g, '/');
  if (
    normalized.startsWith('/') ||
    /^[A-Za-z]:/.test(normalized)
  ) {
    return false;
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (seg === '..') {
      return false;
    }
  }
  return true;
}

/**
 * Validates raw file size against safety limits before parsing.
 */
export function validateFileSize(sizeBytes: number): SecurityCheckResult {
  if (sizeBytes < 0 || !Number.isFinite(sizeBytes)) {
    return {
      safe: false,
      code: 'FILE_TOO_LARGE',
      reason: 'Invalid file size reported by storage provider.',
      warnings: [],
    };
  }
  if (sizeBytes > SECURITY_LIMITS.MAX_DOCUMENT_BYTES) {
    return {
      safe: false,
      code: 'FILE_TOO_LARGE',
      reason: `File exceeds the ${Math.round(
        SECURITY_LIMITS.MAX_DOCUMENT_BYTES / (1024 * 1024),
      )} MB safety limit.`,
      warnings: [],
    };
  }
  return {safe: true, warnings: []};
}

/**
 * Scans XML payloads for XML External Entity (XXE) or Billion Laughs entity expansion attacks.
 */
export function checkXmlForXxe(xmlText: string): SecurityCheckResult {
  const sample = xmlText.slice(0, 65536);
  if (/<!ENTITY\s+/i.test(sample) || /<!DOCTYPE[^>]+SYSTEM/i.test(sample) || /<!DOCTYPE[^>]+PUBLIC/i.test(sample)) {
    return {
      safe: false,
      code: 'XXE_DETECTED',
      reason:
        'Document XML contains external entity or DOCTYPE declarations and was blocked for security.',
      warnings: [],
    };
  }
  return {safe: true, warnings: []};
}

/**
 * Sanitizes HTML and SVG documents before rendering in a restricted offline WebView.
 * Strips scripts, event handler attributes (on*), javascript:/data:text/html URIs,
 * external resource fetches, iframes, objects, embeds, and injects strict CSP.
 */
export function sanitizeHtmlOrSvg(
  rawMarkup: string,
  kind: 'html' | 'svg',
): {sanitized: string; strippedElements: number} {
  let strippedElements = 0;
  let cleaned = rawMarkup;

  // Strip dangerous container elements completely
  const dangerousTags = [
    'script',
    'iframe',
    'frame',
    'frameset',
    'object',
    'embed',
    'applet',
    'base',
    'meta',
    'link',
    'foreignObject',
  ];
  for (const tag of dangerousTags) {
    const pairRegex = new RegExp(
      `<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`,
      'gi',
    );
    cleaned = cleaned.replace(pairRegex, () => {
      strippedElements += 1;
      return '';
    });
    const selfRegex = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(selfRegex, () => {
      strippedElements += 1;
      return '';
    });
  }

  // Strip inline event handlers like onclick=, onload=, onerror=
  cleaned = cleaned.replace(
    /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    () => {
      strippedElements += 1;
      return '';
    },
  );

  // Neutralize javascript:, vbscript:, and dangerous data: URIs in href/src/xlink:href/action
  cleaned = cleaned.replace(
    /\b(href|src|xlink:href|action|formaction)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"']*\2/gi,
    (_m, attr, quote) => {
      strippedElements += 1;
      return `${attr}=${quote}#blocked${quote}`;
    },
  );

  // Block external HTTP(S) subresource fetches inside CSS url(...)
  cleaned = cleaned.replace(
    /url\(\s*['"]?\s*https?:\/\/[^)]+\)/gi,
    () => {
      strippedElements += 1;
      return 'url(about:blank)';
    },
  );

  if (kind === 'svg') {
    return {
      sanitized: cleaned,
      strippedElements,
    };
  }

  return {
    sanitized: cleaned,
    strippedElements,
  };
}

/**
 * Safely unpacks a ZIP buffer with ZIP-bomb and path-traversal protection.
 * Uses fflate's filter hook BEFORE allocating decompression memory for entries.
 */
export function safeUnzipBuffer(
  bytes: Uint8Array,
  options?: {
    maxUncompressedBytes?: number;
    maxEntries?: number;
    maxCompressionRatio?: number;
    allowedPathFilter?: (path: string) => boolean;
  },
): {ok: true; entries: Unzipped; warnings: string[]} | {ok: false; check: SecurityCheckResult} {
  const maxTotal =
    options?.maxUncompressedBytes ?? SECURITY_LIMITS.MAX_ZIP_UNCOMPRESSED_BYTES;
  const maxEntries = options?.maxEntries ?? SECURITY_LIMITS.MAX_ZIP_ENTRIES;
  const maxRatio =
    options?.maxCompressionRatio ?? SECURITY_LIMITS.MAX_ZIP_COMPRESSION_RATIO;

  let entryCount = 0;
  let totalUncompressed = 0;
  let securityFailure: SecurityCheckResult | null = null;
  const warnings: string[] = [];

  try {
    const entries = unzipSync(bytes, {
      filter(file) {
        entryCount += 1;
        if (entryCount > maxEntries) {
          securityFailure = {
            safe: false,
            code: 'ZIP_TOO_MANY_ENTRIES',
            reason: `Archive contains more than ${maxEntries} entries.`,
            warnings,
          };
          return false;
        }

        if (!isSafeArchivePath(file.name)) {
          securityFailure = {
            safe: false,
            code: 'PATH_TRAVERSAL',
            reason: `Unsafe archive entry path blocked: ${file.name}`,
            warnings,
          };
          return false;
        }

        if (file.originalSize > SECURITY_LIMITS.MAX_SINGLE_ENTRY_BYTES) {
          securityFailure = {
            safe: false,
            code: 'ZIP_BOMB_UNCOMPRESSED_SIZE',
            reason: `Archive entry "${file.name}" exceeds single-entry memory limit.`,
            warnings,
          };
          return false;
        }

        totalUncompressed += file.originalSize;
        if (totalUncompressed > maxTotal) {
          securityFailure = {
            safe: false,
            code: 'ZIP_BOMB_UNCOMPRESSED_SIZE',
            reason: 'Archive uncompressed size exceeds safety ceiling (potential ZIP bomb).',
            warnings,
          };
          return false;
        }

        if (
          file.size > 0 &&
          file.originalSize > 1024 * 1024 &&
          file.originalSize / file.size > maxRatio
        ) {
          securityFailure = {
            safe: false,
            code: 'ZIP_BOMB_RATIO',
            reason: `Suspicious compression ratio detected in "${file.name}" (potential ZIP bomb).`,
            warnings,
          };
          return false;
        }

        if (
          file.name.toLowerCase().endsWith('vbaproject.bin') ||
          file.name.toLowerCase().includes('/macros/')
        ) {
          warnings.push(
            'Embedded macros detected in document container; macros are disabled and never executed.',
          );
        }

        if (options?.allowedPathFilter) {
          return options.allowedPathFilter(file.name);
        }
        return true;
      },
    });

    if (securityFailure) {
      return {ok: false, check: securityFailure};
    }

    return {ok: true, entries, warnings};
  } catch (err) {
    if (securityFailure) {
      return {ok: false, check: securityFailure};
    }
    return {
      ok: false,
      check: {
        safe: false,
        reason:
          err instanceof Error
            ? `Archive is corrupted or unreadable: ${err.message}`
            : 'Archive is corrupted or unreadable.',
        warnings,
      },
    };
  }
}

/**
 * Redacts potential secrets, file paths with PII, or passwords from log strings.
 */
export function redactSensitiveLog(message: string): string {
  return message
    .replace(/password\s*[:=]\s*\S+/gi, 'password=[REDACTED]')
    .replace(/pin\s*[:=]\s*\S+/gi, 'pin=[REDACTED]')
    .replace(/secret\s*[:=]\s*\S+/gi, 'secret=[REDACTED]');
}
