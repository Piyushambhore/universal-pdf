import {gzipSync, zipSync} from 'fflate';
import {
  parseDocxBytes,
  parseRtfBytes,
} from '../document-engine/renderers/wordParser';
import {
  parseCsvOrTsvText,
  parseOdsBytes,
  parseXlsxBytes,
} from '../document-engine/renderers/spreadsheetParser';
import {parsePptxBytes} from '../document-engine/renderers/presentationParser';
import {parseOdtBytes} from '../document-engine/renderers/opendocumentTextParser';
import {
  parseEpubBytes,
  parseFb2Bytes,
} from '../document-engine/renderers/ebookParser';
import {
  createZipArchiveBuffer,
  inspectArchiveBytes,
} from '../document-engine/renderers/archiveParser';
import {
  parseEmlText,
  parseIcsText,
  parseVcfText,
  parseXpsBytes,
} from '../document-engine/renderers/structuredFormatsParser';

function enc(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

describe('Universal Document Parsers & Converters', () => {
  test('parses DOCX headings, paragraphs, bold text, and tables', () => {
    const docx = zipSync({
      'word/document.xml': enc(
        `<?xml version="1.0" encoding="UTF-8"?>
         <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
           <w:body>
             <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Project Brief</w:t></w:r></w:p>
             <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Offline</w:t></w:r><w:r><w:t> viewer.</w:t></w:r></w:p>
             <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Col1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Col2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
           </w:body>
         </w:document>`,
      ),
    });
    const parsed = parseDocxBytes(docx);
    expect(parsed.blocks[0].type).toBe('heading');
    expect(parsed.blocks[0].text).toBe('Project Brief');
    expect(parsed.blocks[1].runs?.[0].bold).toBe(true);
    expect(parsed.blocks[2].type).toBe('table');
    expect(parsed.blocks[2].rows?.[0]).toEqual(['Col1', 'Col2']);
  });

  test('parses RTF and ODT documents cleanly', () => {
    const rtf = enc('{\\rtf1\\ansi Hello \\b World\\b0\\par Second line}');
    const rtfRes = parseRtfBytes(rtf);
    expect(rtfRes.plainText).toContain('Hello');
    expect(rtfRes.plainText).toContain('Second line');

    const odt = zipSync({
      'content.xml': enc(
        '<office:document-content><office:body><office:text><text:h text:outline-level="1">Title</text:h><text:p>Body text</text:p></office:text></office:body></office:document-content>',
      ),
    });
    const odtRes = parseOdtBytes(odt);
    expect(odtRes.blocks.length).toBe(2);
    expect(odtRes.blocks[0].type).toBe('heading');
    expect(odtRes.blocks[1].text).toBe('Body text');
  });

  test('parses XLSX with shared strings, formulas, frozen panes, and large sheets', () => {
    const xlsx = zipSync({
      'xl/workbook.xml': enc(
        '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': enc(
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      'xl/sharedStrings.xml': enc('<sst><si><t>Item</t></si><si><t>Cost</t></si></sst>'),
      'xl/worksheets/sheet1.xml': enc(
        `<worksheet>
           <sheetViews><sheetView><pane ySplit="1" state="frozen"/></sheetView></sheetViews>
           <sheetData>
             <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
             <row r="2"><c r="A2" t="inlineStr"><is><t>Rent</t></is></c><c r="B2"><f>1000+200</f><v>1200</v></c></row>
           </sheetData>
         </worksheet>`,
      ),
    });
    const wb = parseXlsxBytes(xlsx);
    expect(wb.sheets[0].name).toBe('Budget');
    expect(wb.sheets[0].frozenRows).toBe(1);
    expect(wb.sheets[0].rows[0][0].value).toBe('Item');
    expect(wb.sheets[0].rows[1][1].value).toBe('1200');
    expect(wb.sheets[0].rows[1][1].formula).toBe('=1000+200');
  });

  test('parses large CSV and ODS spreadsheets', () => {
    const lines = ['id,name,amount'];
    for (let i = 1; i <= 1500; i += 1) {
      lines.push(`${i},"Row, ${i}",${i * 10}`);
    }
    const csvWb = parseCsvOrTsvText(lines.join('\n'), ',', 'BigCSV');
    expect(csvWb.sheets[0].rows.length).toBe(1501);
    expect(csvWb.sheets[0].rows[1][1].value).toBe('Row, 1');

    const ods = zipSync({
      'content.xml': enc(
        '<office:document-content><office:body><office:spreadsheet><table:table table:name="Data"><table:table-row><table:table-cell><text:p>A</text:p></table:table-cell><table:table-cell><text:p>B</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>',
      ),
    });
    const odsWb = parseOdsBytes(ods);
    expect(odsWb.sheets[0].name).toBe('Data');
    expect(odsWb.sheets[0].rows[0].map(c => c.value)).toEqual(['A', 'B']);
  });

  test('parses PPTX slides and speaker notes', () => {
    const pptx = zipSync({
      'ppt/slides/slide1.xml': enc(
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>Q4 Summary</a:t></a:r></a:p><a:p><a:r><a:t>Revenue grew 24%</a:t></a:r></a:p></p:sld>',
      ),
      'ppt/slides/_rels/slide1.xml.rels': enc(
        '<Relationships><Relationship Id="rId1" Target="../notesSlides/notesSlide1.xml"/></Relationships>',
      ),
      'ppt/notesSlides/notesSlide1.xml': enc(
        '<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>Mention APAC expansion</a:t></a:r></a:p></p:notes>',
      ),
    });
    const pres = parsePptxBytes(pptx);
    expect(pres.slides.length).toBe(1);
    expect(pres.slides[0].title).toBe('Q4 Summary');
    expect(pres.slides[0].notes).toContain('APAC');
  });

  test('parses EPUB, FB2, XPS, EML, VCF, ICS, and ZIP/GZIP archives', () => {
    const epub = zipSync({
      'META-INF/container.xml': enc(
        '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
      ),
      'OEBPS/content.opf': enc(
        '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Test Book</dc:title><dc:creator>Author</dc:creator></metadata><manifest><item id="ch1" href="ch1.xhtml"/></manifest><spine><itemref idref="ch1"/></spine></package>',
      ),
      'OEBPS/ch1.xhtml': enc('<html><body><h1>Chapter One</h1><p>Hello reader<script>bad()</script></p></body></html>'),
    });
    const epubRes = parseEpubBytes(epub);
    expect(epubRes.title).toBe('Test Book');
    expect(epubRes.chapters[0].html).not.toContain('<script');
    expect(epubRes.chapters[0].plainText).toContain('Hello reader');

    const fb2 = enc(
      '<FictionBook><description><title-info><book-title>Space</book-title></title-info></description><body><section><p>Paragraph one</p></section></body></FictionBook>',
    );
    expect(parseFb2Bytes(fb2).title).toBe('Space');

    const xps = zipSync({
      'Documents/1/Pages/1.fpage': enc('<FixedPage><Glyphs UnicodeString="XPS Text"/></FixedPage>'),
    });
    expect(parseXpsBytes(xps).plainText).toContain('XPS Text');

    const email = parseEmlText('Subject: Invoice\nFrom: a@b.com\n\nAttached.');
    expect(email.subject).toBe('Invoice');

    const contacts = parseVcfText('BEGIN:VCARD\nFN:Ada Lovelace\nTEL:123\nEND:VCARD');
    expect(contacts[0].fullName).toBe('Ada Lovelace');

    const events = parseIcsText('BEGIN:VEVENT\nSUMMARY:Launch\nDTSTART:20261226T090000Z\nEND:VEVENT');
    expect(events[0].summary).toBe('Launch');

    const createdZip = createZipArchiveBuffer([{name: 'hello.txt', bytes: enc('hi')}]);
    const arch = inspectArchiveBytes(createdZip, 'zip', 'bundle.zip');
    expect(arch.entries[0].name).toBe('hello.txt');

    const gz = gzipSync(enc('compressed text'));
    const gzRes = inspectArchiveBytes(gz, 'gz', 'note.txt.gz');
    expect(gzRes.entries[0].name).toBe('note.txt');
  });
});
