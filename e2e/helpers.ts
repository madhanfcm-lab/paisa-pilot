import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export async function freshApp(page: Page) {
  await page.goto('/');
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name ?? ''); q.onsuccess = q.onerror = q.onblocked = () => r(null); })));
    localStorage.clear();
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

export async function addAccount(page: Page, name: string, type: string, opening: string) {
  await page.goto('/#/accounts');
  await page.getByRole('button', { name: 'Add account' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Account name').fill(name);
  await dlg.getByLabel('Type').selectOption(type);
  await dlg.getByLabel('Opening balance').fill(opening);
  await dlg.getByLabel('Opening date').fill('2025-01-01');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(name).first()).toBeVisible();
}

export async function addExpense(page: Page, o: { amount: string; account: string; category: string; date: string; merchant?: string }) {
  await page.goto('/#/transactions');
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Amount').fill(o.amount);
  const sel = dlg.getByLabel('Account', { exact: true });
  const val = await sel.locator('option', { hasText: o.account }).first().getAttribute('value');
  await sel.selectOption(val ?? '');
  await dlg.getByLabel('Category').selectOption({ label: o.category });
  await dlg.getByLabel('Date').fill(o.date);
  if (o.merchant) await dlg.getByLabel('Merchant / payee').fill(o.merchant);
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg).toBeHidden();
}
