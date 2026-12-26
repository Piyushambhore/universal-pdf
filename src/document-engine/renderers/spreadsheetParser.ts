import {XMLParser} from 'fast-xml-parser';
import {
  checkXmlForXxe,
  safeUnzipBuffer,
} from '../security/fileSecurity';

export interface SheetCell {
  value: string;
  formula?: string;
  colIndex: number;
  rowIndex: number;
}

export interface ParsedSheet {
  name: string;
  rows: SheetCell[][];
  colCount: number;
  frozenRows: number;
  frozenCols: number;
  chartTitles?: string[];
}

export interface ParsedWorkbook {
  sheets: ParsedSheet[];
  warnings: string[];
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
});

function colLettersToIndex(letters: string): number {
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseCellRef(ref: string): {row: number; col: number} {
  const m = ref.match(/^([A-Z]+)(\d+)$/i);
  if (!m) {
    return {row: 0, col: 0};
  }
  return {
    col: colLettersToIndex(m[1].toUpperCase()),
    row: Math.max(0, Number(m[2]) - 1),
  };
}

function extractTextValue(node: unknown): string {
  if (node == null) {
    return '';
  }
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextValue).join('');
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if ('#text' in obj) {
      return String(obj['#text'] ?? '');
    }
    if ('t' in obj) {
      return extractTextValue(obj.t);
    }
    if ('r' in obj) {
      return extractTextValue(obj.r);
    }
  }
  return '';
}

export function parseXlsxBytes(bytes: Uint8Array): ParsedWorkbook {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open spreadsheet.');
  }
  const {entries, warnings} = unzip;

  const wbEntry = entries['xl/workbook.xml'];
  if (!wbEntry) {
    throw new Error('Missing xl/workbook.xml in spreadsheet.');
  }
  const wbXml = new TextDecoder('utf-8', {fatal: false}).decode(wbEntry);
  const xxeWb = checkXmlForXxe(wbXml);
  if (!xxeWb.safe) {
    throw new Error(xxeWb.reason);
  }

  // Warn and block external data connections if present
  if (entries['xl/connections.xml']) {
    warnings.push(
      'External data connections detected in workbook and blocked offline.',
    );
  }

  // Shared strings
  const sharedStrings: string[] = [];
  const ssEntry = entries['xl/sharedStrings.xml'];
  if (ssEntry) {
    const ssXml = new TextDecoder('utf-8', {fatal: false}).decode(ssEntry);
    const ssCheck = checkXmlForXxe(ssXml);
    if (ssCheck.safe) {
      const parsedSs = xmlParser.parse(ssXml);
      const si = parsedSs?.sst?.si;
      const list = Array.isArray(si) ? si : si ? [si] : [];
      for (const item of list) {
        sharedStrings.push(extractTextValue(item));
      }
    }
  }

  // Workbook relationships to map rId -> worksheet target
  const relMap: Record<string, string> = {};
  const wbRelsEntry = entries['xl/_rels/workbook.xml.rels'];
  if (wbRelsEntry) {
    const relsXml = new TextDecoder('utf-8', {fatal: false}).decode(wbRelsEntry);
    const parsedRels = xmlParser.parse(relsXml);
    const rels = parsedRels?.Relationships?.Relationship;
    const list = Array.isArray(rels) ? rels : rels ? [rels] : [];
    for (const r of list) {
      if (r['@_Id'] && r['@_Target']) {
        const target = String(r['@_Target']).replace(/^\/+/, '');
        relMap[String(r['@_Id'])] = target.startsWith('xl/')
          ? target
          : `xl/${target}`;
      }
    }
  }

  const parsedWb = xmlParser.parse(wbXml);
  const sheetsNode = parsedWb?.workbook?.sheets?.sheet;
  const sheetDefs = Array.isArray(sheetsNode)
    ? sheetsNode
    : sheetsNode
      ? [sheetsNode]
      : [];

  // Extract chart titles if xl/charts/*.xml exists
  const chartTitles: string[] = [];
  for (const name of Object.keys(entries)) {
    if (/^xl\/charts\/chart\d+\.xml$/i.test(name)) {
      const cXml = new TextDecoder('utf-8', {fatal: false}).decode(entries[name]);
      const titleMatch = cXml.match(/<a:t>([^<]+)<\/a:t>/);
      if (titleMatch) {
        chartTitles.push(titleMatch[1]);
      }
    }
  }

  const sheets: ParsedSheet[] = [];
  for (let i = 0; i < sheetDefs.length; i += 1) {
    const def = sheetDefs[i];
    const sheetName = String(def['@_name'] ?? `Sheet ${i + 1}`);
    const rId = String(def['@_r:id'] ?? '');
    const sheetPath = relMap[rId] ?? `xl/worksheets/sheet${i + 1}.xml`;
    const sheetEntry = entries[sheetPath];
    if (!sheetEntry) {
      continue;
    }

    const sXml = new TextDecoder('utf-8', {fatal: false}).decode(sheetEntry);
    const sCheck = checkXmlForXxe(sXml);
    if (!sCheck.safe) {
      warnings.push(`Blocked unsafe XML in sheet "${sheetName}".`);
      continue;
    }

    const parsedSheet = xmlParser.parse(sXml);
    const ws = parsedSheet?.worksheet;

    // Detect frozen panes
    let frozenRows = 0;
    let frozenCols = 0;
    const sheetView = ws?.sheetViews?.sheetView;
    const viewObj = Array.isArray(sheetView) ? sheetView[0] : sheetView;
    const pane = viewObj?.pane;
    if (pane && (pane['@_state'] === 'frozen' || pane['@_state'] === 'frozenSplit')) {
      frozenRows = Number(pane['@_ySplit'] ?? 0) || 0;
      frozenCols = Number(pane['@_xSplit'] ?? 0) || 0;
    }

    const rowNodes = ws?.sheetData?.row;
    const rowList = Array.isArray(rowNodes)
      ? rowNodes
      : rowNodes
        ? [rowNodes]
        : [];

    // Cap rows/cols reasonably if extreme sparse sheet while preserving virtualization
    const MAX_ROWS = 5000;
    const MAX_COLS = 100;
    const rows: SheetCell[][] = [];
    let maxColFound = 0;

    for (let rIdx = 0; rIdx < Math.min(rowList.length, MAX_ROWS); rIdx += 1) {
      const rNode = rowList[rIdx];
      const cellNodes = rNode?.c;
      const cellList = Array.isArray(cellNodes)
        ? cellNodes
        : cellNodes
          ? [cellNodes]
          : [];

      const rowMap = new Map<number, SheetCell>();
      for (const cNode of cellList) {
        const ref = String(cNode['@_r'] ?? '');
        const pos = ref ? parseCellRef(ref) : {row: rIdx, col: rowMap.size};
        if (pos.col >= MAX_COLS) {
          continue;
        }
        maxColFound = Math.max(maxColFound, pos.col + 1);

        const type = String(cNode['@_t'] ?? '');
        const formula =
          cNode.f != null
            ? typeof cNode.f === 'object'
              ? String((cNode.f as Record<string, unknown>)['#text'] ?? '')
              : String(cNode.f)
            : undefined;

        let val = '';
        if (type === 's') {
          const idx = Number(cNode.v ?? -1);
          val = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
        } else if (type === 'inlineStr') {
          val = extractTextValue(cNode.is);
        } else if (type === 'b') {
          val = String(cNode.v) === '1' ? 'TRUE' : 'FALSE';
        } else if (cNode.v != null) {
          val = String(cNode.v);
        }

        rowMap.set(pos.col, {
          value: val,
          formula: formula ? `=${formula}` : undefined,
          colIndex: pos.col,
          rowIndex: rIdx,
        });
      }

      const rowArray: SheetCell[] = [];
      for (let c = 0; c < maxColFound; c += 1) {
        rowArray.push(
          rowMap.get(c) ?? {value: '', colIndex: c, rowIndex: rIdx},
        );
      }
      rows.push(rowArray);
    }

    if (rowList.length > MAX_ROWS) {
      warnings.push(
        `Sheet "${sheetName}" truncated to first ${MAX_ROWS} rows for mobile RAM safety.`,
      );
    }

    // Normalize all rows to equal column length
    for (const r of rows) {
      while (r.length < maxColFound) {
        r.push({value: '', colIndex: r.length, rowIndex: r[0]?.rowIndex ?? 0});
      }
    }

    sheets.push({
      name: sheetName,
      rows,
      colCount: Math.max(1, maxColFound),
      frozenRows,
      frozenCols,
      chartTitles: i === 0 && chartTitles.length > 0 ? chartTitles : undefined,
    });
  }

  return {sheets, warnings};
}

export function parseCsvOrTsvText(
  text: string,
  delimiter: ',' | '\t' = ',',
  sheetName = 'Sheet 1',
): ParsedWorkbook {
  const rows: SheetCell[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      currentRow.push(currentField);
      rows.push(
        currentRow.map((val, cIdx) => ({
          value: val,
          colIndex: cIdx,
          rowIndex: rows.length,
        })),
      );
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(
        currentRow.map((val, cIdx) => ({
          value: val,
          colIndex: cIdx,
          rowIndex: rows.length,
        })),
      );
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(
      currentRow.map((val, cIdx) => ({
        value: val,
        colIndex: cIdx,
        rowIndex: rows.length,
      })),
    );
  }

  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 1);
  for (const r of rows) {
    while (r.length < colCount) {
      r.push({value: '', colIndex: r.length, rowIndex: r[0]?.rowIndex ?? 0});
    }
  }

  return {
    sheets: [
      {
        name: sheetName,
        rows,
        colCount,
        frozenRows: rows.length > 1 ? 1 : 0,
        frozenCols: 0,
      },
    ],
    warnings: [],
  };
}

export function parseOdsBytes(bytes: Uint8Array): ParsedWorkbook {
  const unzip = safeUnzipBuffer(bytes);
  if (!unzip.ok) {
    throw new Error(unzip.check.reason ?? 'Unable to open ODS file.');
  }
  const contentEntry = unzip.entries['content.xml'];
  if (!contentEntry) {
    throw new Error('Missing content.xml in ODS spreadsheet.');
  }
  const xml = new TextDecoder('utf-8', {fatal: false}).decode(contentEntry);
  const check = checkXmlForXxe(xml);
  if (!check.safe) {
    throw new Error(check.reason);
  }

  const parsed = xmlParser.parse(xml);
  const spreadsheet =
    parsed?.['office:document-content']?.['office:body']?.['office:spreadsheet'];
  const tables = spreadsheet?.['table:table'];
  const tableList = Array.isArray(tables) ? tables : tables ? [tables] : [];

  const sheets: ParsedSheet[] = [];
  for (let i = 0; i < tableList.length; i += 1) {
    const t = tableList[i];
    const name = String(t['@_table:name'] ?? `Sheet ${i + 1}`);
    const rowNodes = t['table:table-row'];
    const rowList = Array.isArray(rowNodes)
      ? rowNodes
      : rowNodes
        ? [rowNodes]
        : [];

    const rows: SheetCell[][] = [];
    let colCount = 1;

    for (let rIdx = 0; rIdx < Math.min(rowList.length, 3000); rIdx += 1) {
      const rNode = rowList[rIdx];
      const cellNodes = rNode['table:table-cell'];
      const cellList = Array.isArray(cellNodes)
        ? cellNodes
        : cellNodes
          ? [cellNodes]
          : [];
      const rowCells: SheetCell[] = [];
      for (const c of cellList) {
        const repeat = Math.min(
          50,
          Math.max(1, Number(c['@_table:number-columns-repeated'] ?? 1)),
        );
        const textVal = extractTextValue(c['text:p']);
        const formula = c['@_table:formula']
          ? String(c['@_table:formula'])
          : undefined;
        // Skip trailing repeated empty cells
        if (!textVal && !formula && repeat > 20) {
          continue;
        }
        for (let k = 0; k < repeat; k += 1) {
          rowCells.push({
            value: textVal,
            formula,
            colIndex: rowCells.length,
            rowIndex: rIdx,
          });
        }
      }
      if (rowCells.length > 0) {
        colCount = Math.max(colCount, rowCells.length);
        rows.push(rowCells);
      }
    }

    for (const r of rows) {
      while (r.length < colCount) {
        r.push({value: '', colIndex: r.length, rowIndex: r[0]?.rowIndex ?? 0});
      }
    }

    sheets.push({
      name,
      rows,
      colCount,
      frozenRows: 0,
      frozenCols: 0,
    });
  }

  return {sheets, warnings: unzip.warnings};
}
