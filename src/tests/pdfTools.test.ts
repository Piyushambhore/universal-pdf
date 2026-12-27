import {PDFDocument} from '@cantoo/pdf-lib';
import {zipSync} from 'fflate';
import {
  addPageNumbersToPdf,
  convertTextToPdfBytes,
  cropPdfPages,
  parsePageRangeSpec,
  presentationToPdfBytes,
  redactPdfPagePermanently,
  signPdfWithStrokes,
  wordDocToPdfBytes,
  workbookToPdfBytes,
} from '../document-engine/converters/pdfTools';
import {parseDocxBytes} from '../document-engine/renderers/wordParser';
import {parseXlsxBytes} from '../document-engine/renderers/spreadsheetParser';
import {parsePptxBytes} from '../document-engine/renderers/presentationParser';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {base64ToUint8, uint8ToBase64} from '../utils/base64';

describe('PDF Tools, Office-to-PDF, Signing & Redaction', () => {
  test('generates multi-page PDF from text and parses page range specs', async () => {
    const longText = Array.from({length: 140}, (_, i) => `Line ${i + 1}: Sample text`).join('\n');
    const pdfBytes = await convertTextToPdfBytes(longText, 'Generated');
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(2);

    expect(parsePageRangeSpec('1, 3-5, 2', 10)).toEqual([1, 3, 4, 5, 2]);
  });

  test('adds page numbers, crops pages, signs with vector strokes, and permanently redacts', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 600]).drawText('Sensitive SSN 123-45-6789');
    doc.addPage([400, 600]).drawText('Second Page');
    const baseB64 = uint8ToBase64(await doc.save());

    (ReactNativeBlobUtil.fs.readFile as jest.Mock).mockResolvedValue(baseB64);

    const numbered = await addPageNumbersToPdf('/mock.pdf', 'bottom-center');
    expect((await PDFDocument.load(numbered)).getPageCount()).toBe(2);

    const cropped = await cropPdfPages('/mock.pdf', {
      top: 20,
      right: 20,
      bottom: 20,
      left: 20,
    });
    const croppedDoc = await PDFDocument.load(cropped);
    expect(croppedDoc.getPage(0).getCropBox().width).toBe(360);

    const signed = await signPdfWithStrokes(
      '/mock.pdf',
      1,
      [{points: [{x: 0.1, y: 0.5}, {x: 0.8, y: 0.4}]}],
      {xRatio: 0.5, yRatio: 0.7, widthRatio: 0.4, heightRatio: 0.15},
    );
    expect((await PDFDocument.load(signed)).getPageCount()).toBe(2);

    const redacted = await redactPdfPagePermanently('/mock.pdf', 1, [
      {x: 0.1, y: 0.1, width: 0.6, height: 0.1},
    ]);
    expect((await PDFDocument.load(redacted)).getPageCount()).toBe(2);
    void base64ToUint8;
  });

  test('converts parsed DOCX, XLSX, and PPTX into PDFs offline', async () => {
    const enc = (s: string) => new TextEncoder().encode(s);

    const docx = zipSync({
      'word/document.xml': enc(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Agreement</w:t></w:r></w:p><w:p><w:r><w:t>Terms apply.</w:t></w:r></w:p></w:body></w:document>',
      ),
    });
    const wordPdf = await wordDocToPdfBytes(parseDocxBytes(docx), 'Agreement');
    expect((await PDFDocument.load(wordPdf)).getPageCount()).toBe(1);

    const xlsx = zipSync({
      'xl/workbook.xml': enc(
        '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Q1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': enc(
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      'xl/worksheets/sheet1.xml': enc(
        '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Sales</t></is></c><c r="B1"><v>99</v></c></row></sheetData><mergeCells><mergeCell ref="A1:A1"/></mergeCells></worksheet>',
      ),
    });
    const xlPdf = await workbookToPdfBytes(parseXlsxBytes(xlsx), 'Q1');
    expect((await PDFDocument.load(xlPdf)).getPageCount()).toBe(1);

    const pptx = zipSync({
      'ppt/slides/slide1.xml': enc(
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6000000" cy="2000000"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:t>Deck Title</a:t></a:r></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      ),
    });
    const pptPdf = await presentationToPdfBytes(parsePptxBytes(pptx), 'Deck');
    expect((await PDFDocument.load(pptPdf)).getPageCount()).toBe(1);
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
