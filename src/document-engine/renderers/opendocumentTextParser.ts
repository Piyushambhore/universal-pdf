import {checkXmlForXxe, safeUnzipBuffer} from '../security/fileSecurity';
import {uint8ToBase64} from '../../utils/base64';
import type {ParsedWordDocument, WordBlock} from './wordParser';

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function parseOdtBytes(bytes: Uint8Array): ParsedWordDocument {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open ODT document.');
  }
  const contentEntry = unzip.entries['content.xml'];
  if (!contentEntry) {
    throw new Error('Missing content.xml in ODT container.');
  }
  const xml = new TextDecoder('utf-8', {fatal: false}).decode(contentEntry);
  const check = checkXmlForXxe(xml);
  if (!check.safe) {
    throw new Error(check.reason);
  }

  const blocks: WordBlock[] = [];
  const tokenRegex =
    /<text:h\b([^>]*)>([\s\S]*?)<\/text:h>|<text:p\b[^>]*>([\s\S]*?)<\/text:p>|<draw:image\b[^>]*xlink:href="([^"]+)"[^>]*\/?>/g;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(xml)) !== null) {
    if (match[2] !== undefined) {
      const attrs = match[1] ?? '';
      const levelMatch = attrs.match(/text:outline-level="(\d+)"/);
      const level = levelMatch ? Math.min(4, Math.max(1, Number(levelMatch[1]))) : 1;
      const text = decodeXmlEntities(match[2].replace(/<[^>]+>/g, '')).trim();
      if (text) {
        blocks.push({type: 'heading', level, text, runs: [{text}]});
      }
    } else if (match[3] !== undefined) {
      const text = decodeXmlEntities(match[3].replace(/<[^>]+>/g, '')).trim();
      if (text) {
        blocks.push({type: 'paragraph', text, runs: [{text}]});
      }
    } else if (match[4]) {
      const imgPath = match[4];
      const buf = unzip.entries[imgPath];
      if (buf && buf.length < 4 * 1024 * 1024) {
        const ext = imgPath.split('.').pop()?.toLowerCase() ?? 'png';
        if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
          const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
          blocks.push({
            type: 'image',
            imageDataUri: `data:${mime};base64,${uint8ToBase64(buf)}`,
          });
        }
      }
    }
  }

  const plainText = blocks
    .map(b => b.text ?? '')
    .filter(Boolean)
    .join('\n\n');

  return {
    blocks,
    headers: [],
    footers: [],
    plainText,
    warnings: unzip.warnings,
    wordCount: plainText ? plainText.split(/\s+/).length : 0,
  };
}
