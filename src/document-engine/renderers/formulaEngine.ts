import {parseCellRef, type SheetCell} from '../renderers/spreadsheetParser';

/**
 * Lightweight, sandboxed offline spreadsheet formula evaluator.
 * Supports arithmetic (+, -, *, /), SUM, AVERAGE, MIN, MAX, COUNT, IF, and cell ranges (A1:B4).
 * Never uses eval() or Function().
 */
export function evaluateCellFormula(
  formula: string,
  rows: SheetCell[][],
  visited = new Set<string>(),
): string {
  const expr = formula.trim().replace(/^=/, '').trim();
  if (!expr) return '';

  const getCellNumeric = (ref: string): number => {
    const clean = ref.toUpperCase().trim();
    if (visited.has(clean)) return 0; // Guard against circular references
    const {row, col} = parseCellRef(clean);
    const cell = rows[row]?.[col];
    if (!cell) return 0;
    if (cell.formula) {
      const nextVisited = new Set(visited);
      nextVisited.add(clean);
      const evaluated = evaluateCellFormula(cell.formula, rows, nextVisited);
      const n = Number(evaluated);
      return Number.isFinite(n) ? n : 0;
    }
    const n = Number(cell.value);
    return Number.isFinite(n) ? n : 0;
  };

  const getRangeValues = (rangeStr: string): number[] => {
    const parts = rangeStr.split(':').map(s => s.trim());
    if (parts.length === 1) {
      if (/^[A-Z]+\d+$/i.test(parts[0])) {
        return [getCellNumeric(parts[0])];
      }
      const n = Number(parts[0]);
      return Number.isFinite(n) ? [n] : [];
    }
    if (parts.length === 2) {
      const start = parseCellRef(parts[0]);
      const end = parseCellRef(parts[1]);
      const nums: number[] = [];
      for (
        let r = Math.min(start.row, end.row);
        r <= Math.max(start.row, end.row);
        r += 1
      ) {
        for (
          let c = Math.min(start.col, end.col);
          c <= Math.max(start.col, end.col);
          c += 1
        ) {
          const cell = rows[r]?.[c];
          if (!cell) continue;
          const val = cell.formula
            ? Number(evaluateCellFormula(cell.formula, rows, visited))
            : Number(cell.value);
          if ((cell.value !== '' || Boolean(cell.formula)) && Number.isFinite(val)) {
            nums.push(val);
          }
        }
      }
      return nums;
    }
    return [];
  };

  const collectArgs = (argList: string): number[] => {
    const items = argList.split(',').map(s => s.trim()).filter(Boolean);
    const out: number[] = [];
    for (const item of items) {
      out.push(...getRangeValues(item));
    }
    return out;
  };

  // Handle IF(cond, trueVal, falseVal)
  const ifMatch = expr.match(/^IF\(([^,]+),([^,]+),([^)]+)\)$/i);
  if (ifMatch) {
    const condRaw = ifMatch[1].trim();
    const cmpMatch = condRaw.match(/^(.+?)(>=|<=|!=|=|>|<)(.+)$/);
    let condResult = false;
    if (cmpMatch) {
      const left = /^[A-Z]+\d+$/i.test(cmpMatch[1].trim())
        ? getCellNumeric(cmpMatch[1])
        : Number(cmpMatch[1]);
      const right = /^[A-Z]+\d+$/i.test(cmpMatch[3].trim())
        ? getCellNumeric(cmpMatch[3])
        : Number(cmpMatch[3]);
      switch (cmpMatch[2]) {
        case '>':
          condResult = left > right;
          break;
        case '<':
          condResult = left < right;
          break;
        case '>=':
          condResult = left >= right;
          break;
        case '<=':
          condResult = left <= right;
          break;
        case '=':
          condResult = left === right;
          break;
        case '!=':
          condResult = left !== right;
          break;
      }
    }
    const chosen = (condResult ? ifMatch[2] : ifMatch[3]).trim();
    if (/^".*"$/.test(chosen)) {
      return chosen.slice(1, -1);
    }
    return evaluateCellFormula(chosen, rows, visited);
  }

  // Handle aggregate functions SUM, AVERAGE, MIN, MAX, COUNT, MEDIAN
  const fnMatch = expr.match(/^(SUM|AVERAGE|AVG|MIN|MAX|COUNT)\(([^)]+)\)$/i);
  if (fnMatch) {
    const fn = fnMatch[1].toUpperCase();
    const vals = collectArgs(fnMatch[2]);
    if (fn === 'COUNT') return String(vals.length);
    if (vals.length === 0) return '0';
    if (fn === 'SUM') {
      return String(Number(vals.reduce((a, b) => a + b, 0).toFixed(4)));
    }
    if (fn === 'AVERAGE' || fn === 'AVG') {
      return String(
        Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(4)),
      );
    }
    if (fn === 'MIN') return String(Math.min(...vals));
    if (fn === 'MAX') return String(Math.max(...vals));
  }

  // Replace cell references with their numeric values and evaluate simple + - * / expressions
  const substituted = expr.replace(/\b([A-Z]{1,3}\d{1,5})\b/gi, m =>
    String(getCellNumeric(m)),
  );
  if (/^[0-9+\-*/().\s]+$/.test(substituted)) {
    const result = evaluateArithmetic(substituted);
    if (Number.isFinite(result)) {
      return String(Number(result.toFixed(4)));
    }
  }

  return '#ERR';
}

function evaluateArithmetic(input: string): number {
  const tokens = input.match(/\d+(?:\.\d+)?|[+\-*/()]/g) ?? [];
  let pos = 0;

  const parseExpr = (): number => {
    let left = parseTerm();
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      const op = tokens[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      const op = tokens[pos++];
      const right = parseFactor();
      left = op === '*' ? left * right : right === 0 ? NaN : left / right;
    }
    return left;
  };

  const parseFactor = (): number => {
    const tok = tokens[pos];
    if (tok === '(') {
      pos += 1;
      const val = parseExpr();
      if (tokens[pos] === ')') pos += 1;
      return val;
    }
    if (tok === '-') {
      pos += 1;
      return -parseFactor();
    }
    pos += 1;
    return Number(tok);
  };

  return parseExpr();
}
