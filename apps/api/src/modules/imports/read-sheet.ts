import { IMPORT_MAX_ROWS } from '@school-mgmt/shared';
import * as XLSX from 'xlsx';
import { badRequest } from '../../plugins/errors';
import { guessField } from './guess-columns';

const MAX_COLUMNS = 100;
const MAX_CELL_LENGTH = 500;
/** Files often start with the school's name and a title; the headings are somewhere in here. */
const HEADING_WITHIN = 20;

export interface SheetRow {
  /** As numbered in Excel. */
  rowNumber: number;
  cells: string[];
}
export interface Sheet {
  headings: string[];
  rows: SheetRow[];
}
export type SheetResult = { kind: 'choose_sheet'; sheets: string[] } | ({ kind: 'sheet' } & Sheet);

const notASpreadsheet = () =>
  badRequest('We can’t read this file. Please save it in Excel as .xlsx or .csv and try again.');

const startsWith = (file: Buffer, ...bytes: number[]) =>
  bytes.every((byte, index) => file[index] === byte);

/** CSV files from Excel are UTF-8 or, more often, the older Windows encoding. */
function decode(file: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file);
  } catch {
    return new TextDecoder('windows-1252').decode(file);
  }
}

function open(file: Buffer): XLSX.WorkBook {
  const isXlsx = startsWith(file, 0x50, 0x4b, 0x03, 0x04);
  const isXls = startsWith(file, 0xd0, 0xcf, 0x11, 0xe0);
  // One more row than allowed (after any title rows) is enough to know there are too many.
  const sheetRows = IMPORT_MAX_ROWS + HEADING_WITHIN + 2;
  try {
    if (isXlsx || isXls) {
      return XLSX.read(file, { type: 'buffer', cellNF: true, cellText: false, sheetRows });
    }
    if (file.includes(0) || file.length === 0) throw notASpreadsheet();
    const text = decode(file);
    // Web pages saved as ".xls" by other systems.
    if (text.trimStart().startsWith('<')) throw notASpreadsheet();
    // `raw` keeps "0244123456" and "05/03/2015" as typed. Otherwise the zero goes missing and the
    // date is read the American way round.
    return XLSX.read(text, { type: 'string', raw: true, sheetRows });
  } catch {
    // Password-protected, damaged, or not a spreadsheet at all.
    throw notASpreadsheet();
  }
}

/** SheetJS's date helpers, which its types leave out. */
const dates = XLSX.SSF as {
  is_date: (format: string) => boolean;
  parse_date_code: (
    value: number,
    options: { date1904: boolean },
  ) => { y: number; m: number; d: number } | null;
};

const pad = (value: number) => String(value).padStart(2, '0');

/** Dates become YYYY-MM-DD; everything else stays as text. */
function cellText(cell: XLSX.CellObject | undefined, date1904: boolean): string {
  if (cell === undefined || cell.v === undefined || cell.t === 'e' || cell.t === 'z') return '';
  if (typeof cell.v === 'number' && typeof cell.z === 'string' && dates.is_date(cell.z)) {
    const date = dates.parse_date_code(cell.v, { date1904 });
    if (date !== null) return `${String(date.y)}-${pad(date.m)}-${pad(date.d)}`;
  }
  return String(cell.v)
    .trim()
    .replace(/\u00a0/g, ' ')
    .slice(0, MAX_CELL_LENGTH);
}

/** Every row with something in it. */
function filledRows(book: XLSX.WorkBook, name: string): SheetRow[] {
  const sheet = book.Sheets[name];
  const area = sheet?.['!ref'];
  if (sheet === undefined || area === undefined) return [];
  const range = XLSX.utils.decode_range(area);
  const date1904 = book.Workbook?.WBProps?.date1904 === true;
  const lastColumn = Math.min(range.e.c, MAX_COLUMNS - 1);
  const rows: SheetRow[] = [];
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const cells: string[] = [];
    for (let c = 0; c <= lastColumn; c += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      cells.push(cellText(cell, date1904));
    }
    if (cells.some((text) => text !== '')) rows.push({ rowNumber: r + 1, cells });
  }
  return rows;
}

/** The first row with the most headings we recognise. */
function headingRow(rows: readonly SheetRow[]): SheetRow | undefined {
  let best: { row: SheetRow; score: number } | undefined;
  for (const row of rows.slice(0, HEADING_WITHIN)) {
    const score = new Set(row.cells.map(guessField).filter((field) => field !== null)).size;
    if (score >= 2 && (best === undefined || score > best.score)) best = { row, score };
  }
  return best?.row ?? rows.find((row) => row.cells.filter((text) => text !== '').length >= 2);
}

/** Reads one sheet of an Excel or CSV file. Asks which one if several have something in them. */
export function readSheet(file: Buffer, sheetIndex?: number): SheetResult {
  const book = open(file);
  const filled = book.SheetNames.map((name) => ({ name, rows: filledRows(book, name) }));
  const withRows = filled.filter((sheet) => sheet.rows.length > 1);
  if (sheetIndex === undefined && withRows.length > 1) {
    return { kind: 'choose_sheet', sheets: book.SheetNames };
  }
  const chosen = sheetIndex === undefined ? withRows[0] : filled[sheetIndex];
  const heading = headingRow(chosen?.rows ?? []);
  if (chosen === undefined || heading === undefined) {
    throw badRequest('This sheet has no list of students in it. Please check the file.');
  }

  const isHeading = heading.cells.join('\n');
  const body = chosen.rows.filter(
    // Long lists often repeat the headings at the top of every printed page.
    (row) => row.rowNumber > heading.rowNumber && row.cells.join('\n') !== isHeading,
  );
  if (body.length === 0) throw badRequest('This sheet has headings but no students under them.');
  if (body.length > IMPORT_MAX_ROWS) {
    throw badRequest(
      `This sheet has more than ${IMPORT_MAX_ROWS.toLocaleString('en-GB')} rows. Please split it into smaller files.`,
    );
  }
  // Drop the empty columns Excel keeps at the end.
  const width = Math.max(
    ...[heading, ...body].map((row) => row.cells.findLastIndex((text) => text !== '') + 1),
  );
  return {
    kind: 'sheet',
    headings: heading.cells
      .slice(0, width)
      .map((text, index) => (text === '' ? `Column ${XLSX.utils.encode_col(index)}` : text)),
    rows: body.map((row) => ({ ...row, cells: row.cells.slice(0, width) })),
  };
}
