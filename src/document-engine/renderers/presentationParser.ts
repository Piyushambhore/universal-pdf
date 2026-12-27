import {XMLParser} from 'fast-xml-parser';
import {
  checkXmlForXxe,
  safeUnzipBuffer,
} from '../security/fileSecurity';
import {uint8ToBase64} from '../../utils/base64';

export interface SlideElement {
  kind: 'text' | 'image' | 'table';
  /** Normalized 0..1 coordinates inside the slide canvas */
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  fontSizePt?: number;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  textColor?: string;
  fillColor?: string;
  imageDataUri?: string;
  tableRows?: string[][];
}

export interface ParsedSlide {
  slideNumber: number;
  title: string;
  textBlocks: string[];
  tables: string[][][];
  imageDataUris: string[];
  elements: SlideElement[];
  aspectRatio: number;
  backgroundColor?: string;
  notes: string;
}

export interface ParsedPresentation {
  slides: ParsedSlide[];
  warnings: string[];
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
});

function toArray<T>(val: T | T[] | undefined): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? val : [val];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractTextsFromXmlString(xml: string): string[] {
  const blocks: string[] = [];
  const paragraphMatches = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? [];
  for (const p of paragraphMatches) {
    const tMatches = p.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) ?? [];
    const joined = tMatches
      .map(t => decodeXmlEntities(t.replace(/<[^>]+>/g, '')))
      .join('');
    if (joined.trim().length > 0) {
      blocks.push(joined.trim());
    }
  }
  return blocks;
}

function parseSrgb(node: unknown): string | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const raw = JSON.stringify(node);
  const m = raw.match(/"@_val":"([0-9a-fA-F]{6})"/);
  return m ? `#${m[1]}` : undefined;
}

function parseXfrm(
  xfrm: Record<string, unknown> | undefined,
  slideCx: number,
  slideCy: number,
): {x: number; y: number; w: number; h: number} | null {
  if (!xfrm) return null;
  const off = xfrm['a:off'] as Record<string, unknown> | undefined;
  const ext = xfrm['a:ext'] as Record<string, unknown> | undefined;
  if (!off || !ext) return null;
  const x = Number(off['@_x'] ?? 0) / slideCx;
  const y = Number(off['@_y'] ?? 0) / slideCy;
  const w = Number(ext['@_cx'] ?? 0) / slideCx;
  const h = Number(ext['@_cy'] ?? 0) / slideCy;
  if (!Number.isFinite(x) || !Number.isFinite(w) || w <= 0 || h <= 0) {
    return null;
  }
  return {
    x: Math.max(0, Math.min(0.95, x)),
    y: Math.max(0, Math.min(0.95, y)),
    w: Math.max(0.05, Math.min(1, w)),
    h: Math.max(0.04, Math.min(1, h)),
  };
}

function parsePositionedSlideElements(
  slideXml: string,
  slideCx: number,
  slideCy: number,
  relTargetMap: Record<string, string>,
  mediaMap: Record<string, string>,
): {
  elements: SlideElement[];
  tables: string[][][];
  backgroundColor?: string;
} {
  const parsed = xmlParser.parse(slideXml);
  const sld = parsed?.['p:sld'];
  const cSld = sld?.['p:cSld'];
  const backgroundColor = parseSrgb(cSld?.['p:bg']);
  const spTree = cSld?.['p:spTree'];

  const elements: SlideElement[] = [];
  const tables: string[][][] = [];

  for (const sp of toArray(spTree?.['p:sp'])) {
    const spObj = sp as Record<string, unknown>;
    const spPr = spObj['p:spPr'] as Record<string, unknown> | undefined;
    const box = parseXfrm(
      spPr?.['a:xfrm'] as Record<string, unknown> | undefined,
      slideCx,
      slideCy,
    );
    const fillColor = parseSrgb(spPr?.['a:solidFill']);

    const txBody = spObj['p:txBody'] as Record<string, unknown> | undefined;
    const paras = toArray(txBody?.['a:p']);
    const lines: string[] = [];
    let fontSizePt: number | undefined;
    let bold = false;
    let textColor: string | undefined;
    let align: SlideElement['align'];

    for (const p of paras) {
      const pObj = p as Record<string, unknown>;
      const algn = String(
        (pObj['a:pPr'] as Record<string, unknown>)?.['@_algn'] ?? '',
      );
      if (algn === 'ctr') align = 'center';
      else if (algn === 'r') align = 'right';

      const runs = toArray(pObj['a:r']);
      let lineText = '';
      for (const r of runs) {
        const rObj = r as Record<string, unknown>;
        const rPr = rObj['a:rPr'] as Record<string, unknown> | undefined;
        if (rPr) {
          if (rPr['@_b'] === '1') bold = true;
          const sz = Number(rPr['@_sz'] ?? 0);
          if (sz > 0 && !fontSizePt) {
            fontSizePt = Math.round(sz / 100);
          }
          if (!textColor) {
            textColor = parseSrgb(rPr['a:solidFill']);
          }
        }
        if (rObj['a:t'] != null) {
          lineText += String(rObj['a:t']);
        }
      }
      if (lineText.trim()) lines.push(lineText.trim());
    }

    if ((lines.length > 0 || fillColor) && box) {
      elements.push({
        kind: 'text',
        ...box,
        text: lines.join('\n'),
        fontSizePt,
        bold,
        align,
        textColor,
        fillColor,
      });
    }
  }

  for (const pic of toArray(spTree?.['p:pic'])) {
    const picObj = pic as Record<string, unknown>;
    const spPr = picObj['p:spPr'] as Record<string, unknown> | undefined;
    const box = parseXfrm(
      spPr?.['a:xfrm'] as Record<string, unknown> | undefined,
      slideCx,
      slideCy,
    );
    const blip = (picObj['p:blipFill'] as Record<string, unknown>)?.['a:blip'] as
      | Record<string, unknown>
      | undefined;
    const rId = String(blip?.['@_r:embed'] ?? '');
    const resolvedPath = relTargetMap[rId];
    const dataUri = resolvedPath ? mediaMap[resolvedPath] : undefined;
    if (box && dataUri) {
      elements.push({
        kind: 'image',
        ...box,
        imageDataUri: dataUri,
      });
    }
  }

  for (const gf of toArray(spTree?.['p:graphicFrame'])) {
    const gfObj = gf as Record<string, unknown>;
    const box = parseXfrm(
      gfObj['p:xfrm'] as Record<string, unknown> | undefined,
      slideCx,
      slideCy,
    );
    const tbl = (
      (gfObj['a:graphic'] as Record<string, unknown>)?.[
        'a:graphicData'
      ] as Record<string, unknown>
    )?.['a:tbl'] as Record<string, unknown> | undefined;
    if (!tbl) continue;

    const rows: string[][] = [];
    for (const tr of toArray(tbl['a:tr'])) {
      const cells: string[] = [];
      for (const tc of toArray((tr as Record<string, unknown>)['a:tc'])) {
        const raw = JSON.stringify(tc);
        const texts = raw.match(/"a:t":"([^"]*)"/g) ?? [];
        cells.push(texts.map(m => m.slice(7, -1)).join(' ').trim());
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) {
      tables.push(rows);
      if (box) {
        elements.push({kind: 'table', ...box, tableRows: rows});
      }
    }
  }

  return {elements, tables, backgroundColor};
}

export function parsePptxBytes(bytes: Uint8Array): ParsedPresentation {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open presentation.');
  }
  const {entries, warnings} = unzip;

  let slideCx = 12192000; // Default 16:9 EMU
  let slideCy = 6858000;
  if (entries['ppt/presentation.xml']) {
    const presXml = new TextDecoder('utf-8', {fatal: false}).decode(
      entries['ppt/presentation.xml'],
    );
    const szMatch = presXml.match(/<p:sldSz\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/);
    if (szMatch) {
      slideCx = Math.max(1, Number(szMatch[1]));
      slideCy = Math.max(1, Number(szMatch[2]));
    }
  }
  const aspectRatio = slideCx / slideCy;

  const slideNames = Object.keys(entries)
    .filter(n => /^ppt\/slides\/slide(\d+)\.xml$/i.test(n))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      return na - nb;
    });

  if (slideNames.length === 0) {
    throw new Error('No slides found inside presentation container.');
  }

  const mediaMap: Record<string, string> = {};
  let imgCount = 0;
  for (const name of Object.keys(entries)) {
    if (!name.startsWith('ppt/media/') || imgCount >= 35) {
      continue;
    }
    const buf = entries[name];
    if (buf.length > 3 * 1024 * 1024) {
      continue;
    }
    const ext = name.split('.').pop()?.toLowerCase() ?? 'png';
    if (!['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
      continue;
    }
    const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    mediaMap[name] = `data:${mime};base64,${uint8ToBase64(buf)}`;
    imgCount += 1;
  }

  const slides: ParsedSlide[] = [];
  for (let i = 0; i < slideNames.length; i += 1) {
    const slidePath = slideNames[i];
    const slideNum = Number(slidePath.match(/slide(\d+)\.xml/i)?.[1] ?? i + 1);
    const slideXml = new TextDecoder('utf-8', {fatal: false}).decode(
      entries[slidePath],
    );
    const xxe = checkXmlForXxe(slideXml);
    if (!xxe.safe) {
      warnings.push(`Blocked unsafe XML in slide ${slideNum}.`);
      continue;
    }

    const texts = extractTextsFromXmlString(slideXml);
    const title = texts[0] ?? `Slide ${slideNum}`;
    const bodyTexts = texts.slice(1);

    const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
    const relTargetMap: Record<string, string> = {};
    const imageDataUris: string[] = [];
    let notes = '';

    if (entries[relsPath]) {
      const relsXml = new TextDecoder('utf-8', {fatal: false}).decode(
        entries[relsPath],
      );
      const parsedRels = xmlParser.parse(relsXml);
      for (const r of toArray(parsedRels?.Relationships?.Relationship)) {
        const rId = String(r['@_Id'] ?? '');
        const target = String(r['@_Target'] ?? '');
        const resolved = target.startsWith('../')
          ? `ppt/${target.replace(/^(\.\.\/)+/, '')}`
          : `ppt/slides/${target}`;
        relTargetMap[rId] = resolved;
        if (mediaMap[resolved]) {
          imageDataUris.push(mediaMap[resolved]);
        } else if (/notesSlide\d+\.xml/i.test(resolved) && entries[resolved]) {
          const notesXml = new TextDecoder('utf-8', {fatal: false}).decode(
            entries[resolved],
          );
          notes = extractTextsFromXmlString(notesXml).join('\n');
        }
      }
    }

    const {elements, tables, backgroundColor} = parsePositionedSlideElements(
      slideXml,
      slideCx,
      slideCy,
      relTargetMap,
      mediaMap,
    );

    slides.push({
      slideNumber: slideNum,
      title,
      textBlocks: bodyTexts,
      tables,
      imageDataUris,
      elements,
      aspectRatio,
      backgroundColor,
      notes,
    });
  }

  warnings.push(
    'Slide transitions and motion animations are omitted in static slide view.',
  );

  return {slides, warnings};
}

export function parseOdpBytes(bytes: Uint8Array): ParsedPresentation {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open ODP presentation.');
  }
  const content = unzip.entries['content.xml'];
  if (!content) {
    throw new Error('Missing content.xml in ODP presentation.');
  }
  const xml = new TextDecoder('utf-8', {fatal: false}).decode(content);
  const check = checkXmlForXxe(xml);
  if (!check.safe) {
    throw new Error(check.reason);
  }

  const pageMatches = xml.match(/<draw:page\b[\s\S]*?<\/draw:page>/g) ?? [];
  const slides: ParsedSlide[] = pageMatches.map((pageXml, idx) => {
    const pMatches = pageXml.match(/<text:p[^>]*>([\s\S]*?)<\/text:p>/g) ?? [];
    const texts = pMatches
      .map(p => decodeXmlEntities(p.replace(/<[^>]+>/g, '')).trim())
      .filter(Boolean);
    const notesMatch = pageXml.match(
      /<presentation:notes\b[\s\S]*?<\/presentation:notes>/,
    );
    const notes = notesMatch
      ? notesMatch[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      : '';

    return {
      slideNumber: idx + 1,
      title: texts[0] ?? `Slide ${idx + 1}`,
      textBlocks: texts.slice(1),
      tables: [],
      imageDataUris: [],
      elements: [],
      aspectRatio: 16 / 9,
      notes,
    };
  });

  return {
    slides,
    warnings: [
      ...unzip.warnings,
      'OpenDocument Presentation transitions and vector animations are omitted.',
    ],
  };
}
