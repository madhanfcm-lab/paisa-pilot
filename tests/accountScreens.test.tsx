import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { App } from '../src/ui/App';
import { MemoryDatabase } from '../src/storage/memory';
import { ensureSeed } from '../src/storage/dataset';
import { loadSampleData } from '../src/services/sampleData';

const files = vi.hoisted(() => ({
  saveTextFile: vi.fn(async () => 'saved' as const),
  saveBinaryFile: vi.fn(async () => 'saved' as const),
}));
vi.mock('../src/platform/files', async (orig) => ({ ...(await orig<typeof import('../src/platform/files')>()), ...files }));

async function setup(route: string) {
  const db = new MemoryDatabase();
  await ensureSeed(db);
  await loadSampleData(db);
  window.location.hash = `#${route}`;
  sessionStorage.clear();
  const user = userEvent.setup();
  render(<App db={db} />);
  return { db, user };
}

describe('account and transaction screens', () => {
  beforeEach(() => { files.saveTextFile.mockClear(); files.saveBinaryFile.mockClear(); });

  it('dashboard: balance hero, quick actions, clickable accounts that open the account screen', async () => {
    const { user } = await setup('/');
    expect(await screen.findByText('Available balance')).toBeInTheDocument();
    const qa = screen.getByRole('navigation', { name: 'Quick actions' });
    expect(within(qa).getAllByRole('link').map((l) => l.textContent)).toEqual(['Expense', 'Income', 'Transfer', 'Loans']);
    await user.click(screen.getByRole('link', { name: /HDFC Savings.*Open account/ }));
    expect(await screen.findByRole('heading', { name: /HDFC Savings/ })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Account actions' })).toBeInTheDocument();
  });

  it('account history: grouped by day, running balance on every row, filters never change the balance', async () => {
    const { user } = await setup('/accounts/sample-acc-bank');
    await screen.findByRole('heading', { name: /HDFC Savings/ });
    const list = await screen.findByRole('list', { name: 'Transactions' });
    const rows = within(list).getAllByRole('button');
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.every((r) => /Balance ₹/.test(r.textContent ?? ''))).toBe(true);
    const firstBalance = /Balance (₹[\d,.]+)/.exec(rows[0]!.textContent ?? '')![1];
    // filter to expenses: the newest expense row keeps the real running balance of the account
    await user.click(screen.getByRole('button', { name: /^Filter/ }));
    const dlg = await screen.findByRole('dialog');
    await user.click(within(dlg).getByRole('button', { name: 'Income' }));
    await user.click(within(dlg).getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('button', { name: /Remove filter Income/ })).toBeInTheDocument();
    const filtered = within(screen.getByRole('list', { name: 'Transactions' })).getAllByRole('button');
    expect(filtered.length).toBeLessThan(rows.length);
    const salary = filtered.find((r) => /Acme/.test(r.textContent ?? ''))!;
    const original = rows.find((r) => /Acme/.test(r.textContent ?? ''))!;
    expect(/Balance (₹[\d,.]+)/.exec(salary.textContent ?? '')![1]).toBe(/Balance (₹[\d,.]+)/.exec(original.textContent ?? '')![1]);
    expect(firstBalance).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Remove filter Income/ }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Transactions' })).getAllByRole('button')).toHaveLength(rows.length));
  });

  it('search with no match shows a clear empty state and Reset restores the list', async () => {
    const { user } = await setup('/transactions');
    const search = await screen.findByRole('searchbox', { name: 'Search transactions' });
    await user.type(search, 'zzzznothing');
    expect(await screen.findByText('No matching transactions')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset all filters' }));
    expect(await screen.findByRole('list', { name: 'Transactions' })).toBeInTheDocument();
  });

  it('transaction details: receipt-style sections, no direct edit or delete for a linked EMI payment', async () => {
    const { user } = await setup('/accounts/sample-acc-bank');
    const emiRow = (await screen.findAllByRole('button', { name: /Open details/ })).find((b) => /EMI/.test(b.textContent ?? ''))!;
    await user.click(emiRow);
    const dlg = await screen.findByRole('dialog', { name: 'Transaction details' });
    for (const section of ['Details', 'Account', 'Balance']) expect(within(dlg).getByText(section)).toBeInTheDocument();
    expect(within(dlg).getByText('Before')).toBeInTheDocument();
    expect(within(dlg).getByText('After')).toBeInTheDocument();
    expect(within(dlg).getByText('Posted')).toBeInTheDocument();
    expect(within(dlg).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(dlg).queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(within(dlg).getByRole('link', { name: 'Open loan' })).toBeInTheDocument();
    // labels are never split into several lines
    for (const l of dlg.querySelectorAll('.info-l')) expect(l.textContent).not.toMatch(/\n/);
  });

  it('an ordinary expense offers Edit, Duplicate, Refund and Delete; closing the sheet returns to the list', async () => {
    const { user } = await setup('/accounts/sample-acc-bank');
    const row = (await screen.findAllByRole('button', { name: /Open details/ })).find((b) => /Landlord/.test(b.textContent ?? ''))!;
    await user.click(row);
    const dlg = await screen.findByRole('dialog', { name: 'Transaction details' });
    for (const a of ['Edit', 'Duplicate', 'Refund', 'Delete']) expect(within(dlg).getByRole('button', { name: a })).toBeInTheDocument();
    await user.click(within(dlg).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('statement dialog shows the period summary and exports a real CSV and a real PDF', async () => {
    const { user } = await setup('/accounts/sample-acc-bank');
    await user.click(await screen.findByRole('button', { name: 'Statement' }));
    const dlg = await screen.findByRole('dialog');
    await user.click(within(dlg).getByRole('button', { name: 'All' }));
    expect(within(dlg).getByText(/Opening balance/i)).toBeInTheDocument();
    expect(within(dlg).getByText(/not an official bank-issued statement/i)).toBeInTheDocument();
    await user.click(within(dlg).getByRole('button', { name: 'Download CSV' }));
    await waitFor(() => expect(files.saveTextFile).toHaveBeenCalled());
    const [csvName, csv, csvMime] = files.saveTextFile.mock.calls[0] as unknown as [string, string, string];
    expect(csvName).toMatch(/^statement-HDFC-Savings-sample-.*\.csv$/);
    expect(csvMime).toBe('text/csv');
    expect(csv).toContain('Date,Time,Description,Category,Reference,Credit,Debit,Balance');
    await user.click(within(dlg).getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(files.saveBinaryFile).toHaveBeenCalled());
    const [pdfName, bytes, pdfMime] = files.saveBinaryFile.mock.calls[0] as unknown as [string, Uint8Array, string];
    expect(pdfName).toMatch(/\.pdf$/);
    expect(pdfMime).toBe('application/pdf');
    expect(new TextDecoder('latin1').decode(bytes.slice(0, 8))).toBe('%PDF-1.4');
  });

  it('credit card account screen shows outstanding, available credit and never calls card debt cash', async () => {
    await setup('/accounts/sample-acc-card');
    const panel = await screen.findByRole('region', { name: 'Credit card summary' });
    for (const label of ['Outstanding', 'Available credit', 'Credit limit', 'Unbilled transactions']) expect(within(panel).getByText(label)).toBeInTheDocument();
    expect(within(panel).getByText(/never part of your available balance/i)).toBeInTheDocument();
  });

  it('bottom navigation has the five classic tabs, a floating quick-add button, and the active tab is marked', async () => {
    await setup('/transactions');
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(screen.getByRole('button', { name: 'Quick add transaction' })).toBeInTheDocument();
    for (const t of ['Home', 'Activity', 'EMI', 'Reports', 'More']) expect(within(nav).getByRole('link', { name: t })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Activity' })).toHaveClass('active');
  });
});
