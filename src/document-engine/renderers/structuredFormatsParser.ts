import {
  checkXmlForXxe,
  safeUnzipBuffer,
  sanitizeHtmlOrSvg,
} from '../security/fileSecurity';
import {uint8ToBase64} from '../../utils/base64';

export interface ParsedIWorkResult {
  previewPdfBytes?: Uint8Array;
  previewImages: string[];
  limitationNote?: string;
}

export function parseIWorkBytes(bytes: Uint8Array): ParsedIWorkResult {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open iWork package.');
  }
  const {entries} = unzip;

  const pdfKey = Object.keys(entries).find(k =>
    /^QuickLook\/Preview\.pdf$/i.test(k),
  );
  const previewPdfBytes = pdfKey ? entries[pdfKey] : undefined;

  const previewImages: string[] = [];
  for (const k of Object.keys(entries)) {
    if (/^(QuickLook\/)?(Thumbnail|preview).*?\.(jpg|jpeg|png)$/i.test(k)) {
      const ext = k.split('.').pop()?.toLowerCase() ?? 'jpg';
      const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
      previewImages.push(`data:${mime};base64,${uint8ToBase64(entries[k])}`);
    }
  }

  if (!previewPdfBytes && previewImages.length === 0) {
    return {
      previewImages: [],
      limitationNote:
        'This Apple iWork file does not include an embedded QuickLook Preview.pdf or Thumbnail image. Export it from Pages/Numbers/Keynote as PDF or Office format for full viewing.',
    };
  }

  return {previewPdfBytes, previewImages};
}

export interface ParsedXpsResult {
  pages: Array<{pageNumber: number; lines: string[]}>;
  plainText: string;
}

export function parseXpsBytes(bytes: Uint8Array): ParsedXpsResult {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open XPS/OXPS package.');
  }
  const fpageKeys = Object.keys(unzip.entries)
    .filter(k => k.toLowerCase().endsWith('.fpage'))
    .sort();

  const pages: Array<{pageNumber: number; lines: string[]}> = [];
  for (let i = 0; i < fpageKeys.length; i += 1) {
    const xml = new TextDecoder('utf-8', {fatal: false}).decode(
      unzip.entries[fpageKeys[i]],
    );
    const check = checkXmlForXxe(xml);
    if (!check.safe) {
      continue;
    }
    const lines: string[] = [];
    const glyphRegex = /UnicodeString="([^"]*)"/g;
    let m: RegExpExecArray | null;
    while ((m = glyphRegex.exec(xml)) !== null) {
      const val = m[1]
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"');
      if (val.trim()) {
        lines.push(val.trim());
      }
    }
    pages.push({pageNumber: i + 1, lines});
  }

  return {
    pages,
    plainText: pages.map(p => p.lines.join(' ')).join('\n\n'),
  };
}

export interface ParsedEmail {
  subject: string;
  from: string;
  to: string;
  date: string;
  textBody: string;
  htmlBody?: string;
}

export function parseEmlText(raw: string): ParsedEmail {
  const normalized = raw.replace(/\r\n/g, '\n');
  const splitIdx = normalized.indexOf('\n\n');
  const headerBlock = splitIdx >= 0 ? normalized.slice(0, splitIdx) : normalized;
  const bodyBlock = splitIdx >= 0 ? normalized.slice(splitIdx + 2) : '';

  const unfoldedHeaders = headerBlock.replace(/\n[ \t]+/g, ' ');
  const getHeader = (name: string): string => {
    const m = unfoldedHeaders.match(new RegExp(`^${name}:\\s*(.+)$`, 'im'));
    return m ? m[1].trim() : '';
  };

  let htmlBody: string | undefined;
  let textBody = bodyBlock;
  const boundaryMatch = getHeader('Content-Type').match(/boundary="?([^";\s]+)"?/i);
  if (boundaryMatch) {
    const parts = bodyBlock.split(`--${boundaryMatch[1]}`);
    const plainPart = parts.find(p => /Content-Type:\s*text\/plain/i.test(p));
    const htmlPart = parts.find(p => /Content-Type:\s*text\/html/i.test(p));
    if (plainPart) {
      const idx = plainPart.indexOf('\n\n');
      textBody = idx >= 0 ? plainPart.slice(idx + 2).trim() : plainPart;
    }
    if (htmlPart) {
      const idx = htmlPart.indexOf('\n\n');
      const rawHtml = idx >= 0 ? htmlPart.slice(idx + 2).trim() : htmlPart;
      htmlBody = sanitizeHtmlOrSvg(rawHtml, 'html').sanitized;
    }
  } else if (/Content-Type:\s*text\/html/i.test(headerBlock)) {
    htmlBody = sanitizeHtmlOrSvg(bodyBlock, 'html').sanitized;
  }

  return {
    subject: getHeader('Subject') || '(No subject)',
    from: getHeader('From'),
    to: getHeader('To'),
    date: getHeader('Date'),
    textBody,
    htmlBody,
  };
}

export interface ParsedContact {
  fullName: string;
  organization?: string;
  phones: string[];
  emails: string[];
  note?: string;
}

export function parseVcfText(raw: string): ParsedContact[] {
  const cards = raw.replace(/\r\n/g, '\n').split(/BEGIN:VCARD/i).slice(1);
  return cards.map(card => {
    const lines = card.split('\n');
    let fullName = 'Contact';
    let organization: string | undefined;
    let note: string | undefined;
    const phones: string[] = [];
    const emails: string[] = [];

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) {
        continue;
      }
      const key = line.slice(0, colonIdx).toUpperCase();
      const val = line.slice(colonIdx + 1).trim();
      if (key === 'FN') fullName = val;
      else if (key === 'ORG') organization = val;
      else if (key.startsWith('TEL') && val) phones.push(val);
      else if (key.startsWith('EMAIL') && val) emails.push(val);
      else if (key === 'NOTE') note = val;
    }

    return {fullName, organization, phones, emails, note};
  });
}

export interface ParsedCalendarEvent {
  summary: string;
  start: string;
  end: string;
  location?: string;
  description?: string;
}

export function parseIcsText(raw: string): ParsedCalendarEvent[] {
  const unfolded = raw.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const events = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  return events.map(ev => {
    const getProp = (prop: string): string => {
      const m = ev.match(new RegExp(`^${prop}(?:;[^:]*)?:(.*)$`, 'im'));
      return m ? m[1].trim() : '';
    };
    return {
      summary: getProp('SUMMARY') || 'Untitled Event',
      start: getProp('DTSTART'),
      end: getProp('DTEND'),
      location: getProp('LOCATION') || undefined,
      description: getProp('DESCRIPTION')?.replace(/\\n/g, '\n') || undefined,
    };
  });
}
