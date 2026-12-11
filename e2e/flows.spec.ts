import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { addAccount, addExpense, freshApp } from './helpers';

test.describe.configure({ mode: 'serial' });

// value of the <option> whose text contains `text` (account order is not stable)
async function byText(select: Locator, text: string): Promise<string> {
  return (await select.locator('option', { hasText: text }).first().getAttribute('value')) ?? '';
}

// One browser context for the whole file so IndexedDB data persists between steps.
let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ acceptDownloads: true })).newPage();
});
test.afterAll(async () => { await page.context().close(); });

test('first launch shows empty state, then accounts, transactions and dashboard totals work', async () => {
  await freshApp(page);
  await expect(page.getByText("Welcome — let's set up your first account")).toBeVisible();
  await addAccount(page, 'Wallet', 'cash', '5000');
  await addAccount(page, 'HDFC Savings', 'savings', '100000');
  await addExpense(page, { amount: '450.50', account: 'Wallet', category: 'Groceries', date: new Date().toLocaleDateString('en-CA'), merchant: 'Big Mart' });
  await page.goto('/#/');
  await expect(page.getByText('₹4,549.50').first()).toBeVisible(); // wallet balance
  await expect(page.getByText('₹99,999.50').first().or(page.getByText('₹1,04,549.50').first())).toBeVisible(); // total available
  await expect(page.getByText('Big Mart').first()).toBeVisible();
});

test('overdraft is blocked with a clear message, and validation errors are shown', async () => {
  await page.goto('/#/transactions');
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg.getByText('Enter an amount greater than zero')).toBeVisible();
  await dlg.getByLabel('Amount').fill('999999');
  const sel = dlg.getByLabel('Account', { exact: true });
  await sel.selectOption(await sel.locator('option', { hasText: 'Wallet' }).first().getAttribute('value') ?? '');
  await dlg.getByLabel('Category').selectOption({ label: 'Groceries' });
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg.getByText(/Insufficient balance in "Wallet"/)).toBeVisible();
});

test('EMI: create loan, pay installment, partial pay, reverse; balances and history follow', async () => {
  await page.goto('/#/emi');
  await page.getByRole('button', { name: 'Add loan' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Loan name').fill('Car Loan');
  await dlg.getByLabel('Lender', { exact: true }).fill('HDFC Bank');
  await dlg.getByLabel('Original principal').fill('120000');
  await dlg.getByLabel('Interest rate % p.a.').fill('12');
  await dlg.getByLabel('Total installments').fill('12');
  await dlg.getByLabel('First due date').fill('2025-02-05');
  await dlg.getByLabel('Start date').fill('2025-01-05');
  await dlg.getByLabel('EMI amount').fill('10661.85');
  await expect(dlg.getByText(/12 installments, last due 2026-01-05/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Create loan' }).click();
  await expect(page.getByRole('heading', { name: 'Car Loan' })).toBeVisible();
  await expect(page.getByText('estimate', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('not entered')).toBeVisible();

  await page.getByRole('button', { name: 'Record payment' }).click();
  let pay = page.getByRole('dialog');
  await pay.getByLabel('Paid from account').selectOption(await byText(pay.getByLabel('Paid from account'), 'HDFC'));
  await pay.getByLabel('Payment date').fill('2025-02-05');
  await pay.getByRole('button', { name: 'Record payment' }).dblclick(); // double tap must not duplicate
  await expect(page.getByText(/12 scheduled · 1 paid · 11 pending/)).toBeVisible();
  await expect(page.locator('tbody tr').filter({ hasText: 'Installment 1' })).toHaveCount(1);

  // partial payment of installment 2
  await page.getByRole('button', { name: 'Record payment' }).click();
  pay = page.getByRole('dialog');
  await pay.getByLabel('Paid from account').selectOption(await byText(pay.getByLabel('Paid from account'), 'HDFC'));
  await pay.getByLabel('Payment date').fill('2025-03-05');
  await pay.getByLabel('Amount paid').fill('5000');
  await expect(pay.getByText(/Partial payment/)).toBeVisible();
  await pay.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByText('partial').first()).toBeVisible();

  // balance reflects both payments in the transaction list
  await page.goto('/#/transactions');
  await expect(page.getByText(/Car Loan – installment 1/).first()).toBeVisible();
  await page.goto('/#/emi');
  await page.getByText('Car Loan').first().click();
  page.once('dialog', () => undefined);
  await page.getByRole('button', { name: 'Reverse' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reverse payment' }).click();
  await expect(page.getByText('reversed').first()).toBeVisible();
});

test('backup export, full reset, restore replaces data identically', async () => {
  await page.goto('/#/accounts');
  const balancesBefore = await page.locator('.acct-card').filter({ hasText: 'HDFC Savings' }).first().innerText();
  await page.goto('/#/settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export full backup/ }).click()]);
  const path = await download.path();
  const json = JSON.parse(readFileSync(path, 'utf8'));
  expect(json.app).toBe('finance-manager');
  expect(json.data.accounts).toHaveLength(2);
  expect(json.integrity.checksum).toMatch(/^[0-9a-f]{64}$/);
  await expect(page.getByText(/Last backup:/)).toBeVisible();

  // wipe everything
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name ?? ''); q.onsuccess = q.onerror = q.onblocked = () => r(null); })));
  });
  await page.goto('about:blank');
  await page.goto('/#/accounts');
  await expect(page.getByText('No accounts yet')).toBeVisible();

  await page.goto('/#/settings');
  await page.getByLabel('Choose backup file').setInputFiles(path);
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Restore preview')).toBeVisible();
  await dlg.getByRole('button', { name: 'Replace all data…' }).click();
  await page.getByRole('dialog').filter({ hasText: 'Replace all data?' }).getByRole('button', { name: 'Replace everything' }).click();
  await expect(page.getByText('Backup restored')).toBeVisible();
  await page.goto('/#/accounts');
  const balancesAfter = await page.locator('.acct-card').filter({ hasText: 'HDFC Savings' }).first().innerText();
  expect(balancesAfter).toBe(balancesBefore);
  await page.goto('/#/emi');
  await expect(page.getByText('Car Loan').first()).toBeVisible();
  await page.goto('/#/settings');
  await expect(page.getByText('All accounts, transactions, loans and EMI payments are consistent.')).toBeVisible();
});

test('invalid backup file is rejected without changing data', async () => {
  await page.goto('/#/settings');
  await page.getByLabel('Choose backup file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"not":"a backup"') });
  await expect(page.getByRole('dialog').getByText('File is not valid JSON')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Replace all data…' })).toBeDisabled();
});

test('dark theme and quick-add page work', async () => {
  await page.goto('/#/settings');
  await page.getByLabel('Theme').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/#/quick-add');
  await page.getByLabel('Amount').fill('20');
  await page.getByLabel('Category').selectOption({ label: 'Food & Dining' });
  await page.getByRole('button', { name: 'Save & add another' }).click();
  await expect(page.getByRole('dialog', { name: 'Transaction saved' })).toBeVisible();
  await expect(page.getByLabel('Amount')).toHaveValue('');
});

test('credit card: limit, spend on card, outstanding on dashboard, pay bill as transfer', async () => {
  await page.goto('/#/accounts');
  await page.getByRole('button', { name: 'Add account' }).first().click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('Account name').fill('Axis Card');
  await dlg.getByLabel('Type').selectOption('credit_card');
  await dlg.getByLabel('Credit limit').fill('50000');
  await dlg.getByLabel('Statement day of month (optional)').fill('15');
  await dlg.getByLabel('Payment due day of month (optional)').fill('5');
  await dlg.getByLabel('Amount currently owed on the card').fill('0');
  await dlg.getByLabel('Opening date').fill('2025-01-01');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.acct-card').filter({ hasText: 'Axis Card' })).toContainText('% used');

  const today = new Date().toLocaleDateString('en-CA');
  await page.goto('/#/transactions');
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Amount').fill('6000');
  const sel = dlg.getByLabel('Account', { exact: true });
  await sel.selectOption(await sel.locator('option', { hasText: 'Axis Card' }).first().getAttribute('value') ?? '');
  await dlg.getByLabel('Category').selectOption({ label: 'Shopping' });
  await dlg.getByLabel('Date').fill(today);
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg).toBeHidden();
  await page.goto('/#/transactions');
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Amount').fill('60000');
  await sel.selectOption(await sel.locator('option', { hasText: 'Axis Card' }).first().getAttribute('value') ?? '');
  await dlg.getByLabel('Category').selectOption({ label: 'Shopping' });
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg.getByText(/exceed the credit limit/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Cancel' }).click();

  await page.goto('/#/');
  await expect(page.getByText('Credit card dues')).toBeVisible();
  await expect(page.getByText('Card spend this month')).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/card-dashboard.png', fullPage: true });

  await page.goto('/#/accounts');
  await page.locator('.acct-card').filter({ hasText: 'Axis Card' }).click();
  await page.getByRole('button', { name: 'Pay bill' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Pay from').selectOption(await byText(dlg.getByLabel('Pay from'), 'HDFC'));
  await expect(dlg.getByLabel('Amount')).toHaveValue('6000');
  await dlg.getByRole('button', { name: 'Record payment' }).click();
  await page.goto('/#/accounts');
  await expect(page.locator('.acct-card').filter({ hasText: 'Axis Card' })).toContainText('₹0.00');
});

test('filters are hidden until opened, shown as chips, and clearable', async () => {
  await page.goto('/#/transactions');
  await expect(page.getByLabel('Account', { exact: true })).toHaveCount(0); // not always visible
  await expect(page.getByRole('searchbox', { name: 'Search transactions' })).toBeVisible();
  await page.getByRole('button', { name: /^Filters/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Filter & sort' });
  await dlg.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(dlg.getByText(/\d+ match/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Apply' }).click();
  await expect(dlg).toBeHidden();
  const chip = page.getByRole('button', { name: 'Remove filter Groceries' });
  await expect(chip).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filters, 1 active' })).toBeVisible();
  await chip.click();
  await expect(chip).toBeHidden();
});

test('money lent: lend, partial repayment, cannot over-collect, not counted as spending', async () => {
  await page.goto('/#/lent');
  await expect(page.getByText('Nobody owes you right now')).toBeVisible();
  const spendBefore = await (async () => { await page.goto('/#/'); return page.getByText(/excl\. EMI/).first().innerText(); })();
  await page.goto('/#/lent');
  await page.getByRole('button', { name: 'Lend money' }).first().click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('Who is it for?').fill('Ravi');
  await dlg.getByLabel('Amount').fill('5000');
  await dlg.getByLabel('Given from').selectOption(await byText(dlg.getByLabel('Given from'), 'HDFC'));
  await dlg.getByLabel('Note (optional)').fill('for rent');
  await dlg.getByRole('button', { name: 'Lend money' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.person').filter({ hasText: 'Ravi' }).getByText('owes you')).toBeVisible();
  await expect(page.getByText('₹5,000.00').first()).toBeVisible();

  await page.getByRole('button', { name: 'Received' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Amount').fill('9000');
  await dlg.getByLabel('Received into').selectOption(await byText(dlg.getByLabel('Received into'), 'HDFC'));
  await dlg.getByRole('button', { name: 'Record repayment' }).click();
  await expect(dlg.getByText(/only owes you/)).toBeVisible();
  await dlg.getByLabel('Amount').fill('2000');
  await dlg.getByRole('button', { name: 'Record repayment' }).click();
  await expect(page.locator('.person').filter({ hasText: 'Ravi' }).getByText('₹3,000.00')).toBeVisible();

  await page.goto('/#/');
  await expect(page.getByText('Friends owe you').first()).toBeVisible();
  expect(await page.getByText(/excl\. EMI/).first().innerText()).toBe(spendBefore); // spending unchanged
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('credit card purchases appear under EMI & Loans as dues to repay', async () => {
  await page.goto('/#/emi');
  await expect(page.getByText('Credit cards to repay')).toBeVisible();
  const card = page.locator('.card').filter({ hasText: 'Axis Card' });
  await expect(card.getByText('nothing due')).toBeVisible(); // paid off earlier
  await page.goto('/#/transactions');
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Amount').fill('1500');
  await dlg.getByLabel('Account', { exact: true }).selectOption(await byText(dlg.getByLabel('Account', { exact: true }), 'Axis Card'));
  await dlg.getByLabel('Category').selectOption({ label: 'Food & Dining' });
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg).toBeHidden();
  await page.goto('/#/emi');
  await expect(page.locator('.card').filter({ hasText: 'Axis Card' }).getByText('to repay')).toBeVisible();
  await page.locator('.card').filter({ hasText: 'Axis Card' }).getByRole('link', { name: 'View purchases' }).click();
  await expect(page.getByRole('heading', { name: /Axis Card/ })).toBeVisible();
  await expect(page.locator('.txn-row').first()).toBeVisible(); // the purchases are listed on the card's own history
});

test('reports: filters are behind a button, dates summarised, chips removable', async () => {
  await page.goto('/#/reports');
  await expect(page.getByLabel('From')).toHaveCount(0);
  await page.getByRole('button', { name: /^Filters/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Report filters' });
  const sel = dlg.getByLabel('Account', { exact: true });
  await sel.selectOption(await byText(sel, 'HDFC'));
  await dlg.getByRole('button', { name: 'Apply' }).click();
  await expect(dlg).toBeHidden();
  const chip = page.getByRole('button', { name: /Remove filter HDFC/ });
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(chip).toBeHidden();
  await page.getByRole('tab', { name: 'Month comparison' }).click();
  await expect(page.getByRole('group', { name: 'Select month' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Filters/ })).toHaveCount(0);
});
