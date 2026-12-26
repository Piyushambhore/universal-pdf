import {XMLParser} from 'fast-xml-parser';
import {
  checkXmlForXxe,
  safeUnzipBuffer,
  sanitizeHtmlOrSvg,
} from '../security/fileSecurity';

export interface EbookChapter {
  id: string;
  title: string;
  html: string;
  plainText: string;
}

export interface ParsedEbook {
  title: string;
  author: string;
  chapters: EbookChapter[];
  warnings: string[];
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
});

function htmlToPlain(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|br|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseEpubBytes(bytes: Uint8Array): ParsedEbook {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open EPUB archive.');
  }
  const {entries, warnings} = unzip;

  if (entries['META-INF/encryption.xml']) {
    const encXml = new TextDecoder().decode(entries['META-INF/encryption.xml']);
    if (/EncryptedData/i.test(encXml)) {
      throw new Error('DRM-encrypted EPUB files are not supported.');
    }
  }

  const containerEntry = entries['META-INF/container.xml'];
  if (!containerEntry) {
    throw new Error('Missing META-INF/container.xml in EPUB.');
  }
  const containerXml = new TextDecoder('utf-8', {fatal: false}).decode(
    containerEntry,
  );
  const cCheck = checkXmlForXxe(containerXml);
  if (!cCheck.safe) {
    throw new Error(cCheck.reason);
  }

  const containerParsed = xmlParser.parse(containerXml);
  const rootfile = containerParsed?.container?.rootfiles?.rootfile;
  const opfPath = Array.isArray(rootfile)
    ? String(rootfile[0]?.['@_full-path'] ?? '')
    : String(rootfile?.['@_full-path'] ?? '');

  if (!opfPath || !entries[opfPath]) {
    throw new Error('Missing OPF package document in EPUB.');
  }

  const opfDir = opfPath.includes('/')
    ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1)
    : '';
  const opfXml = new TextDecoder('utf-8', {fatal: false}).decode(entries[opfPath]);
  const opfCheck = checkXmlForXxe(opfXml);
  if (!opfCheck.safe) {
    throw new Error(opfCheck.reason);
  }

  const opfParsed = xmlParser.parse(opfXml);
  const pkg = opfParsed?.package;
  const meta = pkg?.metadata ?? {};
  const title =
    typeof meta['dc:title'] === 'object'
      ? String(meta['dc:title']?.['#text'] ?? 'EPUB Book')
      : String(meta['dc:title'] ?? 'EPUB Book');
  const author =
    typeof meta['dc:creator'] === 'object'
      ? String(meta['dc:creator']?.['#text'] ?? '')
      : String(meta['dc:creator'] ?? '');

  const manifestItems = pkg?.manifest?.item;
  const manifestList = Array.isArray(manifestItems)
    ? manifestItems
    : manifestItems
      ? [manifestItems]
      : [];
  const idToHref: Record<string, string> = {};
  for (const item of manifestList) {
    if (item['@_id'] && item['@_href']) {
      idToHref[String(item['@_id'])] = decodeURIComponent(
        `${opfDir}${String(item['@_href'])}`,
      );
    }
  }

  const spineRefs = pkg?.spine?.itemref;
  const spineList = Array.isArray(spineRefs)
    ? spineRefs
    : spineRefs
      ? [spineRefs]
      : [];

  const chapters: EbookChapter[] = [];
  for (let i = 0; i < spineList.length; i += 1) {
    const idref = String(spineList[i]['@_idref'] ?? '');
    const href = idToHref[idref];
    if (!href || !entries[href]) {
      continue;
    }
    const rawHtml = new TextDecoder('utf-8', {fatal: false}).decode(
      entries[href],
    );
    const {sanitized} = sanitizeHtmlOrSvg(rawHtml, 'html');
    const titleMatch = sanitized.match(/<(?:title|h1|h2)[^>]*>([\s\S]*?)<\/(?:title|h1|h2)>/i);
    const chapterTitle = titleMatch
      ? htmlToPlain(titleMatch[1]).slice(0, 80) || `Chapter ${chapters.length + 1}`
      : `Chapter ${chapters.length + 1}`;
    const plainText = htmlToPlain(sanitized);
    if (plainText.length === 0) {
      continue;
    }
    chapters.push({
      id: `ch_${i}`,
      title: chapterTitle,
      html: sanitized,
      plainText,
    });
  }

  return {title, author, chapters, warnings};
}

export function parseFb2Bytes(bytes: Uint8Array): ParsedEbook {
  const xml = new TextDecoder('utf-8', {fatal: false}).decode(bytes);
  const check = checkXmlForXxe(xml);
  if (!check.safe) {
    throw new Error(check.reason);
  }

  const parsed = xmlParser.parse(xml);
  const fb = parsed?.FictionBook;
  const titleInfo = fb?.description?.['title-info'] ?? {};
  const title = String(titleInfo['book-title'] ?? 'FictionBook');
  const firstName = String(titleInfo.author?.['first-name'] ?? '');
  const lastName = String(titleInfo.author?.['last-name'] ?? '');
  const author = `${firstName} ${lastName}`.trim();

  const body = Array.isArray(fb?.body) ? fb.body[0] : fb?.body;
  const sections = body?.section;
  const secList = Array.isArray(sections)
    ? sections
    : sections
      ? [sections]
      : [];

  const chapters: EbookChapter[] = secList.map((sec, idx) => {
    const rawTitle = sec?.title?.p
      ? Array.isArray(sec.title.p)
        ? sec.title.p.join(' ')
        : String(sec.title.p)
      : `Section ${idx + 1}`;
    const pNodes = sec?.p;
    const pList = Array.isArray(pNodes) ? pNodes : pNodes ? [pNodes] : [];
    const paras = pList
      .map(p => (typeof p === 'object' ? JSON.stringify(p) : String(p)))
      .filter(Boolean);
    const plainText = paras.join('\n\n');
    const html = paras.map(p => `<p>${p.replace(/</g, '&lt;')}</p>`).join('');
    return {
      id: `fb2_${idx}`,
      title: String(rawTitle),
      html,
      plainText,
    };
  });

  return {title, author, chapters, warnings: []};
}

function decompressPalmDoc(recordBytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < recordBytes.length) {
    const c = recordBytes[i++];
    if (c >= 1 && c <= 8) {
      for (let j = 0; j < c && i < recordBytes.length; j += 1) {
        out.push(recordBytes[i++]);
      }
    } else if (c <= 0x7f) {
      out.push(c);
    } else if (c >= 0xc0) {
      out.push(0x20, c ^ 0x80);
    } else {
      if (i >= recordBytes.length) {
        break;
      }
      const next = recordBytes[i++];
      const pair = (c << 8) | next;
      const dist = (pair >> 3) & 0x07ff;
      const len = (pair & 0x07) + 3;
      for (let k = 0; k < len; k += 1) {
        const srcIdx = out.length - dist;
        out.push(srcIdx >= 0 ? out[srcIdx] : 0x20);
      }
    }
  }
  return new Uint8Array(out);
}

export function parseMobiBytes(bytes: Uint8Array): ParsedEbook {
  if (bytes.length < 84) {
    throw new Error('Invalid MOBI file header.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const titleBytes = bytes.subarray(0, 32);
  const zeroIdx = titleBytes.indexOf(0);
  const title = new TextDecoder('utf-8', {fatal: false}).decode(
    zeroIdx >= 0 ? titleBytes.subarray(0, zeroIdx) : titleBytes,
  ) || 'MOBI E-book';

  const recordCount = view.getUint16(76, false);
  if (recordCount < 2 || 78 + recordCount * 8 > bytes.length) {
    throw new Error('Corrupted PalmDB record table in MOBI file.');
  }

  const offsets: number[] = [];
  for (let i = 0; i < recordCount; i += 1) {
    offsets.push(view.getUint32(78 + i * 8, false));
  }

  const rec0Start = offsets[0];
  const rec0End = offsets[1] ?? bytes.length;
  const rec0 = new DataView(
    bytes.buffer,
    bytes.byteOffset + rec0Start,
    Math.min(128, rec0End - rec0Start),
  );
  const compression = rec0.getUint16(0, false);
  const textRecordCount = rec0.getUint16(8, false);
  const encryption = rec0.getUint16(12, false);

  if (encryption !== 0) {
    throw new Error('DRM-encrypted MOBI files are not supported.');
  }
  if (compression !== 1 && compression !== 2) {
    throw new Error(
      `Unsupported MOBI compression mode (${compression}). Only uncompressed and PalmDOC MOBI files are supported.`,
    );
  }

  const textChunks: Uint8Array[] = [];
  const limit = Math.min(recordCount - 1, textRecordCount);
  for (let r = 1; r <= limit; r += 1) {
    const start = offsets[r];
    const end = r + 1 < offsets.length ? offsets[r + 1] : bytes.length;
    if (start >= end || end > bytes.length) {
      continue;
    }
    const rawRec = bytes.subarray(start, end);
    textChunks.push(
      compression === 2 ? decompressPalmDoc(rawRec) : rawRec,
    );
  }

  const totalLen = textChunks.reduce((s, c) => s + c.length, 0);
  const combined = new Uint8Array(totalLen);
  let pos = 0;
  for (const ch of textChunks) {
    combined.set(ch, pos);
    pos += ch.length;
  }

  const rawHtml = new TextDecoder('utf-8', {fatal: false}).decode(combined);
  const {sanitized} = sanitizeHtmlOrSvg(rawHtml, 'html');
  const plainText = htmlToPlain(sanitized);

  return {
    title,
    author: '',
    chapters: [
      {
        id: 'mobi_1',
        title,
        html: sanitized,
        plainText,
      },
    ],
    warnings: [
      'MOBI rendered via PalmDOC text stream extraction; external font styling is simplified.',
    ],
  };
}
