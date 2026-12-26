import type { DocumentRecord } from '../types/document';

const aliases: Record<string, string> = {
  pdfs: 'pdf',
  excel: 'spreadsheet',
  slides: 'presentation',
  photos: 'image',
  images: 'image',
  spreadsheets: 'spreadsheet',
  archives: 'archive',
};
const normalize = (s: string) =>
  s.normalize('NFKC').toLowerCase().replace(/[_-]+/g, ' ');

export function duplicateSummary(docs: DocumentRecord[]) {
  const seen = new Set<string>();
  const hashes = new Set<string>();
  let bytes = 0;
  for (const doc of docs) {
    if (!doc.sha256 || doc.isInVault) continue;
    if (seen.has(doc.sha256)) {
      hashes.add(doc.sha256);
      bytes += doc.sizeBytes;
    }
    seen.add(doc.sha256);
  }
  return { hashes, bytes };
}

export function libraryMatcher(
  query: string,
  docs: DocumentRecord[],
  now = new Date(),
) {
  let q = normalize(query).trim();
  const size = q.match(
    /(larger than|smaller than|over|under|>|<)\s*(\d+(?:\.\d+)?)\s*(kb|mb|gb)\b/,
  );
  const limit = size
    ? Number(size[2]) * 1024 ** (['kb', 'mb', 'gb'].indexOf(size[3]) + 1)
    : 0;
  if (size) q = q.replace(size[0], '');
  const duplicates = /\bduplicates?\b/.test(q)
    ? duplicateSummary(docs).hashes
    : null;
  const lastMonth = /\b(?:imported )?last month\b/.test(q);
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const terms = q
    .replace(/\b(?:duplicates?|(?:imported )?last month)\b/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (terms.length > 1 || size || duplicates || lastMonth) {
    const i = terms.indexOf('files');
    if (i >= 0) terms.splice(i, 1);
  }
  return (doc: DocumentRecord) => {
    if (doc.isInVault) return false;
    if (duplicates && !duplicates.has(doc.sha256)) return false;
    if (lastMonth && (doc.importedAt < start || doc.importedAt >= end))
      return false;
    if (
      size &&
      (/^(smaller than|under|<)$/.test(size[1])
        ? doc.sizeBytes >= limit
        : doc.sizeBytes <= limit)
    )
      return false;
    const haystack = normalize(
      [doc.name, doc.extension, doc.category].join(' '),
    );
    return terms.every(
      t => haystack.includes(t) || aliases[t] === doc.category,
    );
  };
}
