import { expect, type Page, test } from '@playwright/test';

// Sprint 4's "done when": airplane mode → edit → reconnect works 10 times in a row.
// Needs the same setup as records.spec.ts (seeded dev database, dev logins in apps/api/.env).
// Optionally E2E_SUBJECT_TEACHER_EMAIL: a subject teacher's login (e.g. Kwesi Anan).
const { E2E_TEACHER_EMAIL, E2E_SUBJECT_TEACHER_EMAIL, DEV_LOGIN_PASSWORD } = process.env;

const ROUNDS = 10;
/** The local API that playwright.config.ts starts. */
const API = 'http://localhost:3000';

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(DEV_LOGIN_PASSWORD ?? '');
  await page.getByRole('button', { name: 'Sign in' }).click();
  // The first sign-in on a device downloads the person's records first.
  await expect(page.getByRole('heading', { name: /^Good / })).toBeVisible({ timeout: 60_000 });
}

/** How many rows a table holds in this browser's copy. */
function countLocal(page: Page, table: string): Promise<number> {
  return page.evaluate(
    (store) =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('bha-staff');
        open.onerror = () => {
          reject(new Error('Could not open the local database'));
        };
        open.onsuccess = () => {
          const request = open.result.transaction(store).objectStore(store).count();
          request.onsuccess = () => {
            resolve(request.result);
            open.result.close();
          };
        };
      }),
    table,
  );
}

/** The guardian as the server has it, asked with this page's own login and device. */
function serverGuardian(page: Page, id: string) {
  return page.evaluate(
    async ([api, guardianId]) => {
      const key = Object.keys(localStorage).find((name) => name.endsWith('-auth-token'));
      const session = JSON.parse(localStorage.getItem(key ?? '') ?? '{}') as {
        access_token?: string;
      };
      const res = await fetch(`${api}/guardians/${guardianId}`, {
        headers: {
          authorization: `Bearer ${session.access_token ?? ''}`,
          'x-device-id': localStorage.getItem('device-id') ?? '',
        },
      });
      return (await res.json()) as { secondaryPhone: string | null };
    },
    [API, id] as const,
  );
}

const syncBar = (page: Page, text: string | RegExp) =>
  page.locator('p[role="status"]', { hasText: text });

test('a class teacher holds only their class, and offline edits reach the server 10 times in a row', async ({
  page,
  context,
}) => {
  test.skip(!E2E_TEACHER_EMAIL || !DEV_LOGIN_PASSWORD, 'E2E logins are not set');
  test.setTimeout(10 * 60_000);
  await signIn(page, E2E_TEACHER_EMAIL ?? '');

  // Kofi Darkwa is form teacher of Basic 4A (35 students) and nothing else.
  expect(await countLocal(page, 'students')).toBe(35);

  await page.getByRole('link', { name: /Find a student/ }).click();
  await page.getByRole('searchbox').fill('Kwame Asamoah');
  await page
    .getByRole('link', { name: /Kwame.*Asamoah/ })
    .first()
    .click();
  await page.getByRole('link', { name: /^Akosua Asamoah/ }).click();
  const guardianId = page.url().split('/').at(-1) ?? '';
  // The dev server sends each screen's code when it is first opened (the built app's service
  // worker keeps all of it), so let the screen finish loading before cutting the connection.
  const editButton = page.getByRole('button', { name: /contact details/i });
  await expect(editButton).toBeVisible();

  for (let round = 1; round <= ROUNDS; round += 1) {
    await test.step(`round ${String(round)}`, async () => {
      await context.setOffline(true);
      const digits = String(Date.now()).slice(-7);
      const phone = `020 ${digits.slice(0, 3)} ${digits.slice(3)}`;

      await editButton.click();
      await page.getByLabel('Second phone').fill(phone);
      await page.getByRole('button', { name: 'Save changes' }).click();

      // Saved on the phone, shown at once, and the bar says it is waiting.
      await expect(syncBar(page, 'Saved on this phone')).toBeVisible();
      await expect(page.getByRole('link', { name: phone })).toBeVisible();

      await context.setOffline(false);
      await expect(syncBar(page, 'All saved')).toBeVisible({ timeout: 60_000 });
      // Closed each time, so the next round can't be fooled by this one's message.
      const sent = page.getByRole('listitem').filter({ hasText: 'You’re back online' });
      await expect(sent).toContainText('Your change has been sent to the school.');
      await sent.getByRole('button', { name: 'Close toast' }).click();
      await expect(sent).toBeHidden();
      const onServer = await serverGuardian(page, guardianId);
      expect(onServer.secondaryPhone).toBe(`+23320${digits}`);
    });
  }
});

test('a subject teacher’s device holds no parents or medical notes', async ({ page }) => {
  test.skip(
    !E2E_SUBJECT_TEACHER_EMAIL || !DEV_LOGIN_PASSWORD,
    'Set E2E_SUBJECT_TEACHER_EMAIL to run this',
  );
  await signIn(page, E2E_SUBJECT_TEACHER_EMAIL ?? '');
  expect(await countLocal(page, 'students')).toBeGreaterThan(0);
  expect(await countLocal(page, 'guardians')).toBe(0);
  expect(await countLocal(page, 'student_medical_notes')).toBe(0);
});
