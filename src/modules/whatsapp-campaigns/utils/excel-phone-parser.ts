import ExcelJS from 'exceljs';
import { I18nBadRequestException } from '../support/errors';
import { normalizeSaudiMobile } from '../../../shared/saudi-phone.helper';

export const EXCEL_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const PHONE_HEADERS = new Set([
  'phone',
  'mobile',
  'phone number',
  'whatsapp',
  'رقم الجوال',
  'الجوال',
  'رقم الهاتف',
  'الهاتف',
  'واتساب',
]);
const NAME_HEADERS = new Set(['name', 'full name', 'الاسم', 'اسم العميل']);
/** Other columns become variables; this many at most, values cut to this length. */
const MAX_VARIABLE_COLUMNS = 10;
const MAX_VALUE_LENGTH = 200;

export type ParsedRecipient = {
  phone: string;
  name: string | null;
  variables: Record<string, string>;
};

export type ParsedPhoneSheet = {
  totalRows: number;
  valid: ParsedRecipient[];
  invalid: { row: number; value: string; reason: string }[];
  duplicates: number;
};

const toAsciiDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/**
 * `+<digits>` or null. Saudi mobiles in any local form; other countries
 * only with their international prefix (+ or 00), 8 to 15 digits.
 */
export function normalizeWaCampaignPhone(value: string): string | null {
  const saudi = normalizeSaudiMobile(value);
  if (saudi) return saudi;
  const compact = toAsciiDigits(value)
    .replace(/[‎‏‪-‮]/g, '')
    .replace(/[\s\-().]/g, '');
  const match = /^(?:\+|00)([1-9]\d{7,14})$/.exec(compact);
  return match ? `+${match[1]}` : null;
}

const cellToText = (value: ExcelJS.CellValue): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') {
    // Excel drops the leading zero and may show 9.665E+11; keep every digit.
    return Number.isInteger(value) ? value.toFixed(0) : String(value);
  }
  if (typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ('richText' in value) return value.richText.map((t) => t.text).join('');
  if ('result' in value) return cellToText(value.result);
  if ('text' in value) return cellToText(value.text);
  return '';
};

/** Cells starting with these are neutralised before being echoed back. */
const neutralizeFormula = (value: string): string =>
  /^[=+\-@]/.test(value) ? `'${value}` : value;

/** A column name usable as a variable key. */
const columnKey = (header: string) => header.trim().slice(0, 50);

/**
 * Reads the first sheet: a phone column (required), an optional name column,
 * and up to ten more columns kept per row as template variables.
 */
export async function parsePhoneSheet(
  buffer: Buffer,
  maxRows: number,
): Promise<ParsedPhoneSheet> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new I18nBadRequestException('whatsapp.campaigns.excel_unreadable');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw new I18nBadRequestException('whatsapp.campaigns.excel_unreadable');
  }
  if (sheet.rowCount - 1 > maxRows) {
    throw new I18nBadRequestException(
      'whatsapp.campaigns.excel_too_many_rows',
      {
        max: maxRows,
      },
    );
  }

  let phoneColumn = 0;
  let nameColumn = 0;
  const variableColumns: { column: number; key: string }[] = [];
  sheet.getRow(1).eachCell((cell, column) => {
    const header = cellToText(cell.value).trim();
    const lower = header.toLowerCase();
    if (!header) return;
    if (!phoneColumn && PHONE_HEADERS.has(lower)) phoneColumn = column;
    else if (!nameColumn && NAME_HEADERS.has(lower)) nameColumn = column;
    else if (variableColumns.length < MAX_VARIABLE_COLUMNS)
      variableColumns.push({ column, key: columnKey(header) });
  });
  if (!phoneColumn) {
    throw new I18nBadRequestException(
      'whatsapp.campaigns.excel_missing_column',
    );
  }

  const seen = new Set<string>();
  const result: ParsedPhoneSheet = {
    totalRows: 0,
    valid: [],
    invalid: [],
    duplicates: 0,
  };
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const raw = cellToText(row.getCell(phoneColumn).value).trim();
    if (!raw) continue;
    result.totalRows++;
    const phone = normalizeWaCampaignPhone(raw);
    if (!phone) {
      result.invalid.push({
        row: rowNumber,
        value: neutralizeFormula(raw.slice(0, 40)),
        reason: 'invalid_phone',
      });
      continue;
    }
    if (seen.has(phone)) {
      result.duplicates++;
      continue;
    }
    seen.add(phone);
    const name = nameColumn
      ? cellToText(row.getCell(nameColumn).value)
          .trim()
          .slice(0, MAX_VALUE_LENGTH)
      : '';
    const variables: Record<string, string> = {};
    for (const { column, key } of variableColumns) {
      const value = cellToText(row.getCell(column).value).trim();
      if (value) variables[key] = value.slice(0, MAX_VALUE_LENGTH);
    }
    result.valid.push({ phone, name: name || null, variables });
  }
  return result;
}

export async function buildPhoneTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Recipients');
  sheet.views = [{ rightToLeft: true }];
  sheet.columns = [
    { header: 'phone', key: 'phone', width: 20 },
    { header: 'name', key: 'name', width: 25 },
    { header: 'coupon', key: 'coupon', width: 15 },
  ];
  // Text cells, so Excel keeps the leading zero.
  sheet.getColumn('phone').numFmt = '@';
  sheet.addRow({ phone: '0501234567', name: 'محمد', coupon: 'SALE10' });
  sheet.addRow({ phone: '+971501234567', name: 'Sara', coupon: 'SALE20' });
  sheet.getRow(1).font = { bold: true };
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
