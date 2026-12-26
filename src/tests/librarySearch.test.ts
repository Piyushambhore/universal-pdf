import { duplicateSummary, libraryMatcher } from '../services/librarySearch';
import type { DocumentRecord } from '../types/document';
const a = {
  name: 'Math_Notes.pdf',
  category: 'pdf',
  extension: 'pdf',
  sizeBytes: 11 * 1024 ** 2,
  sha256: 'one',
  importedAt: new Date(2026, 11, 2).getTime(),
} as DocumentRecord;
const docs = [
  a,
  { ...a, name: 'copy.pdf' },
  { ...a, sha256: '' },
  { ...a, isInVault: true },
];
test('combines file type, date, size and unordered words', () => {
  const match = (q: string) => libraryMatcher(q, docs, new Date(2027, 0, 4))(a);
  expect(match('PDFs larger than 10 MB')).toBe(true);
  expect(match('notes math imported last month')).toBe(true);
  expect(match('PDFs under 11 MB')).toBe(false);
  expect(match('Excel files over 3 MB')).toBe(false);
});
test('summarises only verified duplicates outside the vault', () => {
  expect(duplicateSummary(docs).bytes).toBe(a.sizeBytes);
  expect(docs.filter(libraryMatcher('duplicates', docs))).toEqual(
    docs.slice(0, 2),
  );
});
