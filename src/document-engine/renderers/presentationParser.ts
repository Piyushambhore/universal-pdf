import {XMLParser} from 'fast-xml-parser';
import {
  checkXmlForXxe,
  safeUnzipBuffer,
} from '../security/fileSecurity';
import {uint8ToBase64} from '../../utils/base64';

export interface ParsedSlide {
  slideNumber: number;
  title: string;
  textBlocks: string[];
  tables: string[][][];
  imageDataUris: string[];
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

function extractTextsFromXmlString(xml: string): string[] {
  const blocks: string[] = [];
  const paragraphMatches = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? [];
  for (const p of paragraphMatches) {
    const tMatches = p.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) ?? [];
    const joined = tMatches
      .map(t =>
        t
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'"),
      )
      .join('');
    if (joined.trim().length > 0) {
      blocks.push(joined.trim());
    }
  }
  return blocks;
}

export function parsePptxBytes(bytes: Uint8Array): ParsedPresentation {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open presentation.');
  }
  const {entries, warnings} = unzip;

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

  // Load media data URIs (limit 30 images to bound memory)
  const mediaMap: Record<string, string> = {};
  let imgCount = 0;
  for (const name of Object.keys(entries)) {
    if (!name.startsWith('ppt/media/') || imgCount >= 30) {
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

    // Resolve slide relationships for notes & embedded images
    const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
    const imageDataUris: string[] = [];
    let notes = '';

    if (entries[relsPath]) {
      const relsXml = new TextDecoder('utf-8', {fatal: false}).decode(
        entries[relsPath],
      );
      const parsedRels = xmlParser.parse(relsXml);
      const rels = parsedRels?.Relationships?.Relationship;
      const list = Array.isArray(rels) ? rels : rels ? [rels] : [];
      for (const r of list) {
        const target = String(r['@_Target'] ?? '');
        const resolved = target.startsWith('../')
          ? `ppt/${target.replace(/^(\.\.\/)+/, '')}`
          : `ppt/slides/${target}`;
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

    slides.push({
      slideNumber: slideNum,
      title,
      textBlocks: bodyTexts,
      tables: [],
      imageDataUris,
      notes,
    });
  }

  warnings.push(
    'Slide animations, SmartArt transitions, and audio/video tracks are omitted.',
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
      .map(p => p.replace(/<[^>]+>/g, '').trim())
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
