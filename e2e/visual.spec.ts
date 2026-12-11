import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { addAccount, addExpense, freshApp } from './helpers';

// Seeds realistic data through the UI and saves screenshots to test-results/screens for manual review.
test('seed realistic data and capture key screens', async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  const tag = isMobile ? 'mobile' : 'desktop';
  await freshApp(page);
  await addAccount(page, 'Wallet', 'cash', '8000');
  await addAccount(page, 'HDFC Savings', 'savings', '250000');
  await addAccount(page, 'SBI Current', 'current', '40000');
  const now = new Date();
  const d = (day: number) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(Math.min(day, 28)).padStart(2, '0')}`;
  const rows: [string, string, string, string, number, string][] = [
    ['1200', 'HDFC Savings', 'Groceries', 'Big Bazaar', 2, ''], ['450', 'Wallet', 'Food & Dining', 'Cafe', 3, ''], ['3200', 'HDFC Savings', 'Fuel', 'IOC', 5, ''],
    ['15000', 'HDFC Savings', 'Rent', 'Landlord', 1, ''], ['899', 'SBI Current', 'Subscriptions', 'Netflix', 6, ''], ['2100', 'HDFC Savings', 'Shopping', 'Amazon', 8, ''],
  ];
  for (const [amount, account, category, merchant, day] of rows) await addExpense(page, { amount, account, category, date: d(day), merchant });
  await page.goto('/#/accounts');
  await page.getByRole('button', { name: 'Add account' }).first().click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('Account name').fill('Axis Card');
  await dlg.getByLabel('Type').selectOption('credit_card');
  await dlg.getByLabel('Credit limit').fill('75000');
  await dlg.getByLabel('Statement day of month (optional)').fill('15');
  await dlg.getByLabel('Payment due day of month (optional)').fill('5');
  await dlg.getByLabel('Amount currently owed on the card').fill('0');
  await dlg.getByLabel('Opening date').fill('2025-01-01');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await addExpense(page, { amount: '8400', account: 'Axis Card', category: 'Travel', date: d(4), merchant: 'MakeMyTrip' });
  await page.goto('/#/lent');
  await page.getByRole('button', { name: 'Lend money' }).first().click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Who is it for?').fill('Ravi Kumar');
  await dlg.getByLabel('Amount').fill('5000');
  await dlg.getByLabel('Given from').selectOption({ index: 1 });
  await dlg.getByRole('button', { name: 'Lend money' }).click();
  await expect(dlg).toBeHidden();
  await shot(page, `${tag}-dashboard`, '/#/');
  await shot(page, `${tag}-lent`, '/#/lent');
  await shot(page, `${tag}-emi`, '/#/emi');
  await page.goto('/#/lent');
  await page.getByRole('button', { name: 'Lend money' }).first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `test-results/screens/${tag}-lend-dialog.png` });
  await page.keyboard.press('Escape');
  await page.goto('/#/transactions');
  await page.getByRole('button', { name: /^Filter/ }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `test-results/screens/${tag}-filter-sheet.png` });
  await page.keyboard.press('Escape');
  await shot(page, `${tag}-transactions`, '/#/transactions');
  await shot(page, `${tag}-accounts`, '/#/accounts');
  await shot(page, `${tag}-reports`, '/#/reports');
  await shot(page, `${tag}-settings`, '/#/settings');
  await shot(page, `${tag}-quick-add`, '/#/quick-add');
  await page.goto('/#/settings');
  await page.getByLabel('Theme').selectOption('dark');
  await shot(page, `${tag}-dashboard-dark`, '/#/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

async function shot(page: Page, name: string, url: string) {
  await page.goto(url);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true });
}
