import {XMLParser} from 'fast-xml-parser';
import {
  checkXmlForXxe,
  safeUnzipBuffer,
} from '../security/fileSecurity';

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
  backgroundColor?: string;
  align?: 'left' | 'center' | 'right';
}

export interface SheetCell {
  value: string;
  formula?: string;
  colIndex: number;
  rowIndex: number;
  style?: CellStyle;
  colSpan?: number;
  rowSpan?: number;
  hiddenByMerge?: boolean;
}

export interface ParsedChart {
  title: string;
  seriesName: string;
  categories: string[];
  values: number[];
}

export interface ParsedSheet {
  name: string;
  rows: SheetCell[][];
  colCount: number;
  frozenRows: number;
  frozenCols: number;
  chartTitles?: string[];
  charts?: ParsedChart[];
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

export function parseCellRef(ref: string): {row: number; col: number} {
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
  if (
    typeof node === 'string' ||
    typeof node === 'number' ||
    typeof node === 'boolean'
  ) {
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

function normalizeArgb(rgb: unknown): string | undefined {
  if (typeof rgb !== 'string') return undefined;
  const clean = rgb.replace(/^#/, '').trim();
  if (/^[0-9a-fA-F]{8}$/.test(clean)) {
    // Strip alpha channel AARRGGBB -> #RRGGBB
    return `#${clean.slice(2)}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean}`;
  }
  return undefined;
}

function toArray<T>(val: T | T[] | undefined): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? val : [val];
}

function parseStylesMap(stylesXml: string): CellStyle[] {
  const check = checkXmlForXxe(stylesXml);
  if (!check.safe) return [];

  const parsed = xmlParser.parse(stylesXml);
  const ss = parsed?.styleSheet;
  if (!ss) return [];

  const fonts = toArray(ss.fonts?.font).map((f: Record<string, unknown>) => ({
    bold: 'b' in f,
    italic: 'i' in f,
    textColor: normalizeArgb((f.color as Record<string, unknown>)?.['@_rgb']),
  }));

  const fills = toArray(ss.fills?.fill).map((fl: Record<string, unknown>) => {
    const pat = fl.patternFill as Record<string, unknown> | undefined;
    const patType = String(pat?.['@_patternType'] ?? '');
    if (patType === 'none' || patType === 'gray125') return undefined;
    return normalizeArgb((pat?.fgColor as Record<string, unknown>)?.['@_rgb']);
  });

  const xfs = toArray(ss.cellXfs?.xf) as Array<Record<string, unknown>>;
  return xfs.map(xf => {
    const fontId = Number(xf['@_fontId'] ?? -1);
    const fillId = Number(xf['@_fillId'] ?? -1);
    const font = fonts[fontId];
    const fill = fills[fillId];
    const rawAlign = String(
      (xf.alignment as Record<string, unknown>)?.['@_horizontal'] ?? '',
    ).toLowerCase();
    const align: CellStyle['align'] =
      rawAlign === 'center'
        ? 'center'
        : rawAlign === 'right'
          ? 'right'
          : rawAlign === 'left'
            ? 'left'
            : undefined;

    return {
      bold: font?.bold,
      italic: font?.italic,
      textColor: font?.textColor,
      backgroundColor: fill,
      align,
    };
  });
}

function parseCharts(entries: Record<string, Uint8Array>): ParsedChart[] {
  const charts: ParsedChart[] = [];
  for (const name of Object.keys(entries).sort()) {
    if (!/^xl\/charts\/chart\d+\.xml$/i.test(name)) continue;
    const cXml = new TextDecoder('utf-8', {fatal: false}).decode(entries[name]);
    if (!checkXmlForXxe(cXml).safe) continue;

    const titleMatches = cXml.match(/<a:t>([^<]+)<\/a:t>/g) ?? [];
    const title =
      titleMatches.length > 0
        ? titleMatches.map(m => m.replace(/<[^>]+>/g, '')).join(' ')
        : 'Embedded Chart';

    const catMatches =
      cXml.match(/<c:cat>[\s\S]*?<\/c:cat>/)?.[0]?.match(/<c:v>([^<]+)<\/c:v>/g) ??
      [];
    const categories = catMatches.map(m => m.replace(/<[^>]+>/g, '')).slice(0, 12);

    const valBlock = cXml.match(/<c:val>[\s\S]*?<\/c:val>/)?.[0] ?? '';
    const valMatches = valBlock.match(/<c:v>([^<]+)<\/c:v>/g) ?? [];
    const values = valMatches
      .map(m => Number(m.replace(/<[^>]+>/g, '')))
      .filter(n => Number.isFinite(n))
      .slice(0, 12);

    const serNameMatch = cXml.match(/<c:tx>[\s\S]*?<c:v>([^<]+)<\/c:v>/);
    const seriesName = serNameMatch ? serNameMatch[1] : 'Series 1';

    if (values.length > 0) {
      charts.push({
        title,
        seriesName,
        categories:
          categories.length >= values.length
            ? categories
            : values.map((_, idx) => categories[idx] ?? `#${idx + 1}`),
        values,
      });
    }
  }
  return charts;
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

  if (entries['xl/connections.xml']) {
    warnings.push(
      'External data connections detected in workbook and blocked offline.',
    );
  }

  const cellStyles = entries['xl/styles.xml']
    ? parseStylesMap(
        new TextDecoder('utf-8', {fatal: false}).decode(entries['xl/styles.xml']),
      )
    : [];

  const sharedStrings: string[] = [];
  const ssEntry = entries['xl/sharedStrings.xml'];
  if (ssEntry) {
    const ssXml = new TextDecoder('utf-8', {fatal: false}).decode(ssEntry);
    if (checkXmlForXxe(ssXml).safe) {
      const parsedSs = xmlParser.parse(ssXml);
      for (const item of toArray(parsedSs?.sst?.si)) {
        sharedStrings.push(extractTextValue(item));
      }
    }
  }

  const relMap: Record<string, string> = {};
  const wbRelsEntry = entries['xl/_rels/workbook.xml.rels'];
  if (wbRelsEntry) {
    const relsXml = new TextDecoder('utf-8', {fatal: false}).decode(wbRelsEntry);
    const parsedRels = xmlParser.parse(relsXml);
    for (const r of toArray(parsedRels?.Relationships?.Relationship)) {
      if (r['@_Id'] && r['@_Target']) {
        const target = String(r['@_Target']).replace(/^\/+/, '');
        relMap[String(r['@_Id'])] = target.startsWith('xl/')
          ? target
          : `xl/${target}`;
      }
    }
  }

  const parsedWb = xmlParser.parse(wbXml);
  const sheetDefs = toArray(parsedWb?.workbook?.sheets?.sheet);
  const charts = parseCharts(entries);
  const chartTitles = charts.map(c => c.title);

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

    let frozenRows = 0;
    let frozenCols = 0;
    const viewObj = toArray(ws?.sheetViews?.sheetView)[0];
    const pane = viewObj?.pane;
    if (
      pane &&
      (pane['@_state'] === 'frozen' || pane['@_state'] === 'frozenSplit')
    ) {
      frozenRows = Number(pane['@_ySplit'] ?? 0) || 0;
      frozenCols = Number(pane['@_xSplit'] ?? 0) || 0;
    }

    const rowList = toArray(ws?.sheetData?.row);
    const MAX_ROWS = 5000;
    const MAX_COLS = 100;
    const rows: SheetCell[][] = [];
    let maxColFound = 0;

    for (let rIdx = 0; rIdx < Math.min(rowList.length, MAX_ROWS); rIdx += 1) {
      const rNode = rowList[rIdx];
      const cellList = toArray(rNode?.c);
      const rowMap = new Map<number, SheetCell>();

      for (const cNode of cellList) {
        const ref = String(cNode['@_r'] ?? '');
        const pos = ref ? parseCellRef(ref) : {row: rIdx, col: rowMap.size};
        if (pos.col >= MAX_COLS) continue;
        maxColFound = Math.max(maxColFound, pos.col + 1);

        const type = String(cNode['@_t'] ?? '');
        const styleIdx = Number(cNode['@_s'] ?? -1);
        const style =
          styleIdx >= 0 && styleIdx < cellStyles.length
            ? cellStyles[styleIdx]
            : undefined;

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
          style,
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

    for (const r of rows) {
      while (r.length < maxColFound) {
        r.push({value: '', colIndex: r.length, rowIndex: r[0]?.rowIndex ?? 0});
      }
    }

    // Apply merged cells metadata
    for (const mc of toArray(ws?.mergeCells?.mergeCell)) {
      const refStr = String(mc['@_ref'] ?? '');
      const parts = refStr.split(':');
      if (parts.length !== 2) continue;
      const start = parseCellRef(parts[0]);
      const end = parseCellRef(parts[1]);
      if (start.row >= rows.length) continue;
      const topCell = rows[start.row]?.[start.col];
      if (!topCell) continue;
      topCell.colSpan = Math.max(1, end.col - start.col + 1);
      topCell.rowSpan = Math.max(1, end.row - start.row + 1);
      for (let mr = start.row; mr <= Math.min(end.row, rows.length - 1); mr += 1) {
        for (let mcIdx = start.col; mcIdx <= Math.min(end.col, maxColFound - 1); mcIdx += 1) {
          if (mr === start.row && mcIdx === start.col) continue;
          if (rows[mr]?.[mcIdx]) {
            rows[mr][mcIdx].hiddenByMerge = true;
          }
        }
      }
    }

    sheets.push({
      name: sheetName,
      rows,
      colCount: Math.max(1, maxColFound),
      frozenRows,
      frozenCols,
      chartTitles: i === 0 && chartTitles.length > 0 ? chartTitles : undefined,
      charts: i === 0 && charts.length > 0 ? charts : undefined,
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

export function serializeSheetToCsv(sheet: ParsedSheet): string {
  return sheet.rows
    .map(row =>
      row
        .map(cell => {
          const v = cell.value ?? '';
          return v.includes(',') || v.includes('"') || v.includes('\n')
            ? `"${v.replace(/"/g, '""')}"`
            : v;
        })
        .join(','),
    )
    .join('\n');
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
  const tableList = toArray(spreadsheet?.['table:table']);

  const sheets: ParsedSheet[] = [];
  for (let i = 0; i < tableList.length; i += 1) {
    const t = tableList[i];
    const name = String(t['@_table:name'] ?? `Sheet ${i + 1}`);
    const rowList = toArray(t['table:table-row']);

    const rows: SheetCell[][] = [];
    let colCount = 1;

    for (let rIdx = 0; rIdx < Math.min(rowList.length, 3000); rIdx += 1) {
      const rNode = rowList[rIdx];
      const cellList = toArray(rNode['table:table-cell']);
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
