import yaml from 'js-yaml';
import {marked} from 'marked';
import {readFileAsUint8} from '../../utils/base64';
import {
  parseDocxBytes,
  parseLegacyOleTextBytes,
  parseRtfBytes,
} from '../renderers/wordParser';
import {parseOdtBytes} from '../renderers/opendocumentTextParser';
import {
  parseCsvOrTsvText,
  parseOdsBytes,
  parseXlsxBytes,
} from '../renderers/spreadsheetParser';
import {
  parseOdpBytes,
  parsePptxBytes,
} from '../renderers/presentationParser';
import {
  parseEpubBytes,
  parseFb2Bytes,
  parseMobiBytes,
} from '../renderers/ebookParser';
import {
  parseEmlText,
  parseIcsText,
  parseVcfText,
  parseXpsBytes,
} from '../renderers/structuredFormatsParser';
import {sanitizeHtmlOrSvg} from '../security/fileSecurity';
import {
  presentationToPdfBytes,
  wordDocToPdfBytes,
  workbookToPdfBytes,
} from './pdfTools';
import type {DocumentRecord, FormatId} from '../../types/document';

export async function extractDocumentText(doc: DocumentRecord): Promise<string> {
  const bytes = await readFileAsUint8(doc.localPath);
  const fmt = doc.formatId;

  if (fmt === 'docx' || fmt === 'docm') {
    return parseDocxBytes(bytes).plainText;
  }
  if (fmt === 'odt') {
    return parseOdtBytes(bytes).plainText;
  }
  if (fmt === 'rtf') {
    return parseRtfBytes(bytes).plainText;
  }
  if (fmt === 'doc' || fmt === 'xls' || fmt === 'ppt' || fmt === 'pps') {
    return parseLegacyOleTextBytes(bytes, fmt.toUpperCase()).plainText;
  }
  if (
    fmt === 'xlsx' ||
    fmt === 'xlsm' ||
    fmt === 'ods' ||
    fmt === 'csv' ||
    fmt === 'tsv'
  ) {
    const wb =
      fmt === 'ods'
        ? parseOdsBytes(bytes)
        : fmt === 'csv' || fmt === 'tsv'
          ? parseCsvOrTsvText(
              new TextDecoder('utf-8', {fatal: false}).decode(bytes),
              fmt === 'tsv' ? '\t' : ',',
              doc.name,
            )
          : parseXlsxBytes(bytes);
    return wb.sheets
      .map(
        s =>
          `--- ${s.name} ---\n` +
          s.rows.map(r => r.map(c => c.value).join('\t')).join('\n'),
      )
      .join('\n\n');
  }
  if (fmt === 'pptx' || fmt === 'ppsx' || fmt === 'odp') {
    const pres = fmt === 'odp' ? parseOdpBytes(bytes) : parsePptxBytes(bytes);
    return pres.slides
      .map(
        s =>
          `Slide ${s.slideNumber}: ${s.title}\n${s.textBlocks.join('\n')}${
            s.notes ? `\n[Notes] ${s.notes}` : ''
          }`,
      )
      .join('\n\n');
  }
  if (fmt === 'epub') {
    const book = parseEpubBytes(bytes);
    return book.chapters.map(c => `${c.title}\n\n${c.plainText}`).join('\n\n');
  }
  if (fmt === 'fb2') {
    const book = parseFb2Bytes(bytes);
    return book.chapters.map(c => `${c.title}\n\n${c.plainText}`).join('\n\n');
  }
  if (fmt === 'mobi') {
    const book = parseMobiBytes(bytes);
    return book.chapters.map(c => c.plainText).join('\n\n');
  }
  if (fmt === 'xps' || fmt === 'oxps') {
    return parseXpsBytes(bytes).plainText;
  }

  const text = new TextDecoder('utf-8', {fatal: false}).decode(bytes);
  if (fmt === 'html' || fmt === 'htm') {
    return sanitizeHtmlOrSvg(text, 'html')
      .sanitized.replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (fmt === 'eml') {
    const mail = parseEmlText(text);
    return `Subject: ${mail.subject}\nFrom: ${mail.from}\nDate: ${mail.date}\n\n${mail.textBody}`;
  }
  if (fmt === 'vcf') {
    return parseVcfText(text)
      .map(c => `${c.fullName}\n${c.phones.join(', ')}\n${c.emails.join(', ')}`)
      .join('\n\n');
  }
  if (fmt === 'ics') {
    return parseIcsText(text)
      .map(e => `${e.summary} (${e.start} - ${e.end})\n${e.location ?? ''}`)
      .join('\n\n');
  }

  return text;
}

export async function convertDocumentBytes(
  doc: DocumentRecord,
  targetFormat: FormatId,
  textToPdfFn: (text: string, title?: string) => Promise<Uint8Array>,
): Promise<{bytes: Uint8Array; mimeType: string; extension: string}> {
  const srcBytes = await readFileAsUint8(doc.localPath);
  const srcFmt = doc.formatId;

  // Spreadsheet conversions (CSV / TSV / JSON)
  if (
    (srcFmt === 'xlsx' ||
      srcFmt === 'xlsm' ||
      srcFmt === 'ods' ||
      srcFmt === 'csv' ||
      srcFmt === 'tsv') &&
    (targetFormat === 'csv' || targetFormat === 'tsv' || targetFormat === 'json')
  ) {
    const wb =
      srcFmt === 'ods'
        ? parseOdsBytes(srcBytes)
        : srcFmt === 'csv' || srcFmt === 'tsv'
          ? parseCsvOrTsvText(
              new TextDecoder('utf-8', {fatal: false}).decode(srcBytes),
              srcFmt === 'tsv' ? '\t' : ',',
              doc.name,
            )
          : parseXlsxBytes(srcBytes);
    const first = wb.sheets[0];
    if (!first) {
      throw new Error('Workbook has no sheets to convert.');
    }

    if (targetFormat === 'json') {
      const headers =
        first.rows[0]?.map((c, i) => c.value || `col_${i + 1}`) ?? [];
      const records = first.rows.slice(1).map(row => {
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          obj[h] = row[idx]?.value ?? '';
        });
        return obj;
      });
      return {
        bytes: new TextEncoder().encode(JSON.stringify(records, null, 2)),
        mimeType: 'application/json',
        extension: 'json',
      };
    }

    const delim = targetFormat === 'tsv' ? '\t' : ',';
    const csvOut = first.rows
      .map(r =>
        r
          .map(c => {
            const v = c.value;
            return v.includes(delim) || v.includes('"') || v.includes('\n')
              ? `"${v.replace(/"/g, '""')}"`
              : v;
          })
          .join(delim),
      )
      .join('\n');
    return {
      bytes: new TextEncoder().encode(csvOut),
      mimeType:
        targetFormat === 'tsv' ? 'text/tab-separated-values' : 'text/csv',
      extension: targetFormat,
    };
  }

  // JSON <-> YAML
  if (srcFmt === 'json' && targetFormat === 'yaml') {
    const obj = JSON.parse(new TextDecoder().decode(srcBytes));
    const yml = yaml.dump(obj);
    return {
      bytes: new TextEncoder().encode(yml),
      mimeType: 'application/yaml',
      extension: 'yaml',
    };
  }
  if (srcFmt === 'yaml' && targetFormat === 'json') {
    const obj = yaml.load(new TextDecoder().decode(srcBytes));
    return {
      bytes: new TextEncoder().encode(JSON.stringify(obj, null, 2)),
      mimeType: 'application/json',
      extension: 'json',
    };
  }

  // Markdown / Text / Word -> HTML
  if (targetFormat === 'html') {
    if (srcFmt === 'md') {
      const mdText = new TextDecoder().decode(srcBytes);
      const rendered = marked.parse(mdText, {async: false}) as string;
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${doc.name}</title></head><body>${sanitizeHtmlOrSvg(rendered, 'html').sanitized}</body></html>`;
      return {
        bytes: new TextEncoder().encode(html),
        mimeType: 'text/html',
        extension: 'html',
      };
    }
    const plain = await extractDocumentText(doc);
    const paras = plain
      .split(/\n{2,}/)
      .map(p => `<p>${p.replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`)
      .join('\n');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${doc.name}</title></head><body>${paras}</body></html>`;
    return {
      bytes: new TextEncoder().encode(html),
      mimeType: 'text/html',
      extension: 'html',
    };
  }

  // Text extraction -> TXT
  if (targetFormat === 'txt') {
    const plain = await extractDocumentText(doc);
    return {
      bytes: new TextEncoder().encode(plain),
      mimeType: 'text/plain',
      extension: 'txt',
    };
  }

  // Structured Word, Excel, PowerPoint, or text -> PDF
  if (targetFormat === 'pdf') {
    if (srcFmt === 'docx' || srcFmt === 'docm') {
      const parsed = parseDocxBytes(srcBytes);
      return {
        bytes: await wordDocToPdfBytes(parsed, doc.name),
        mimeType: 'application/pdf',
        extension: 'pdf',
      };
    }
    if (srcFmt === 'odt') {
      const parsed = parseOdtBytes(srcBytes);
      return {
        bytes: await wordDocToPdfBytes(parsed, doc.name),
        mimeType: 'application/pdf',
        extension: 'pdf',
      };
    }
    if (srcFmt === 'rtf') {
      const parsed = parseRtfBytes(srcBytes);
      return {
        bytes: await wordDocToPdfBytes(parsed, doc.name),
        mimeType: 'application/pdf',
        extension: 'pdf',
      };
    }
    if (
      srcFmt === 'xlsx' ||
      srcFmt === 'xlsm' ||
      srcFmt === 'ods' ||
      srcFmt === 'csv' ||
      srcFmt === 'tsv'
    ) {
      const wb =
        srcFmt === 'ods'
          ? parseOdsBytes(srcBytes)
          : srcFmt === 'csv' || srcFmt === 'tsv'
            ? parseCsvOrTsvText(
                new TextDecoder('utf-8', {fatal: false}).decode(srcBytes),
                srcFmt === 'tsv' ? '\t' : ',',
                doc.name,
              )
            : parseXlsxBytes(srcBytes);
      return {
        bytes: await workbookToPdfBytes(wb, doc.name),
        mimeType: 'application/pdf',
        extension: 'pdf',
      };
    }
    if (srcFmt === 'pptx' || srcFmt === 'ppsx' || srcFmt === 'odp') {
      const pres =
        srcFmt === 'odp' ? parseOdpBytes(srcBytes) : parsePptxBytes(srcBytes);
      return {
        bytes: await presentationToPdfBytes(pres, doc.name),
        mimeType: 'application/pdf',
        extension: 'pdf',
      };
    }

    const plain = await extractDocumentText(doc);
    const pdfBytes = await textToPdfFn(plain, doc.name);
    return {
      bytes: pdfBytes,
      mimeType: 'application/pdf',
      extension: 'pdf',
    };
  }

  throw new Error(
    `Direct offline conversion from ${srcFmt.toUpperCase()} to ${targetFormat.toUpperCase()} is not supported.`,
  );
}
