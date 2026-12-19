import ExcelJS from 'exceljs';
import {
  normalizeWaCampaignPhone,
  parsePhoneSheet,
} from './excel-phone-parser';

const sheet = async (rows: unknown[][]): Promise<Buffer> => {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Recipients');
  rows.forEach((row) => ws.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

describe('normalizeWaCampaignPhone', () => {
  it.each([
    ['0501234567', '+966501234567'],
    ['+966 50 123 4567', '+966501234567'],
    ['٠٥٠١٢٣٤٥٦٧', '+966501234567'],
    ['00201001234567', '+201001234567'],
    ['+44 7700 900123', '+447700900123'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeWaCampaignPhone(input)).toBe(expected);
  });

  it.each(['12345', 'abc', '201001234567', '+0123456789'])(
    'rejects %s',
    (input) => {
      expect(normalizeWaCampaignPhone(input)).toBeNull();
    },
  );
});

describe('parsePhoneSheet', () => {
  it('reads phone, name and extra columns, skipping duplicates', async () => {
    const buffer = await sheet([
      ['phone', 'name', 'city'],
      ['0501234567', 'Sara', 'Riyadh'],
      ['+966501234567', 'Again', 'Jeddah'],
      ['bad', 'X', ''],
      ['+447700900123', '', 'London'],
    ]);
    const result = await parsePhoneSheet(buffer, 100);
    expect(result.totalRows).toBe(4);
    expect(result.duplicates).toBe(1);
    expect(result.invalid).toHaveLength(1);
    expect(result.valid).toHaveLength(2);
    expect(result.valid[0]).toMatchObject({
      phone: '+966501234567',
      name: 'Sara',
    });
    expect(Object.values(result.valid[0].variables)).toEqual(['Riyadh']);
    expect(result.valid[1].name).toBeNull();
  });

  it('needs a phone column', async () => {
    await expect(
      parsePhoneSheet(await sheet([['name'], ['Sara']]), 10),
    ).rejects.toThrow();
  });

  it('caps the number of rows', async () => {
    const rows = [['phone'], ['0501234567'], ['0501234568'], ['0501234569']];
    await expect(parsePhoneSheet(await sheet(rows), 2)).rejects.toThrow();
  });
});
