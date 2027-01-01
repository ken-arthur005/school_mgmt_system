import * as XLSX from 'xlsx';

/** An empty list with our headings and two made-up children, for schools starting from paper. */
const ROWS = [
  [
    'Admission number',
    'Surname',
    'First name',
    'Other names',
    'Sex',
    'Date of birth',
    'Date admitted',
    'Class',
    'Boarder',
    'Guardian name',
    'Guardian phone',
    'Relationship',
    'Second guardian name (Father)',
    'Father phone',
    'WhatsApp consent',
  ],
  [
    '',
    'Example',
    'Ama',
    'Serwaa',
    'F',
    '05/03/2016',
    '07/09/2021',
    'Basic 4A',
    'No',
    'Akosua Example',
    '0240000001',
    'Mother',
    'Kwame Example',
    '0200000001',
    'Yes',
  ],
  [
    '',
    'Example',
    'Kofi',
    '',
    'M',
    '',
    '',
    'JHS 3',
    'Yes',
    'Akosua Example',
    '0240000001',
    'Mother',
    '',
    '',
    'Yes',
  ],
];

export function templateFile(): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet(ROWS);
  sheet['!cols'] = ROWS[0]?.map((heading) => ({ wch: Math.max(14, heading.length + 2) })) ?? [];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Students');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
