import { expect, type Page, test } from '@playwright/test';
import {
  enterDetails,
  expectHome,
  expectNoSidewaysScroll,
  PASSWORD,
  signIn,
  syncBar,
} from './sign-in';

// Sprint 5's key flows, against the same setup as records.spec.ts, plus E2E_HEAD_EMAIL (the head
// teacher's login). Every test can be run again on the same data.
const { E2E_TEACHER_EMAIL, E2E_OFFICE_EMAIL, E2E_HEAD_EMAIL } = process.env;

test('a teacher given a temporary password must choose their own', async ({ page, browser }) => {
  test.skip(!E2E_HEAD_EMAIL || !E2E_TEACHER_EMAIL || !PASSWORD, 'E2E logins are not set');
  test.setTimeout(3 * 60_000);
  await signIn(page, E2E_HEAD_EMAIL ?? '');
  await page.goto('/staff');
  await page.getByLabel('Find a member of staff').fill('Kofi Darkwa');
  await page.getByRole('link', { name: /Kofi.*Darkwa/ }).click();
  await page.getByRole('button', { name: 'Reset password' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset password' }).click();
  const shown = page.getByRole('dialog', { name: 'Temporary password' });
  const temporary = (await shown.locator('dd').nth(1).textContent())?.trim() ?? '';
  await shown.getByRole('button', { name: 'I have given it to them' }).click();

  const theirs = await browser.newContext();
  try {
    const teacher = await theirs.newPage();
    await enterDetails(teacher, E2E_TEACHER_EMAIL ?? '', temporary);
    await expect(teacher.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await expectNoSidewaysScroll(teacher);
    await teacher.getByLabel('Temporary password').fill(temporary);
    // Back to the password every dev login has, so the other tests can sign in.
    await teacher.getByLabel('New password', { exact: true }).fill(PASSWORD);
    await teacher.getByLabel('New password again').fill(PASSWORD);
    await teacher.getByRole('button', { name: 'Save and continue' }).click();
    await expectHome(teacher);
  } finally {
    await theirs.close();
  }
});

const HEADINGS = 'Surname,First name,Sex,Date of birth,Class,Guardian name,Guardian phone';
const ESI = 'Etoosem,Esi,F,05/03/2024,Creche,Afua Etoosem,0249990001';
const YAW = 'Etoosem,Yaw,M,09/11/2024,Creche,Afua Etoosem,0249990001';

// No class, and never imported: a mistake in a row for a child already on file doesn't count, so
// this has to be someone new on every run.
const KWAKU = 'Etoosem,Kwaku,M,01/02/2024,,Afua Etoosem,0249990001';

const list = (...rows: string[]) => ({
  name: 'students.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from([HEADINGS, ...rows].join('\n')),
});
const next = (page: Page) => page.getByRole('button', { name: 'Next', exact: true }).click();

/** Uploads a corrected list and goes as far as the last step. */
async function importAll(page: Page, rows: string[], label: string) {
  await page.getByLabel(label).setInputFiles(list(...rows));
  await expect(page.getByText('No mistakes found.')).toBeVisible();
  await next(page);
  await next(page);
  await expect(page.getByText('Ready to import')).toBeVisible();
}

test('the office imports a small file, fixes a mistake, and a second upload adds nobody', async ({
  page,
}) => {
  test.skip(!E2E_OFFICE_EMAIL || !PASSWORD, 'E2E logins are not set');
  test.setTimeout(3 * 60_000);
  await signIn(page, E2E_OFFICE_EMAIL ?? '');
  await page.goto('/imports');
  const choose = page.getByLabel('Excel or CSV file');
  const leftover = page.getByRole('button', { name: 'Throw this import away' });
  await expect(choose.or(leftover)).toBeVisible();
  // Left by a run that stopped half way.
  if (await leftover.isVisible()) {
    await leftover.click();
    await page.getByRole('button', { name: 'Throw away', exact: true }).click();
  }

  await choose.setInputFiles(list(ESI, YAW, KWAKU));
  await expect(page.getByText('What is in each column?')).toBeVisible();
  await expectNoSidewaysScroll(page);
  await next(page);
  await expect(page.getByText(/Row 4: Kwaku Etoosem/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();

  await importAll(page, [ESI, YAW], 'Upload the corrected file');
  // Already there from an earlier run: then there is nobody to add.
  await page.getByRole('button', { name: /^(Add 2 students|Finish)$/ }).click();
  await expect(page.getByText('Import finished')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('button', { name: 'Import another file' }).click();
  await choose.setInputFiles(list(ESI, YAW));
  await next(page);
  await next(page);
  await next(page);
  await expect(page.getByText('Everyone in this file is already on file.')).toBeVisible();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByText('0 students added')).toBeVisible();

  await page.goto('/search');
  await page.getByRole('main').getByRole('searchbox').fill('Etoosem');
  // Each child once.
  await expect(page.getByRole('link', { name: /Esi.*Etoosem/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Yaw.*Etoosem/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Kwaku.*Etoosem/ })).toHaveCount(0);
});

test('a teacher checks their class list offline, and the office sees it', async ({
  page,
  context,
  browser,
}) => {
  test.skip(!E2E_TEACHER_EMAIL || !E2E_OFFICE_EMAIL || !PASSWORD, 'E2E logins are not set');
  test.setTimeout(4 * 60_000);
  await signIn(page, E2E_TEACHER_EMAIL ?? '');
  await page
    .getByRole('link', { name: /Basic 4A/ })
    .first()
    .click();
  // The list and its buttons are on screen before the connection goes.
  const wrong = page.getByRole('button', { name: /^(Something is wrong|Change what I wrote)$/ });
  await expect(wrong).toBeVisible();

  const note = `Someone is missing (${String(Date.now())})`;
  await context.setOffline(true);
  await wrong.click();
  await page.getByLabel('Tell the office').fill(note);
  await page.getByRole('button', { name: 'Send to the office' }).click();
  await expect(syncBar(page, 'Saved on this phone')).toBeVisible();
  await expect(page.getByText(note)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await context.setOffline(false);
  await expect(syncBar(page, 'All saved')).toBeVisible({ timeout: 60_000 });

  const theirs = await browser.newContext();
  try {
    const office = await theirs.newPage();
    await signIn(office, E2E_OFFICE_EMAIL ?? '');
    await office.goto('/classes/checks');
    const row = office.getByRole('listitem').filter({ hasText: 'Basic 4A' });
    await expect(row).toContainText(note);

    await context.setOffline(true);
    await page.getByRole('button', { name: 'It is correct now' }).click();
    await expect(page.getByText(/^Checked by Kofi/)).toBeVisible();
    await expect(page.getByText(note)).toBeHidden();
    await context.setOffline(false);
    // The office's own screen catches up by itself (it looks every 30 seconds).
    await expect(row).toContainText('Confirmed', { timeout: 90_000 });
  } finally {
    await theirs.close();
  }
});
