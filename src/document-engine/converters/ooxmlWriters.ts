import {zipSync} from 'fflate';
import type {WordBlock} from '../renderers/wordParser';
import type {ParsedSheet} from '../renderers/spreadsheetParser';
import type {ParsedSlide} from '../renderers/presentationParser';

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function enc(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/**
 * Generates a valid, standards-compliant DOCX OOXML container from structured WordBlocks.
 */
export function buildDocxBytes(options: {
  blocks: WordBlock[];
  headerText?: string;
  footerText?: string;
}): Uint8Array {
  const {blocks, headerText, footerText} = options;
  const externalLinks: Array<{rId: string; url: string}> = [];

  const bodyXmlParts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'page_break') {
      bodyXmlParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      continue;
    }

    if (block.type === 'table' && block.rows && block.rows.length > 0) {
      const trXml = block.rows
        .map(
          row =>
            `<w:tr>${row
              .map(
                cell =>
                  `<w:tc><w:tcPr><w:tcBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/></w:tcBorders></w:tcPr><w:p><w:r><w:t xml:space="preserve">${escXml(
                    cell,
                  )}</w:t></w:r></w:p></w:tc>`,
              )
              .join('')}</w:tr>`,
        )
        .join('');
      bodyXmlParts.push(`<w:tbl>${trXml}</w:tbl>`);
      continue;
    }

    const pPrParts: string[] = [];
    if (block.type === 'heading') {
      pPrParts.push(`<w:pStyle w:val="Heading${block.level ?? 1}"/>`);
    } else if (block.type === 'list_item') {
      pPrParts.push('<w:pStyle w:val="ListParagraph"/>');
    }
    if (block.alignment && block.alignment !== 'left') {
      const jcVal = block.alignment === 'justify' ? 'both' : block.alignment;
      pPrParts.push(`<w:jc w:val="${jcVal}"/>`);
    }
    const pPrXml = pPrParts.length ? `<w:pPr>${pPrParts.join('')}</w:pPr>` : '';

    const runs =
      block.runs && block.runs.length > 0
        ? block.runs
        : [{text: block.text ?? ''}];

    const runsXml = runs
      .map(run => {
        const rPr: string[] = [];
        if (run.bold) rPr.push('<w:b/>');
        if (run.italic) rPr.push('<w:i/>');
        if (run.underline) rPr.push('<w:u w:val="single"/>');
        if (run.strike) rPr.push('<w:strike/>');
        if (run.color) rPr.push(`<w:color w:val="${run.color.replace('#', '')}"/>`);
        if (run.fontSizePt) rPr.push(`<w:sz w:val="${run.fontSizePt * 2}"/>`);
        const rPrXml = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
        const rXml = `<w:r>${rPrXml}<w:t xml:space="preserve">${escXml(
          run.text,
        )}</w:t></w:r>`;

        if (run.linkUrl) {
          const rId = `rIdLink${externalLinks.length + 10}`;
          externalLinks.push({rId, url: run.linkUrl});
          return `<w:hyperlink r:id="${rId}">${rXml}</w:hyperlink>`;
        }
        return rXml;
      })
      .join('');

    bodyXmlParts.push(`<w:p>${pPrXml}${runsXml}</w:p>`);
  }

  const headerRel = headerText
    ? '<Relationship Id="rIdHeader1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>'
    : '';
  const footerRel = footerText
    ? '<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
    : '';
  const linkRels = externalLinks
    .map(
      l =>
        `<Relationship Id="${l.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escXml(
          l.url,
        )}" TargetMode="External"/>`,
    )
    .join('');

  const sectPrRefs = `${headerText ? '<w:headerReference w:type="default" r:id="rIdHeader1"/>' : ''}${footerText ? '<w:footerReference w:type="default" r:id="rIdFooter1"/>' : ''}`;

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  ${headerText ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}
  ${footerText ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}
</Types>`,
    ),
    '_rels/.rels': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    ),
    'word/_rels/document.xml.rels': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${headerRel}${footerRel}${linkRels}
</Relationships>`,
    ),
    'word/document.xml': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyXmlParts.join('\n    ')}
    <w:sectPr>${sectPrRefs}</w:sectPr>
  </w:body>
</w:document>`,
    ),
  };

  if (headerText) {
    files['word/header1.xml'] = enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>${escXml(
        headerText,
      )}</w:t></w:r></w:p></w:hdr>`,
    );
  }
  if (footerText) {
    files['word/footer1.xml'] = enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>${escXml(
        footerText,
      )}</w:t></w:r></w:p></w:ftr>`,
    );
  }

  return zipSync(files, {level: 6});
}

function colIndexToLetters(col: number): string {
  let n = col + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Generates a valid XLSX OOXML workbook preserving multiple sheets, values, and formulas.
 */
export function buildXlsxBytes(sheets: ParsedSheet[]): Uint8Array {
  const safeSheets =
    sheets.length > 0
      ? sheets
      : [{name: 'Sheet1', rows: [[{value: '', colIndex: 0, rowIndex: 0}]], colCount: 1, frozenRows: 0, frozenCols: 0}];

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('\n  ')}
</Types>`,
    ),
    '_rels/.rels': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    ),
    'xl/_rels/workbook.xml.rels': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${safeSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('\n  ')}
</Relationships>`,
    ),
    'xl/workbook.xml': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${safeSheets
      .map(
        (s, i) =>
          `<sheet name="${escXml(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
      )
      .join('\n    ')}
  </sheets>
</workbook>`,
    ),
  };

  safeSheets.forEach((sheet, idx) => {
    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const cellsXml = row
          .map((cell, cIdx) => {
            const ref = `${colIndexToLetters(cIdx)}${rIdx + 1}`;
            const fXml = cell.formula
              ? `<f>${escXml(cell.formula.replace(/^=/, ''))}</f>`
              : '';
            const num = Number(cell.value);
            if (cell.value !== '' && Number.isFinite(num) && !cell.formula) {
              return `<c r="${ref}"><v>${num}</v></c>`;
            }
            if (cell.formula) {
              const vTag = Number.isFinite(num) && cell.value !== '' ? `<v>${num}</v>` : '';
              return `<c r="${ref}">${fXml}${vTag}</c>`;
            }
            if (!cell.value) return '';
            return `<c r="${ref}" t="inlineStr"><is><t>${escXml(
              cell.value,
            )}</t></is></c>`;
          })
          .filter(Boolean)
          .join('');
        return `<row r="${rIdx + 1}">${cellsXml}</row>`;
      })
      .join('');

    files[`xl/worksheets/sheet${idx + 1}.xml`] = enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${
    sheet.frozenRows > 0
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sheet.frozenRows}" state="frozen"/></sheetView></sheetViews>`
      : ''
  }
  <sheetData>${rowsXml}</sheetData>
</worksheet>`,
    );
  });

  return zipSync(files, {level: 6});
}

/**
 * Generates a valid PPTX OOXML presentation from ParsedSlides.
 */
export function buildPptxBytes(slides: ParsedSlide[]): Uint8Array {
  const safeSlides =
    slides.length > 0
      ? slides
      : [
          {
            slideNumber: 1,
            title: 'Untitled Slide',
            textBlocks: ['Add slide content'],
            tables: [],
            imageDataUris: [],
            elements: [],
            aspectRatio: 16 / 9,
            notes: '',
          },
        ];

  const slideCx = 12192000;
  const slideCy = 6858000;

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  ${safeSlides
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join('\n  ')}
</Types>`,
    ),
    '_rels/.rels': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    ),
    'ppt/_rels/presentation.xml.rels': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${safeSlides
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`,
    )
    .join('\n  ')}
</Relationships>`,
    ),
    'ppt/presentation.xml': enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    ${safeSlides
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`)
      .join('\n    ')}
  </p:sldIdLst>
  <p:sldSz cx="${slideCx}" cy="${slideCy}"/>
</p:presentation>`,
    ),
  };

  safeSlides.forEach((slide, i) => {
    const bodyLines =
      slide.textBlocks.length > 0 ? slide.textBlocks : [''];
    const bgXml = slide.backgroundColor
      ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${slide.backgroundColor.replace('#', '')}"/></a:solidFill></p:bgPr></p:bg>`
      : '';

    files[`ppt/slides/slide${i + 1}.xml`] = enc(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    ${bgXml}
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="762000" y="571500"/><a:ext cx="10668000" cy="1143000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:p><a:r><a:rPr b="1" sz="3200"/><a:t>${escXml(
          slide.title,
        )}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="762000" y="1905000"/><a:ext cx="10668000" cy="4200000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/>${bodyLines
          .map(
            b =>
              `<a:p><a:r><a:rPr sz="2000"/><a:t>${escXml(b)}</a:t></a:r></a:p>`,
          )
          .join('')}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`,
    );
  });

  return zipSync(files, {level: 6});
}
