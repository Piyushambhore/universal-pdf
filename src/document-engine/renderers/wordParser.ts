import {XMLParser} from 'fast-xml-parser';
import {
  checkXmlForXxe,
  safeUnzipBuffer,
} from '../security/fileSecurity';
import {uint8ToBase64} from '../../utils/base64';

export type ParagraphAlignment = 'left' | 'center' | 'right' | 'justify';

export interface WordRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  highlightColor?: string;
  fontSizePt?: number;
  linkUrl?: string;
}

export interface WordTableCell {
  text: string;
  backgroundColor?: string;
  alignment?: ParagraphAlignment;
  bold?: boolean;
}

export interface WordBlock {
  type: 'heading' | 'paragraph' | 'list_item' | 'table' | 'image' | 'page_break';
  level?: number;
  alignment?: ParagraphAlignment;
  listMarker?: string;
  text?: string;
  runs?: WordRun[];
  rows?: string[][];
  styledRows?: WordTableCell[][];
  imageDataUri?: string;
}

export interface ParsedWordDocument {
  blocks: WordBlock[];
  headers: string[];
  footers: string[];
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

const HIGHLIGHT_MAP: Record<string, string> = {
  yellow: '#FEF08A',
  green: '#BBF7D0',
  cyan: '#A5F3FC',
  magenta: '#F5D0FE',
  blue: '#BFDBFE',
  red: '#FECACA',
  lightGray: '#E5E7EB',
  darkYellow: '#FDE047',
};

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

function mapAlignment(raw: string): ParagraphAlignment | undefined {
  const v = raw.toLowerCase();
  if (v === 'center') return 'center';
  if (v === 'right' || v === 'end') return 'right';
  if (v === 'both' || v === 'distribute') return 'justify';
  if (v === 'left' || v === 'start') return 'left';
  return undefined;
}

function sanitizeHexColor(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const clean = raw.replace(/^#/, '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean) && clean.toLowerCase() !== 'auto') {
    return `#${clean}`;
  }
  return undefined;
}

function parseDocxParagraph(
  pChildren: Array<Record<string, unknown>>,
  relMap: Record<string, {target: string; external: boolean}>,
  mediaDataUris: Record<string, string>,
  listCounter: {value: number},
): WordBlock[] {
  const out: WordBlock[] = [];
  let headingLevel: number | undefined;
  let isListItem = false;
  let numId: string | undefined;
  let alignment: ParagraphAlignment | undefined;
  let hasPageBreakBefore = false;
  let hasInlinePageBreak = false;
  const runs: WordRun[] = [];

  for (const child of pChildren) {
    if ('w:pPr' in child) {
      const pPr = findChildArray(child, 'w:pPr');
      for (const prop of pPr) {
        if ('w:pStyle' in prop) {
          const attrs = prop[':@'] as Record<string, string> | undefined;
          const styleVal = attrs?.['@_w:val'] ?? '';
          const hMatch =
            styleVal.match(/Heading(\d)/i) ?? styleVal.match(/^h(\d)$/i);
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
        if ('w:jc' in prop) {
          const attrs = prop[':@'] as Record<string, string> | undefined;
          alignment = mapAlignment(attrs?.['@_w:val'] ?? '');
        }
        if ('w:pageBreakBefore' in prop) {
          hasPageBreakBefore = true;
        }
        if ('w:numPr' in prop) {
          isListItem = true;
          const numPr = findChildArray(prop, 'w:numPr');
          for (const np of numPr) {
            if ('w:numId' in np) {
              const attrs = np[':@'] as Record<string, string> | undefined;
              numId = attrs?.['@_w:val'];
            }
          }
        }
      }
    } else if ('w:r' in child || 'w:hyperlink' in child) {
      let linkUrl: string | undefined;
      if ('w:hyperlink' in child) {
        const attrs = child[':@'] as Record<string, string> | undefined;
        const rId = attrs?.['@_r:id'];
        if (rId && relMap[rId]?.external) {
          const target = relMap[rId].target;
          if (/^https?:\/\//i.test(target) || /^mailto:/i.test(target)) {
            linkUrl = target;
          }
        }
      }

      const rNodes =
        'w:hyperlink' in child
          ? findChildArray(child, 'w:hyperlink')
          : [child];
      for (const rWrap of rNodes) {
        const rChildren = findChildArray(rWrap, 'w:r');
        let bold = false;
        let italic = false;
        let underline = Boolean(linkUrl);
        let strike = false;
        let color: string | undefined;
        let highlightColor: string | undefined;
        let fontSizePt: number | undefined;
        let text = '';

        for (const rc of rChildren) {
          if ('w:rPr' in rc) {
            const rPr = findChildArray(rc, 'w:rPr');
            for (const fmt of rPr) {
              const attrs = fmt[':@'] as Record<string, string> | undefined;
              if ('w:b' in fmt && attrs?.['@_w:val'] !== '0') bold = true;
              if ('w:i' in fmt && attrs?.['@_w:val'] !== '0') italic = true;
              if ('w:u' in fmt && attrs?.['@_w:val'] !== 'none') underline = true;
              if ('w:strike' in fmt && attrs?.['@_w:val'] !== '0') strike = true;
              if ('w:color' in fmt) {
                color = sanitizeHexColor(attrs?.['@_w:val']);
              }
              if ('w:highlight' in fmt) {
                const hv = attrs?.['@_w:val'] ?? '';
                highlightColor = HIGHLIGHT_MAP[hv];
              }
              if ('w:sz' in fmt) {
                const halfPts = Number(attrs?.['@_w:val'] ?? 0);
                if (halfPts > 0) {
                  fontSizePt = Math.max(9, Math.min(36, Math.round(halfPts / 2)));
                }
              }
            }
          } else if ('w:t' in rc) {
            text += collectTextFromOrderedNode(rc['w:t']);
          } else if ('w:tab' in rc) {
            text += '  ';
          } else if ('w:br' in rc) {
            const attrs = rc[':@'] as Record<string, string> | undefined;
            if (attrs?.['@_w:type'] === 'page') {
              hasInlinePageBreak = true;
            } else {
              text += '\n';
            }
          } else if ('w:drawing' in rc || 'w:pict' in rc) {
            const rawStr = JSON.stringify(rc);
            const blipMatch = rawStr.match(/"@_r:(?:embed|id)":"([^"]+)"/);
            if (blipMatch) {
              const rel = relMap[blipMatch[1]];
              if (rel && mediaDataUris[rel.target]) {
                out.push({type: 'image', imageDataUri: mediaDataUris[rel.target]});
              }
            }
          }
        }

        if (text.length > 0) {
          runs.push({
            text,
            bold,
            italic,
            underline,
            strike,
            color,
            highlightColor,
            fontSizePt,
            linkUrl,
          });
        }
      }
    }
  }

  if (hasPageBreakBefore) {
    out.push({type: 'page_break'});
  }

  const fullText = runs.map(r => r.text).join('');
  if (fullText.trim().length > 0) {
    if (headingLevel) {
      out.push({
        type: 'heading',
        level: headingLevel,
        alignment,
        text: fullText,
        runs,
      });
    } else if (isListItem) {
      const marker =
        numId && Number(numId) > 1 ? `${++listCounter.value}.` : '•';
      out.push({
        type: 'list_item',
        alignment,
        listMarker: marker,
        text: fullText,
        runs,
      });
    } else {
      listCounter.value = 0;
      out.push({
        type: 'paragraph',
        alignment,
        text: fullText,
        runs,
      });
    }
  }

  if (hasInlinePageBreak) {
    out.push({type: 'page_break'});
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

  const relMap: Record<string, {target: string; external: boolean}> = {};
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
        const external = String(r['@_TargetMode'] ?? '') === 'External';
        const rawTarget = String(r['@_Target']);
        relMap[String(r['@_Id'])] = {
          target: external ? rawTarget : `word/${rawTarget.replace(/^\/+/, '')}`,
          external,
        };
      }
    }
  }

  // Headers and Footers
  const headers: string[] = [];
  const footers: string[] = [];
  for (const name of Object.keys(entries).sort()) {
    if (/^word\/header\d*\.xml$/i.test(name)) {
      const hXml = new TextDecoder('utf-8', {fatal: false}).decode(entries[name]);
      if (checkXmlForXxe(hXml).safe) {
        const txt = hXml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (txt) headers.push(txt);
      }
    } else if (/^word\/footer\d*\.xml$/i.test(name)) {
      const fXml = new TextDecoder('utf-8', {fatal: false}).decode(entries[name]);
      if (checkXmlForXxe(fXml).safe) {
        const txt = fXml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (txt) footers.push(txt);
      }
    }
  }

  // Embedded images (up to 35 images, max 4 MB each)
  const mediaDataUris: Record<string, string> = {};
  let imgCount = 0;
  for (const name of Object.keys(entries)) {
    if (!name.startsWith('word/media/') || imgCount >= 35) {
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
  const listCounter = {value: 0};

  for (const node of bodyChildren) {
    if ('w:p' in node) {
      const pBlocks = parseDocxParagraph(
        findChildArray(node, 'w:p'),
        relMap,
        mediaDataUris,
        listCounter,
      );
      blocks.push(...pBlocks);
    } else if ('w:tbl' in node) {
      const tblChildren = findChildArray(node, 'w:tbl');
      const rows: string[][] = [];
      const styledRows: WordTableCell[][] = [];
      for (const tr of tblChildren) {
        if (!('w:tr' in tr)) {
          continue;
        }
        const cells: string[] = [];
        const styledCells: WordTableCell[] = [];
        for (const tc of findChildArray(tr, 'w:tr')) {
          if ('w:tc' in tc) {
            const tcChildren = findChildArray(tc, 'w:tc');
            let bgColor: string | undefined;
            for (const c of tcChildren) {
              if ('w:tcPr' in c) {
                for (const prop of findChildArray(c, 'w:tcPr')) {
                  if ('w:shd' in prop) {
                    const attrs = prop[':@'] as Record<string, string> | undefined;
                    bgColor = sanitizeHexColor(attrs?.['@_w:fill']);
                  }
                }
              }
            }
            const cellText = collectTextFromOrderedNode(tc['w:tc']).trim();
            cells.push(cellText);
            styledCells.push({
              text: cellText,
              backgroundColor: bgColor,
              bold: rows.length === 0,
            });
          }
        }
        if (cells.length > 0) {
          rows.push(cells);
          styledRows.push(styledCells);
        }
      }
      if (rows.length > 0) {
        blocks.push({type: 'table', rows, styledRows});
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

  return {blocks, headers, footers, plainText, warnings, wordCount};
}

export function parseRtfBytes(bytes: Uint8Array): ParsedWordDocument {
  const raw = new TextDecoder('latin1').decode(bytes);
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
    headers: [],
    footers: [],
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
    headers: [],
    footers: [],
    plainText,
    warnings: [
      `Legacy binary ${formatLabel} format: extracted readable text streams only; complex binary formatting and embedded objects cannot be rendered.`,
    ],
    wordCount: plainText ? plainText.split(/\s+/).length : 0,
  };
}
