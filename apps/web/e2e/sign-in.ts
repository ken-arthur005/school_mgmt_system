import { expect, type Page } from '@playwright/test';

export const PASSWORD = process.env.DEV_LOGIN_PASSWORD ?? '';

export async function enterDetails(page: Page, email: string, password: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Waits for the home screen. Each test is a new browser, so it first downloads the person's
 * records (the whole school for the office), which takes a while against the far-away dev database.
 */
export async function expectHome(page: Page) {
  await expect(page.getByRole('heading', { name: /^Good / })).toBeVisible({ timeout: 60_000 });
}

export async function signIn(page: Page, email: string) {
  await enterDetails(page, email, PASSWORD);
  await expectHome(page);
}

/** Nothing may scroll sideways on a phone. */
export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** The bar under the search box that says whether everything has reached the server. */
export const syncBar = (page: Page, text: string | RegExp) =>
  page.locator('p[role="status"]', { hasText: text });
