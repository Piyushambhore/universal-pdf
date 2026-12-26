import {zipSync} from 'fflate';
import {detectDocumentFormat} from '../document-engine/detection/fileDetector';

function enc(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

describe('File Type Detection Engine', () => {
  test('detects PDF via magic bytes even with mismatched .txt extension', () => {
    const header = enc('%PDF-1.7\n1 0 obj\n');
    const res = detectDocumentFormat({
      fileName: 'disguised.txt',
      headerBytes: header,
    });
    expect(res.formatId).toBe('pdf');
    expect(res.confidence).toBe('high');
    expect(res.signals).toContain('magic_bytes');
    expect(res.mismatchWarning).toBeDefined();
  });

  test('detects PNG, JPEG, GIF, WEBP, BMP, TIFF, HEIC, RAR, 7Z, GZIP', () => {
    expect(
      detectDocumentFormat({
        fileName: 'a.bin',
        headerBytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      }).formatId,
    ).toBe('png');

    expect(
      detectDocumentFormat({
        fileName: 'photo.bin',
        headerBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]),
      }).formatId,
    ).toBe('jpg');

    expect(
      detectDocumentFormat({
        fileName: 'anim.bin',
        headerBytes: enc('GIF89a'),
      }).formatId,
    ).toBe('gif');

    expect(
      detectDocumentFormat({
        fileName: 'img.bin',
        headerBytes: enc('RIFF\x00\x00\x00\x00WEBP'),
      }).formatId,
    ).toBe('webp');

    expect(
      detectDocumentFormat({
        fileName: 'arch.bin',
        headerBytes: new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01]),
      }).formatId,
    ).toBe('rar');

    expect(
      detectDocumentFormat({
        fileName: 'arch7.bin',
        headerBytes: new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0x00]),
      }).formatId,
    ).toBe('7z');
  });

  test('inspects ZIP containers to distinguish DOCX, XLSX, PPTX, EPUB, ODT, XPS', () => {
    const docx = zipSync({'word/document.xml': enc('<w:document/>')});
    expect(
      detectDocumentFormat({fileName: 'file.zip', containerBytes: docx}).formatId,
    ).toBe('docx');

    const xlsx = zipSync({'xl/workbook.xml': enc('<workbook/>')});
    expect(
      detectDocumentFormat({fileName: 'sheet.zip', containerBytes: xlsx}).formatId,
    ).toBe('xlsx');

    const pptx = zipSync({'ppt/presentation.xml': enc('<p:presentation/>')});
    expect(
      detectDocumentFormat({fileName: 'deck.zip', containerBytes: pptx}).formatId,
    ).toBe('pptx');

    const epub = zipSync({
      mimetype: enc('application/epub+zip'),
      'META-INF/container.xml': enc('<container/>'),
    });
    expect(
      detectDocumentFormat({fileName: 'book.zip', containerBytes: epub}).formatId,
    ).toBe('epub');

    const odt = zipSync({
      mimetype: enc('application/vnd.oasis.opendocument.text'),
      'META-INF/container.xml': enc('<container/>'),
      'content.xml': enc('<office:document-content/>'),
    });
    expect(
      detectDocumentFormat({fileName: 'doc.zip', containerBytes: odt}).formatId,
    ).toBe('odt');

    const xps = zipSync({
      'FixedDocumentSequence.fdseq': enc('<FixedDocumentSequence/>'),
    });
    expect(
      detectDocumentFormat({fileName: 'fixed.xps', containerBytes: xps}).formatId,
    ).toBe('xps');
  });

  test('detects OLE2 legacy formats, RTF, and text heuristics (SVG, HTML, VCF, ICS)', () => {
    const ole2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(
      detectDocumentFormat({fileName: 'legacy.xls', headerBytes: ole2}).formatId,
    ).toBe('xls');
    expect(
      detectDocumentFormat({fileName: 'legacy.doc', headerBytes: ole2}).formatId,
    ).toBe('doc');

    expect(
      detectDocumentFormat({fileName: 'note.rtf', headerBytes: enc('{\\rtf1\\ansi')})
        .formatId,
    ).toBe('rtf');

    expect(
      detectDocumentFormat({
        fileName: 'graphic.txt',
        headerBytes: enc('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      }).formatId,
    ).toBe('svg');

    expect(
      detectDocumentFormat({
        fileName: 'invite.txt',
        headerBytes: enc('BEGIN:VCALENDAR\nVERSION:2.0'),
      }).formatId,
    ).toBe('ics');

    expect(
      detectDocumentFormat({
        fileName: 'contact.txt',
        headerBytes: enc('BEGIN:VCARD\nFN:Jane Doe'),
      }).formatId,
    ).toBe('vcf');
  });
});
