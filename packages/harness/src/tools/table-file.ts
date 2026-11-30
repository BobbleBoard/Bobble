/**
 * A table from a file, for the chart tool's `--file`: CSV, TSV, XLSX or JSON.
 *
 * The user, 2026-11-29, watching a model reach for a CSV in a chart task: "the chart
 * tooling should allow for inputs of csv/xlsx etc. in some capacity". A table the user
 * already has is charted from the file, never retyped into --labels/--values.
 *
 * XLSX is read here with no library: an .xlsx is a zip of XML parts, so the central
 * directory is walked, the two parts that matter (the shared strings and one sheet) are
 * inflated with node:zlib and read with saxes, which the harness already carries.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { parseNumber } from '@bobble/charts';
import { SaxesParser } from 'saxes';

export interface Table {
  headers: string[];
  rows: string[][];
  /** What was read, said back to the model: the sheet, the row count, anything left out. */
  note: string;
}

export class TableFileError extends Error {}

/** The most rows a chart is drawn from; past that it is a table to summarise first. */
export const MAX_TABLE_ROWS = 2000;

// ---------------------------------------------------------------------------------------
// Delimited text

/** One CSV/TSV record list, quotes and doubled quotes honoured (RFC 4180). Pure. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** The delimiter of a text table: the one that splits the first lines most evenly. Pure. */
export function sniffDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '').slice(0, 10);
  let best = ',';
  let bestScore = 0;
  for (const d of [',', '\t', ';', '|']) {
    const counts = lines.map((l) => l.split(d).length - 1);
    const first = counts[0] ?? 0;
    if (first === 0) continue;
    const even = counts.filter((c) => c === first).length / counts.length;
    const score = even * first;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------
// XLSX

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
}

function zipEntries(buf: Buffer): ZipEntry[] {
  // The end of central directory record: signature 0x06054b50, within the last 64 KiB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new TableFileError('it is not a zip, so not an .xlsx');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: ZipEntry[] = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    out.push({ name, method, compressedSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function zipRead(buf: Buffer, e: ZipEntry): string {
  const nameLen = buf.readUInt16LE(e.localOffset + 26);
  const extraLen = buf.readUInt16LE(e.localOffset + 28);
  const start = e.localOffset + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + e.compressedSize);
  if (e.method === 0) return raw.toString('utf8');
  if (e.method === 8) return inflateRawSync(raw).toString('utf8');
  throw new TableFileError(`its part ${e.name} uses a zip method this reader does not know`);
}

/** Walk an XML string: open(name, attrs), text(t), close(name). */
function walkXml(
  xml: string,
  on: {
    open?: (name: string, attrs: Record<string, string>) => void;
    text?: (t: string) => void;
    close?: (name: string) => void;
  },
): void {
  const parser = new SaxesParser();
  parser.on('opentag', (tag) => {
    const attrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(tag.attributes)) attrs[k] = String(v);
    on.open?.(tag.name.replace(/^.*:/, ''), attrs);
  });
  parser.on('text', (t) => on.text?.(t));
  parser.on('closetag', (tag) => on.close?.(tag.name.replace(/^.*:/, '')));
  parser.write(xml).close();
}

/** "BC" → 54 (1-based column number of a cell reference's letters). */
function columnNumber(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? '';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** The rows of one sheet of an .xlsx (values as text; numbers as written). */
export function readXlsx(buf: Buffer, sheet?: string): { rows: string[][]; sheetName: string; sheets: string[] } {
  const entries = zipEntries(buf);
  const byName = new Map(entries.map((e) => [e.name.replace(/^\//, ''), e]));
  const part = (n: string): string | undefined => {
    const e = byName.get(n);
    return e === undefined ? undefined : zipRead(buf, e);
  };
  const workbook = part('xl/workbook.xml');
  if (workbook === undefined) throw new TableFileError('it has no workbook part, so it is not an .xlsx');
  const sheets: { name: string; rid: string }[] = [];
  walkXml(workbook, {
    open: (n, a) => {
      if (n === 'sheet') sheets.push({ name: a.name ?? '', rid: a['r:id'] ?? a.id ?? '' });
    },
  });
  const rels = new Map<string, string>();
  walkXml(part('xl/_rels/workbook.xml.rels') ?? '<r/>', {
    open: (n, a) => {
      if (n === 'Relationship' && a.Id !== undefined && a.Target !== undefined) rels.set(a.Id, a.Target);
    },
  });
  const pick =
    sheet === undefined || sheet.trim() === ''
      ? sheets[0]
      : sheets.find((s) => s.name.toLowerCase() === sheet.trim().toLowerCase());
  if (pick === undefined) {
    throw new TableFileError(
      `it has no sheet called "${sheet}"; its sheets: ${sheets.map((s) => s.name).join(', ')}`,
    );
  }
  const target = rels.get(pick.rid) ?? 'worksheets/sheet1.xml';
  const sheetPath = target.startsWith('/') ? target.slice(1) : path.posix.join('xl', target);
  const sheetXml = part(sheetPath);
  if (sheetXml === undefined) throw new TableFileError(`its sheet part ${sheetPath} is missing`);

  const shared: string[] = [];
  const sst = part('xl/sharedStrings.xml');
  if (sst !== undefined) {
    let cur: string | null = null;
    let inT = false;
    walkXml(sst, {
      open: (n) => {
        if (n === 'si') cur = '';
        if (n === 't') inT = true;
      },
      text: (t) => {
        if (inT && cur !== null) cur += t;
      },
      close: (n) => {
        if (n === 't') inT = false;
        if (n === 'si') {
          shared.push(cur ?? '');
          cur = null;
        }
      },
    });
  }

  const rows: string[][] = [];
  let row: string[] | null = null;
  let col = 0;
  let type = '';
  let value = '';
  let inValue = false;
  walkXml(sheetXml, {
    open: (n, a) => {
      if (n === 'row') {
        row = [];
        col = 0;
      } else if (n === 'c') {
        col = a.r !== undefined ? columnNumber(a.r) : col + 1;
        type = a.t ?? '';
        value = '';
      } else if (n === 'v' || n === 't') inValue = true;
    },
    text: (t) => {
      if (inValue) value += t;
    },
    close: (n) => {
      if (n === 'v' || n === 't') inValue = false;
      else if (n === 'c' && row !== null) {
        let text = value;
        if (type === 's') text = shared[Number(value)] ?? '';
        else if (type === 'b') text = value === '1' ? 'TRUE' : 'FALSE';
        while (row.length < col - 1) row.push('');
        row[col - 1] = text;
      } else if (n === 'row' && row !== null) {
        rows.push(row);
        row = null;
      }
    },
  });
  return {
    rows: rows.filter((r) => r.some((c) => c.trim() !== '')),
    sheetName: pick.name,
    sheets: sheets.map((s) => s.name),
  };
}

// ---------------------------------------------------------------------------------------
// Any of them

function jsonTable(text: string): string[][] {
  const data = JSON.parse(text) as unknown;
  const list = Array.isArray(data)
    ? data
    : data !== null && typeof data === 'object'
      ? (Object.values(data as Record<string, unknown>).find(Array.isArray) as unknown[] | undefined)
      : undefined;
  if (list === undefined || list.length === 0) throw new TableFileError('it holds no list of rows');
  if (Array.isArray(list[0])) return (list as unknown[][]).map((r) => r.map((c) => String(c ?? '')));
  const headers = [...new Set(list.flatMap((r) => (r !== null && typeof r === 'object' ? Object.keys(r) : [])))];
  if (headers.length === 0) throw new TableFileError('its rows are not objects or lists');
  return [
    headers,
    ...list.map((r) => headers.map((h) => String((r as Record<string, unknown>)?.[h] ?? ''))),
  ];
}

/** Read a table file; the first row is the header. */
export async function readTableFile(file: string, sheet?: string): Promise<Table> {
  const ext = path.extname(file).toLowerCase();
  let buf: Buffer;
  try {
    buf = await readFile(file);
  } catch {
    throw new TableFileError(`there is no file at ${file}`);
  }
  let rows: string[][];
  let where = path.basename(file);
  if (ext === '.xlsx' || ext === '.xlsm') {
    const x = readXlsx(buf, sheet);
    rows = x.rows;
    where += x.sheets.length > 1 ? `, sheet "${x.sheetName}" (of ${x.sheets.join(', ')})` : '';
  } else if (ext === '.xls' || ext === '.numbers' || ext === '.ods') {
    throw new TableFileError(
      `a ${ext} file is not read here; save it as .xlsx or .csv (office can convert it) and chart that`,
    );
  } else if (ext === '.json') {
    rows = jsonTable(buf.toString('utf8'));
  } else {
    const text = buf.toString('utf8');
    rows = parseDelimited(text, ext === '.tsv' ? '\t' : sniffDelimiter(text));
  }
  if (rows.length < 2) throw new TableFileError('it has no rows under its header');
  const width = Math.max(...rows.map((r) => r.length));
  const headers = (rows[0] ?? []).map((h, i) => h.trim() || `Column ${i + 1}`);
  while (headers.length < width) headers.push(`Column ${headers.length + 1}`);
  let body = rows.slice(1).map((r) => headers.map((_, i) => (r[i] ?? '').trim()));
  let note = `Read ${where}: ${body.length} rows, columns ${headers.join(', ')}.`;
  if (body.length > MAX_TABLE_ROWS) {
    note += ` Only the first ${MAX_TABLE_ROWS} rows are charted; sum or average the rest into fewer rows first for a readable chart.`;
    body = body.slice(0, MAX_TABLE_ROWS);
  }
  return { headers, rows: body, note };
}

// ---------------------------------------------------------------------------------------
// Table → the chart tool's data

function isNumeric(cell: string): boolean {
  return cell !== '' && parseNumber(cell) !== null;
}

type Agg = 'sum' | 'mean' | 'count';

/** "units" → sum of units; "mean(unit_price)", "avg(x)", "count" → that. */
function valueSpec(headers: string[], want: string): { col: number; agg: Agg; name: string } {
  const w = want.trim();
  if (/^count(?:\(\s*\*?\s*\))?$/i.test(w)) return { col: -1, agg: 'count', name: 'Count' };
  const m = /^(sum|mean|avg|average|count)\s*\(\s*(.+?)\s*\)$/i.exec(w);
  if (m === null) {
    const col = findColumn(headers, w);
    return { col, agg: 'sum', name: headers[col] ?? w };
  }
  const fn = (m[1] ?? '').toLowerCase();
  const agg: Agg = fn === 'count' ? 'count' : fn === 'sum' ? 'sum' : 'mean';
  const col = findColumn(headers, m[2] ?? '');
  const head = headers[col] ?? '';
  return { col, agg, name: agg === 'mean' ? `Mean ${head}` : agg === 'count' ? `Count of ${head}` : head };
}

/** An id column, one that only counts the rows (1, 2, 3, …), or a year or date: never a series. */
function isRowNumber(headers: string[], rows: string[][], i: number): boolean {
  const head = (headers[i] ?? '').trim();
  if (/^(?:id|#|no\.?|num|index|row|row ?id|key)$/i.test(head)) return true;
  if (/^(?:year|yr|fy|date|month|quarter|qtr|week|day|period|time)$/i.test(head)) return true;
  const nums = rows.map((r) => parseNumber(r[i] ?? '')?.value);
  if (nums.length > 2 && nums.every((n, k) => n === k + 1 || n === k)) return true;
  return nums.length > 0 && nums.every((n) => n !== undefined && Number.isInteger(n) && n >= 1900 && n <= 2100);
}

function findColumn(headers: string[], want: string): number {
  const w = want.trim();
  const n = Number(w);
  if (Number.isInteger(n) && n >= 1 && n <= headers.length) return n - 1;
  const i = headers.findIndex((h) => h.toLowerCase() === w.toLowerCase());
  if (i < 0)
    throw new TableFileError(`it has no column "${w}"; its columns: ${headers.join(', ')}`);
  return i;
}

/**
 * The chart tool's `data` from a table. `columns` picks them: "Year: Revenue, Cost" (the
 * labels' column, then the values'), or "Revenue, Cost" (labels from the first text
 * column). Left out: the first mostly-text column gives the labels and every mostly-number
 * column is a series, named by its header. Pure.
 */
export function tableToChartData(
  table: Table,
  columns?: string,
): { data: { series: { name: string; points: { label: string; value: number }[] }[] }; note: string } {
  const { headers, rows } = table;
  const cell = (r: string[], i: number): string => r[i] ?? '';
  const share = (i: number): number =>
    rows.filter((r) => isNumeric(cell(r, i))).length /
    Math.max(1, rows.filter((r) => cell(r, i) !== '').length);
  let labelCol: number | undefined;
  let specs: { col: number; agg: Agg; name: string }[] = [];
  const c = columns?.trim() ?? '';
  if (c !== '') {
    const colon = c.indexOf(':');
    const [left, right] = colon >= 0 ? [c.slice(0, colon), c.slice(colon + 1)] : ['', c];
    if (left.trim() !== '') labelCol = findColumn(headers, left);
    specs = right
      .split(/,(?![^(]*\))/)
      .filter((x) => x.trim() !== '')
      .map((x) => valueSpec(headers, x));
  }
  const taken = specs.map((v) => v.col);
  if (labelCol === undefined) {
    const text = headers.findIndex((_, i) => !taken.includes(i) && share(i) < 0.5);
    labelCol = text >= 0 ? text : taken.includes(0) ? undefined : 0;
  }
  if (specs.length === 0) {
    specs = headers
      .map((_, i) => i)
      .filter((i) => i !== labelCol && share(i) >= 0.8 && !isRowNumber(headers, rows, i))
      .map((i) => ({ col: i, agg: 'sum' as Agg, name: headers[i] ?? '' }));
  }
  if (specs.length === 0) {
    throw new TableFileError(
      `it has no column of numbers to chart (columns: ${headers.join(', ')}); name them with --columns "Label: Value"`,
    );
  }
  // One set of rows for every series, so they line up: a row missing a number is left out.
  const valueCols = specs.filter((v) => v.col >= 0).map((v) => v.col);
  const kept = rows.filter((r) => valueCols.every((i) => isNumeric(cell(r, i))));
  const dropped = rows.length - kept.length;
  const label = (r: string[], k: number): string =>
    labelCol !== undefined && cell(r, labelCol) !== '' ? cell(r, labelCol) : String(k + 1);
  // Rows that share a label are one point: summed (or averaged, or counted), in the order
  // the labels first appear. A sales log by region is four bars, not one bar per sale.
  const order: string[] = [];
  const groups = new Map<string, string[][]>();
  kept.forEach((r, k) => {
    const l = label(r, k);
    if (!groups.has(l)) {
      groups.set(l, []);
      order.push(l);
    }
    groups.get(l)?.push(r);
  });
  const merged = order.length < kept.length;
  const value = (rs: string[][], v: { col: number; agg: Agg }): number => {
    if (v.agg === 'count') return rs.length;
    const sum = rs.reduce((t, r) => t + (parseNumber(cell(r, v.col))?.value ?? 0), 0);
    return v.agg === 'mean' ? sum / rs.length : sum;
  };
  const how = specs.some((v) => v.agg !== 'sum') ? 'combined' : 'summed';
  const note =
    `Charted ${specs.map((v) => v.name).join(', ')} by ${labelCol !== undefined ? headers[labelCol] : 'row'}` +
    (merged ? `, ${kept.length} rows ${how} into ${order.length} (mean(x) or count in --columns for another way)` : '') +
    (dropped > 0 ? `; ${dropped} row(s) without a number there were left out.` : '.');
  return {
    data: {
      series: specs.map((v) => ({
        name: v.name,
        points: order.map((l) => ({ label: l, value: value(groups.get(l) ?? [], v) })),
      })),
    },
    note,
  };
}
