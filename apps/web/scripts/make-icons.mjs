// Builds the installed app's icons from the school crest (`pnpm --filter @school-mgmt/web icons`).
// The generator writes next to its source image, so it runs on a copy in a temporary folder and
// the results are copied into public/brand. Re-run whenever the crest changes; commit the output.
import { execSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(fileURLToPath(import.meta.url), '../..');
const source = resolve(web, '../../docs/design/Beverly Hills Academy Crest Logo.png');
const target = resolve(web, 'public/brand');
const work = mkdtempSync(join(tmpdir(), 'bha-icons-'));

try {
  copyFileSync(source, join(work, 'crest.png'));
  execSync(`pnpm exec pwa-assets-generator --preset minimal-2023 "${join(work, 'crest.png')}"`, {
    cwd: web,
    stdio: 'inherit',
  });
  for (const name of readdirSync(work)) {
    if (name === 'crest.png') continue;
    copyFileSync(join(work, name), join(target, name));
    console.log(`public/brand/${name}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
