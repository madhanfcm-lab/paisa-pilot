import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freshApp } from './helpers';

/** Account and transaction screens on a phone: navigation, history, filters, details, and real CSV / PDF downloads. */
test.beforeEach(async ({ page }) => {
  await freshApp(page);
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await expect(page.getByText('Available balance').first()).toBeVisible();
});

const rupees = (s: string) => Math.round(Number(s.replace(/[^\d.]/g, '')) * 100);

test('dashboard accounts open their own screen; history shows running balances that end at the account balance', async ({ page }) => {
  await page.getByRole('link', { name: /HDFC Savings.*Open account/ }).click();
  await expect(page.getByRole('heading', { name: /HDFC Savings/ })).toBeVisible();
  const heroBalance = rupees(await page.locator('.hero-bal').innerText());
  const newest = page.locator('.txn-row').first();
  const newestBalance = rupees((await newest.locator('.txn-bal').innerText()).replace('Balance', ''));
  expect(newestBalance).toBe(heroBalance); // newest row's balance after = current balance
  // every row has a running balance
  const rows = await page.locator('.txn-row').count();
  expect(rows).toBeGreaterThan(10);
  expect(await page.locator('.txn-row .txn-bal').count()).toBe(rows);
});

test('filters keep real balances, survive opening a transaction, and chips can be removed', async ({ page }) => {
  await page.goto('/#/accounts/sample-acc-bank');
  const before = await page.locator('.txn-row', { hasText: 'Acme' }).first().locator('.txn-bal').innerText();
  await page.getByRole('button', { name: /^Filter/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Income', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('button', { name: /Remove filter Income/ })).toBeVisible();
  const after = await page.locator('.txn-row', { hasText: 'Acme' }).first().locator('.txn-bal').innerText();
  expect(after).toBe(before);
  await page.locator('.txn-row').first().click();
  await expect(page.getByRole('dialog', { name: 'Transaction details' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: /Remove filter Income/ })).toBeVisible(); // filter kept
  await page.getByRole('button', { name: /Remove filter Income/ }).click();
  await expect(page.getByRole('button', { name: /Remove filter Income/ })).toHaveCount(0);
});

test('transaction details sheet is complete and not clipped; floating button never covers amounts', async ({ page }) => {
  await page.goto('/#/accounts/sample-acc-bank');
  await page.locator('.txn-row', { hasText: 'Landlord' }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Transaction details' });
  await expect(dlg).toBeVisible();
  const title = await dlg.getByRole('heading', { name: 'Transaction details' }).boundingBox();
  const sheet = await dlg.boundingBox();
  expect(title!.y).toBeGreaterThanOrEqual(sheet!.y); // heading inside the sheet, not cut off
  expect(title!.y).toBeGreaterThan(0);
  for (const label of ['Type', 'Category', 'Payment method', 'Merchant']) {
    const box = await dlg.locator('.info-l', { hasText: new RegExp(`^${label}$`) }).boundingBox();
    expect(box!.height, `${label} stays on one line`).toBeLessThan(24);
  }
  await expect(dlg.getByText('Before')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  // nav is solid and the page has bottom padding: the last row can be scrolled fully above the navigation
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const nav = await page.getByRole('navigation', { name: 'Primary' }).boundingBox();
  const last = await page.locator('.txn-row').last().boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(nav!.y + 1);
});

test('statement downloads: CSV and PDF are real files with the right content', async ({ page }) => {
  await page.goto('/#/accounts/sample-acc-bank');
  await page.getByRole('button', { name: 'Statement' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'All', exact: true }).click();
  const [csv] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Download CSV' }).click()]);
  expect(csv.suggestedFilename()).toMatch(/^statement-HDFC-Savings-sample-.*\.csv$/);
  const csvText = readFileSync(await csv.path(), 'utf8');
  expect(csvText).toContain('not an official bank statement');
  expect(csvText).toContain('Date,Time,Description,Category,Reference,Credit,Debit,Balance');
  const lines = csvText.split('\r\n').filter((l) => /^\d{4}-\d{2}-\d{2},/.test(l));
  expect(lines.length).toBeGreaterThan(10);
  const [pdf] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  const bytes = readFileSync(await pdf.path());
  const text = bytes.toString('latin1');
  expect(text.startsWith('%PDF-1.4')).toBe(true);
  expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  expect(text).toContain('not an official bank-issued statement');
  expect(text).toContain('Page 1 of');
  // the closing balance in the CSV matches the account balance shown on the screen
  const closing = /Closing balance,([\d.]+)/.exec(csvText)![1]!;
  await page.getByRole('button', { name: 'Close' }).click();
  expect(rupees(await page.locator('.hero-bal').innerText())).toBe(rupees(closing));
});

test('credit card screen: outstanding, available credit and statement figures', async ({ page }) => {
  await page.goto('/#/accounts/sample-acc-card');
  const panel = page.getByRole('region', { name: 'Credit card summary' });
  await expect(panel.getByText('Outstanding', { exact: true })).toBeVisible();
  await expect(panel.getByText('Available credit')).toBeVisible();
  await expect(panel.getByText(/Minimum due \(estimate\)/)).toBeVisible();
});

test('no horizontal scroll and no clipped content on the redesigned screens', async ({ page }) => {
  for (const hash of ['/', '/transactions', '/accounts', '/accounts/sample-acc-bank', '/accounts/sample-acc-card', '/accounts/sample-acc-cash', '/emi', '/lent', '/budgets', '/reports', '/manage', '/settings', '/more', '/quick-add']) {
    await page.goto(`/#${hash}`);
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow on ${hash}`).toBeLessThanOrEqual(1);
  }
});

test('cash in hand: dashboard card, ATM withdrawal moves money without touching income or spending, count with reason', async ({ page }) => {
  await page.goto('/#/');
  const card = page.getByRole('region', { name: 'Cash in hand' });
  await expect(card).toBeVisible();
  const cashBefore = rupees(await card.locator('.cash-v').innerText());
  const spentBefore = await page.getByRole('link', { name: /^Spent / }).first().getAttribute('aria-label');
  await card.getByRole('link', { name: /Open cash account/ }).click();
  await expect(page.getByText('Available cash')).toBeVisible();
  await page.getByRole('button', { name: 'Transfer', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Transfer' });
  await expect(dlg.getByRole('button', { name: 'ATM withdrawal' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.getByText('Type', { exact: true })).toHaveCount(0); // type is fixed to transfer
  await dlg.getByLabel('Amount').fill('2000');
  await dlg.getByRole('button', { name: /^Save/ }).first().click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('.txn-row').first()).toContainText('ATM withdrawal');
  await page.goto('/#/');
  expect(rupees(await page.getByRole('region', { name: 'Cash in hand' }).locator('.cash-v').innerText())).toBe(cashBefore + 200000);
  expect(await page.getByRole('link', { name: /^Spent / }).first().getAttribute('aria-label')).toBe(spentBefore);
  // count: adjustment needs a reason and a confirmation
  await page.getByRole('region', { name: 'Cash in hand' }).getByRole('link', { name: 'Count cash' }).click();
  const count = page.getByRole('dialog', { name: /Count cash/ });
  await count.getByLabel('Number of ₹500 notes').fill('10');
  const record = count.getByRole('button', { name: 'Record adjustment' });
  await expect(record).toBeDisabled();
  await count.getByRole('button', { name: 'Counting or typing mistake' }).click();
  await record.click();
  const confirm = page.getByRole('dialog').last();
  await expect(confirm).toContainText('Counting or typing mistake');
  await confirm.getByRole('button', { name: 'Record adjustment' }).click();
  await expect(page.getByText('Adjustment recorded')).toBeVisible();
});
