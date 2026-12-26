import {XMLParser} from 'fast-xml-parser';
import {
  checkXmlForXxe,
  safeUnzipBuffer,
} from '../security/fileSecurity';
import {uint8ToBase64} from '../../utils/base64';

export interface WordBlock {
  type: 'heading' | 'paragraph' | 'list_item' | 'table' | 'image';
  level?: number;
  text?: string;
  runs?: Array<{text: string; bold?: boolean; italic?: boolean; underline?: boolean}>;
  rows?: string[][];
  imageDataUri?: string;
}

export interface ParsedWordDocument {
  blocks: WordBlock[];
  plainText: string;
  warnings: string[];
  wordCount: number;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  preserveOrder: true,
  trimValues: false,
});

function collectTextFromOrderedNode(node: unknown): string {
  if (typeof node === 'string') {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map(collectTextFromOrderedNode).join('');
  }
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if ('#text' in obj) {
      return String(obj['#text'] ?? '');
    }
    let out = '';
    for (const key of Object.keys(obj)) {
      if (key === ':@') {
        continue;
      }
      if (key === 'w:tab') {
        out += '\t';
      } else if (key === 'w:br') {
        out += '\n';
      } else {
        out += collectTextFromOrderedNode(obj[key]);
      }
    }
    return out;
  }
  return '';
}

function findChildArray(
  node: Record<string, unknown>,
  tagName: string,
): Array<Record<string, unknown>> {
  const val = node[tagName];
  return Array.isArray(val) ? (val as Array<Record<string, unknown>>) : [];
}

function parseDocxParagraph(
  pChildren: Array<Record<string, unknown>>,
  relMap: Record<string, string>,
  mediaDataUris: Record<string, string>,
): WordBlock[] {
  const out: WordBlock[] = [];
  let headingLevel: number | undefined;
  let isListItem = false;
  const runs: Array<{
    text: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
  }> = [];

  for (const child of pChildren) {
    if ('w:pPr' in child) {
      const pPr = findChildArray(child, 'w:pPr');
      for (const prop of pPr) {
        if ('w:pStyle' in prop) {
          const attrs = prop[':@'] as Record<string, string> | undefined;
          const styleVal = attrs?.['@_w:val'] ?? '';
          const hMatch = styleVal.match(/Heading(\d)/i) ?? styleVal.match(/^h(\d)$/i);
          if (hMatch) {
            headingLevel = Math.min(4, Math.max(1, Number(hMatch[1])));
          }
          if (/title/i.test(styleVal)) {
            headingLevel = 1;
          }
          if (/list/i.test(styleVal)) {
            isListItem = true;
          }
        }
        if ('w:numPr' in prop) {
          isListItem = true;
        }
      }
    } else if ('w:r' in child || 'w:hyperlink' in child) {
      const rNodes =
        'w:hyperlink' in child
          ? findChildArray(child, 'w:hyperlink')
          : [child];
      for (const rWrap of rNodes) {
        const rChildren = findChildArray(rWrap, 'w:r');
        let bold = false;
        let italic = false;
        let underline = false;
        let text = '';

        for (const rc of rChildren) {
          if ('w:rPr' in rc) {
            const rPr = findChildArray(rc, 'w:rPr');
            for (const fmt of rPr) {
              if ('w:b' in fmt) bold = true;
              if ('w:i' in fmt) italic = true;
              if ('w:u' in fmt) underline = true;
            }
          } else if ('w:t' in rc) {
            text += collectTextFromOrderedNode(rc['w:t']);
          } else if ('w:tab' in rc) {
            text += '  ';
          } else if ('w:br' in rc) {
            text += '\n';
          } else if ('w:drawing' in rc || 'w:pict' in rc) {
            const rawStr = JSON.stringify(rc);
            const blipMatch = rawStr.match(/"@_r:(?:embed|id)":"([^"]+)"/);
            if (blipMatch) {
              const target = relMap[blipMatch[1]];
              if (target && mediaDataUris[target]) {
                out.push({type: 'image', imageDataUri: mediaDataUris[target]});
              }
            }
          }
        }

        if (text.length > 0) {
          runs.push({text, bold, italic, underline});
        }
      }
    }
  }

  const fullText = runs.map(r => r.text).join('');
  if (fullText.trim().length > 0) {
    if (headingLevel) {
      out.unshift({
        type: 'heading',
        level: headingLevel,
        text: fullText,
        runs,
      });
    } else if (isListItem) {
      out.unshift({
        type: 'list_item',
        text: fullText,
        runs,
      });
    } else {
      out.unshift({
        type: 'paragraph',
        text: fullText,
        runs,
      });
    }
  }

  return out;
}

export function parseDocxBytes(bytes: Uint8Array): ParsedWordDocument {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Failed to open DOCX archive.');
  }
  const {entries, warnings} = unzip;

  const docEntry = entries['word/document.xml'];
  if (!docEntry) {
    throw new Error('Missing word/document.xml inside DOCX container.');
  }

  const docXml = new TextDecoder('utf-8', {fatal: false}).decode(docEntry);
  const xxeCheck = checkXmlForXxe(docXml);
  if (!xxeCheck.safe) {
    throw new Error(xxeCheck.reason);
  }

  // Build relationship map for embedded images
  const relMap: Record<string, string> = {};
  const relsEntry = entries['word/_rels/document.xml.rels'];
  if (relsEntry) {
    const relsXml = new TextDecoder('utf-8', {fatal: false}).decode(relsEntry);
    const stdParser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
    });
    const relParsed = stdParser.parse(relsXml);
    const rels = relParsed?.Relationships?.Relationship;
    const relList = Array.isArray(rels) ? rels : rels ? [rels] : [];
    for (const r of relList) {
      if (r['@_Id'] && r['@_Target']) {
        relMap[String(r['@_Id'])] = `word/${String(r['@_Target']).replace(/^\/+/, '')}`;
      }
    }
  }

  // Load embedded images safely (up to 25 images, max 4 MB each)
  const mediaDataUris: Record<string, string> = {};
  let imgCount = 0;
  for (const name of Object.keys(entries)) {
    if (!name.startsWith('word/media/') || imgCount >= 25) {
      continue;
    }
    const imgBytes = entries[name];
    if (imgBytes.length > 4 * 1024 * 1024) {
      continue;
    }
    const ext = name.split('.').pop()?.toLowerCase() ?? 'png';
    const mime =
      ext === 'jpg' || ext === 'jpeg'
        ? 'image/jpeg'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
            ? 'image/gif'
            : 'image/png';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
      mediaDataUris[name] = `data:${mime};base64,${uint8ToBase64(imgBytes)}`;
      imgCount += 1;
    }
  }

  const ordered = xmlParser.parse(docXml) as Array<Record<string, unknown>>;
  const docNode = ordered.find(n => 'w:document' in n);
  const docChildren = docNode ? findChildArray(docNode, 'w:document') : [];
  const bodyNode = docChildren.find(n => 'w:body' in n);
  const bodyChildren = bodyNode ? findChildArray(bodyNode, 'w:body') : [];

  const blocks: WordBlock[] = [];
  for (const node of bodyChildren) {
    if ('w:p' in node) {
      const pBlocks = parseDocxParagraph(
        findChildArray(node, 'w:p'),
        relMap,
        mediaDataUris,
      );
      blocks.push(...pBlocks);
    } else if ('w:tbl' in node) {
      const tblChildren = findChildArray(node, 'w:tbl');
      const rows: string[][] = [];
      for (const tr of tblChildren) {
        if (!('w:tr' in tr)) {
          continue;
        }
        const cells: string[] = [];
        for (const tc of findChildArray(tr, 'w:tr')) {
          if ('w:tc' in tc) {
            cells.push(collectTextFromOrderedNode(tc['w:tc']).trim());
          }
        }
        if (cells.length > 0) {
          rows.push(cells);
        }
      }
      if (rows.length > 0) {
        blocks.push({type: 'table', rows});
      }
    }
  }

  const plainText = blocks
    .map(b =>
      b.type === 'table'
        ? (b.rows ?? []).map(r => r.join('\t')).join('\n')
        : b.text ?? '',
    )
    .filter(Boolean)
    .join('\n\n');

  const wordCount = plainText.trim()
    ? plainText.trim().split(/\s+/).length
    : 0;

  return {blocks, plainText, warnings, wordCount};
}

export function parseRtfBytes(bytes: Uint8Array): ParsedWordDocument {
  const raw = new TextDecoder('latin1').decode(bytes);
  // Strip RTF header destinations like fonttbl, colortbl, stylesheet, pict, info
  let cleaned = raw.replace(
    /\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|header|footer)[^}]*(?:\{[^}]*\}[^}]*)*\}/gi,
    '',
  );
  cleaned = cleaned
    .replace(/\\par\b/g, '\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/\\u(-?\d+)\??/g, (_m, code) => {
      const n = Number(code);
      return String.fromCharCode(n < 0 ? n + 65536 : n);
    })
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\r\n/g, '\n');

  const paragraphs = cleaned
    .split(/\n{2,}|\n/)
    .map(s => s.trim())
    .filter(Boolean);

  const blocks: WordBlock[] = paragraphs.map(p => ({
    type: 'paragraph',
    text: p,
    runs: [{text: p}],
  }));
  const plainText = paragraphs.join('\n\n');

  return {
    blocks,
    plainText,
    warnings: [
      'RTF rendered as structured reflowable text; embedded binary OLE objects are omitted.',
    ],
    wordCount: plainText ? plainText.split(/\s+/).length : 0,
  };
}

export function parseLegacyOleTextBytes(
  bytes: Uint8Array,
  formatLabel: string,
): ParsedWordDocument {
  // Scan UTF-16LE and printable ASCII runs from OLE2 binary streams safely
  const runs: string[] = [];
  let asciiBuf = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if ((b >= 32 && b <= 126) || b === 10 || b === 13 || b === 9) {
      asciiBuf += String.fromCharCode(b);
    } else {
      if (asciiBuf.trim().length >= 8 && /[A-Za-z]{3,}/.test(asciiBuf)) {
        runs.push(asciiBuf.trim());
      }
      asciiBuf = '';
    }
  }
  if (asciiBuf.trim().length >= 8) {
    runs.push(asciiBuf.trim());
  }

  // Filter out common OLE2 structural noise
  const filtered = runs
    .filter(
      r =>
        !/^(Root Entry|WordDocument|Workbook|PowerPoint Document|SummaryInformation|DocumentSummaryInformation|1Table|0Table|CompObj|Microsoft)/i.test(
          r,
        ),
    )
    .slice(0, 600);

  const plainText = filtered.join('\n\n');
  const blocks: WordBlock[] = filtered.map(text => ({
    type: 'paragraph',
    text,
    runs: [{text}],
  }));

  return {
    blocks,
    plainText,
    warnings: [
      `Legacy binary ${formatLabel} format: showing extracted readable text streams. Complex layout and embedded objects are not rendered.`,
    ],
    wordCount: plainText ? plainText.split(/\s+/).length : 0,
  };
}
