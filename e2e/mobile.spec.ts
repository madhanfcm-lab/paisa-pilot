import { expect, test } from '@playwright/test';
import { addAccount, freshApp } from './helpers';

test('mobile layout uses bottom navigation and card lists; no horizontal scroll', async ({ page }) => {
  await freshApp(page);
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await addAccount(page, 'Wallet', 'cash', '1000');
  await page.getByRole('button', { name: 'Quick add transaction' }).click();
  await page.getByLabel('Amount').fill('120');
  await page.getByLabel('Category').selectOption({ label: 'Transport' });
  await page.getByRole('button', { name: 'Save & add another' }).click();
  await expect(page.getByRole('dialog', { name: 'Transaction saved' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await page.getByRole('link', { name: 'Activity' }).click();
  await expect(page.locator('.txn-row').first()).toBeVisible();
  await expect(page.locator('table.table')).toHaveCount(0);
  for (const hash of ['/', '/transactions', '/emi', '/reports', '/more', '/settings', '/budgets']) {
    await page.goto(`/#${hash}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow on ${hash}`).toBeLessThanOrEqual(1);
  }
  await page.getByRole('link', { name: 'More' }).click();
  await expect(page.getByRole('main').getByText('EMI & Loans')).toBeVisible();
});
