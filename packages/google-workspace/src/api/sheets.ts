/** Google Sheets — read a range as CSV, write or append rows. */
import { type GoogleClient, GoogleRequestError } from '../http.js';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

/** One CSV field, quoted when it has to be. */
function csvField(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: readonly (readonly unknown[])[]): string {
  return rows.map((r) => r.map(csvField).join(',')).join('\n');
}

/** CSV text or JSON rows → rows of cells. Pure. */
export function parseRows(values: string): string[][] {
  const t = values.trim();
  if (t.startsWith('[')) {
    try {
      const parsed = JSON.parse(t) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map((row) =>
          Array.isArray(row) ? row.map((c) => String(c ?? '')) : [String(row ?? '')],
        );
      }
    } catch {
      // fall through to CSV
    }
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i] as string;
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  rows.push(row);
  return rows.filter((r) => r.some((c) => c !== ''));
}

async function firstSheetTitle(g: GoogleClient, id: string, signal?: AbortSignal): Promise<string> {
  const meta = await g.json<{ sheets?: { properties?: { title?: string } }[] }>(
    'sheets',
    'GET',
    `${API}/${encodeURIComponent(id)}`,
    { query: { fields: 'sheets.properties.title' }, ...(signal !== undefined ? { signal } : {}) },
  );
  return meta.sheets?.[0]?.properties?.title ?? 'Sheet1';
}

const quoteSheet = (title: string) => `'${title.replace(/'/g, "''")}'`;

export async function readRange(
  g: GoogleClient,
  id: string,
  range: string | undefined,
  signal?: AbortSignal,
): Promise<{ range: string; csv: string; rows: number }> {
  const r = range?.trim() || quoteSheet(await firstSheetTitle(g, id, signal));
  const v = await g.json<{ range?: string; values?: unknown[][] }>(
    'sheets',
    'GET',
    `${API}/${encodeURIComponent(id)}/values/${encodeURIComponent(r)}`,
    { ...(signal !== undefined ? { signal } : {}) },
  );
  const values = v.values ?? [];
  return { range: v.range ?? r, csv: toCsv(values), rows: values.length };
}

export async function writeRange(
  g: GoogleClient,
  id: string,
  range: string,
  values: string,
  append: boolean,
  signal?: AbortSignal,
): Promise<{ range: string; cells: number }> {
  const rows = parseRows(values);
  if (rows.length === 0)
    throw new GoogleRequestError('--values has no rows (CSV lines, or JSON [[…],[…]]).');
  const url = `${API}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}${append ? ':append' : ''}`;
  const r = await g.json<{
    updatedRange?: string;
    updatedCells?: number;
    updates?: { updatedRange?: string; updatedCells?: number };
  }>('sheets', append ? 'POST' : 'PUT', url, {
    query: {
      valueInputOption: 'USER_ENTERED',
      ...(append ? { insertDataOption: 'INSERT_ROWS' } : {}),
    },
    json: { range, majorDimension: 'ROWS', values: rows },
    ...(signal !== undefined ? { signal } : {}),
  });
  const u = r.updates ?? r;
  return { range: u.updatedRange ?? range, cells: u.updatedCells ?? rows.flat().length };
}
