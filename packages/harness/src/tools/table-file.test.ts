import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  parseDelimited,
  readTableFile,
  readXlsx,
  sniffDelimiter,
  TableFileError,
  tableToChartData,
} from './table-file.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'table-file-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const put = (name: string, text: string): string => {
  const f = path.join(dir, name);
  writeFileSync(f, text);
  return f;
};

describe('delimited text', () => {
  it('honours quotes, doubled quotes and commas inside numbers', () => {
    expect(parseDelimited('Name,Sales\n"Smith, J.","1,234"\n"Say ""hi""",5\n', ',')).toEqual([
      ['Name', 'Sales'],
      ['Smith, J.', '1,234'],
      ['Say "hi"', '5'],
    ]);
  });
  it('finds the delimiter from the first lines', () => {
    expect(sniffDelimiter('a;b;c\n1;2;3\n')).toBe(';');
    expect(sniffDelimiter('a\tb\n1\t2\n')).toBe('\t');
    expect(sniffDelimiter('a,b\n1,2\n')).toBe(',');
  });
});

describe('a table file to chart data', () => {
  it('a CSV: the text column gives the labels, every number column a series', async () => {
    const t = await readTableFile(put('sales.csv', 'Year,Revenue,Cost\n2021,"1,200",800\n2022,1500,900\n'));
    const { data, note } = tableToChartData(t);
    expect(data.series.map((s) => s.name)).toEqual(['Revenue', 'Cost']);
    expect(data.series[0]?.points).toEqual([
      { label: '2021', value: 1200 },
      { label: '2022', value: 1500 },
    ]);
    expect(note).toBe('Charted Revenue, Cost by Year.');
  });
  it('years as numbers still label the rows when they are the first column', async () => {
    // A first column of years reads as numbers; with no text column it is the labels.
    const t = await readTableFile(put('years.csv', 'Year,Units\n2021,12\n2022,19\n'));
    const { data } = tableToChartData(t);
    expect(data.series).toEqual([{ name: 'Units', points: [{ label: '2021', value: 12 }, { label: '2022', value: 19 }] }]);
  });
  it('--columns picks the labels and the values by header or number', async () => {
    const t = await readTableFile(put('pick.csv', 'Region,Q1,Q2,Q3\nNorth,1,2,3\nSouth,4,5,6\n'));
    expect(tableToChartData(t, 'Region: Q3').data.series).toEqual([
      { name: 'Q3', points: [{ label: 'North', value: 3 }, { label: 'South', value: 6 }] },
    ]);
    expect(tableToChartData(t, '1: 2, 4').data.series.map((s) => s.name)).toEqual(['Q1', 'Q3']);
    expect(() => tableToChartData(t, 'Region: Q9')).toThrow(/no column "Q9"; its columns: Region, Q1, Q2, Q3/);
  });
  it('a row missing a number is left out of every series, and said', async () => {
    const t = await readTableFile(put('gap.csv', 'City,A,B\nX,1,2\nY,,3\nZ,4,5\n'));
    const { data, note } = tableToChartData(t);
    expect(data.series.map((s) => s.points.map((p) => p.label))).toEqual([['X', 'Z'], ['X', 'Z']]);
    expect(note).toMatch(/1 row\(s\) without a number there were left out/);
  });
  it('a TSV, a semicolon file and JSON rows', async () => {
    const tsv = tableToChartData(await readTableFile(put('a.tsv', 'k\tv\na\t1\nb\t2\n')));
    expect(tsv.data.series[0]?.points.length).toBe(2);
    const semi = tableToChartData(await readTableFile(put('eu.csv', 'Land;Wert\nDE;3\nFR;4\n')));
    expect(semi.data.series[0]?.name).toBe('Wert');
    const json = tableToChartData(
      await readTableFile(put('rows.json', JSON.stringify([{ month: 'Jan', sales: 3 }, { month: 'Feb', sales: 5 }]))),
    );
    expect(json.data.series).toEqual([{ name: 'sales', points: [{ label: 'Jan', value: 3 }, { label: 'Feb', value: 5 }] }]);
  });
  it('says what it cannot read, with the way forward', async () => {
    await expect(readTableFile(path.join(dir, 'none.csv'))).rejects.toThrow(/there is no file/);
    await expect(readTableFile(put('old.xls', 'x'))).rejects.toThrow(/save it as \.xlsx or \.csv/);
    const words = await readTableFile(put('words.csv', 'a,b\nx,y\n'));
    expect(() => tableToChartData(words)).toThrow(TableFileError);
  });
});

describe('xlsx, read with no library', () => {
  it('openpyxl\'s file: inline strings, numbers, the named sheet, a sparse cell', async () => {
    const x = readXlsx(readFileSync(path.join(here, 'fixtures/sales.xlsx')), 'sales');
    expect(x.sheets).toEqual(['Summary', 'Sales']);
    expect(x.sheetName).toBe('Sales');
    expect(x.rows[0]).toEqual(['Year', 'Revenue', 'Cost', 'Region', '', 'skip']);
    expect(x.rows[1]?.slice(0, 4)).toEqual(['2021', '12.5', '8', 'North']);
    const t = await readTableFile(path.join(here, 'fixtures/sales.xlsx'), 'Sales');
    expect(t.note).toMatch(/sheet "Sales" \(of Summary, Sales\)/);
    const { data } = tableToChartData(t, 'Year: Revenue, Cost');
    expect(data.series[1]?.points[2]).toEqual({ label: '2023', value: 14.25 });
  });
  it('an Excel-style file: shared strings, rich text runs joined', () => {
    const x = readXlsx(readFileSync(path.join(here, 'fixtures/shares.xlsx')));
    expect(x.rows).toEqual([
      ['Source', 'Share (%)'],
      ['Solar', '41.5'],
      ['Wind & water', '33'],
      ['Coal', '25.5'],
    ]);
  });
  it('the first sheet by default, and a missing sheet named with the real ones', () => {
    const buf = readFileSync(path.join(here, 'fixtures/sales.xlsx'));
    expect(readXlsx(buf).sheetName).toBe('Summary');
    expect(() => readXlsx(buf, 'Q4')).toThrow(/no sheet called "Q4"; its sheets: Summary, Sales/);
  });
});

describe('a log of rows, as people keep them', () => {
  // The training bank's sales.csv: id, region, product, units, unit_price — one row a sale.
  const bank = path.join(here, '../../../../tools/harness-train/docs/files/sales.csv');
  it('never charts the id; rows with the same label are summed, and said', async () => {
    const t = await readTableFile(bank);
    const { data, note } = tableToChartData(t, 'region: units');
    const regions = data.series[0]?.points.map((p) => p.label) ?? [];
    expect(new Set(regions).size).toBe(regions.length);
    expect(note).toMatch(/Charted units by region, \d+ rows summed into \d+/);
    const total = t.rows.reduce((s, r) => s + Number(r[3]), 0);
    expect(data.series[0]?.points.reduce((s, p) => s + p.value, 0)).toBe(total);
    expect(tableToChartData(t).data.series.map((s) => s.name)).not.toContain('id');
  });
  it('mean(x) and count group the same way', async () => {
    const t = await readTableFile(put('log.csv', 'shop,price\nA,10\nB,4\nA,20\n'));
    expect(tableToChartData(t, 'shop: mean(price)').data.series).toEqual([
      { name: 'Mean price', points: [{ label: 'A', value: 15 }, { label: 'B', value: 4 }] },
    ]);
    expect(tableToChartData(t, 'shop: count').data.series[0]?.points).toEqual([
      { label: 'A', value: 2 },
      { label: 'B', value: 1 },
    ]);
  });
  it('a year column beside a text column is not summed as a series', async () => {
    const t = await readTableFile(put('ry.csv', 'Region,Year,Units\nN,2021,5\nS,2022,7\n'));
    expect(tableToChartData(t).data.series.map((s) => s.name)).toEqual(['Units']);
  });
});
