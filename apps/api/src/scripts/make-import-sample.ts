import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { importSample, sampleFile } from './import-sample';

// `pnpm import:sample` writes two made-up lists to the project folder: one with mistakes to fix,
// and the same list corrected.

const ROOT = path.resolve(import.meta.dirname, '../../../..');

for (const [name, mistakes] of [
  ['import-sample.xlsx', true],
  ['import-sample-fixed.xlsx', false],
] as const) {
  const sample = importSample({ mistakes });
  const file = path.join(ROOT, name);
  await writeFile(file, sampleFile(sample.rows));
  console.info(`${file}: ${String(sample.students)} made-up students`);
  for (const { rowNumber, what } of sample.mistakes) {
    console.info(`  row ${String(rowNumber)}: ${what}`);
  }
}
