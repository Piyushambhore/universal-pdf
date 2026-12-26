import {PDFDocument} from '@cantoo/pdf-lib';
import {
  convertTextToPdfBytes,
  parsePageRangeSpec,
} from '../document-engine/converters/pdfTools';

describe('PDF Tools & Large PDF Handling', () => {
  test('generates multi-page PDF from text and parses page range specs', async () => {
    const longText = Array.from({length: 140}, (_, i) => `Line ${i + 1}: Sample text`).join('\n');
    const pdfBytes = await convertTextToPdfBytes(longText, 'Generated');
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(2);

    expect(parsePageRangeSpec('1, 3-5, 2', 10)).toEqual([1, 3, 4, 5, 2]);
  });

  test('encrypts and unlocks PDF only with valid password', async () => {
    if (typeof globalThis.crypto?.getRandomValues !== 'function') {
      const nodeCrypto = require('crypto');
      (globalThis as unknown as {crypto: {getRandomValues: (arr: Uint8Array) => Uint8Array}}).crypto = {
        getRandomValues(arr: Uint8Array) {
          return nodeCrypto.randomFillSync(arr);
        },
      };
    }

    const doc = await PDFDocument.create();
    doc.addPage([300, 400]).drawText('Secret PDF Content');
    doc.encrypt({
      userPassword: 'open-sesame',
      ownerPassword: 'owner-secret',
    });
    const encryptedBytes = await doc.save();

    await expect(PDFDocument.load(encryptedBytes)).rejects.toThrow();

    await expect(
      PDFDocument.load(encryptedBytes, {password: 'wrong-pass'}),
    ).rejects.toThrow();

    const unlocked = await PDFDocument.load(encryptedBytes, {
      password: 'open-sesame',
    });
    expect(unlocked.getPageCount()).toBe(1);
  });

  test('handles large 120-page PDF creation and selective extraction cleanly', async () => {
    const big = await PDFDocument.create();
    for (let i = 0; i < 120; i += 1) {
      big.addPage([400, 600]);
    }
    const bytes = await big.save({useObjectStreams: true});
    const reloaded = await PDFDocument.load(bytes);
    expect(reloaded.getPageCount()).toBe(120);

    const extracted = await PDFDocument.create();
    const pages = await extracted.copyPages(reloaded, [0, 59, 119]);
    for (const p of pages) extracted.addPage(p);
    expect(extracted.getPageCount()).toBe(3);
  });
});
