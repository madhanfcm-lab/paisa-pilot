import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { accountBalances } from '../src/domain/ledger';
import { MemoryDatabase } from '../src/storage/memory';
import { readDataset } from '../src/storage/dataset';
import { createAccount } from '../src/services/ledgerService';

function setup(db = new MemoryDatabase()) {
  window.location.hash = '#/';
  const user = userEvent.setup();
  render(<App db={db} />);
  return { db, user };
}

describe('first launch and core flows', () => {
  it('shows the welcome empty state with no data', async () => {
    setup();
    expect(await screen.findByText(/set up your first account/i)).toBeInTheDocument();
  });

  it('creates an account through the form, validates input, and shows its balance', async () => {
    const { db, user } = setup();
    await screen.findByText(/set up your first account/i);
    await user.click(screen.getByRole('link', { name: 'Add an account' }));
    await user.click((await screen.findAllByRole('button', { name: 'Add account' }))[0]!);
    const dlg = await screen.findByRole('dialog');
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    expect(await within(dlg).findByText('Name is required')).toBeInTheDocument();
    await user.type(within(dlg).getByLabelText('Account name'), 'Wallet');
    await user.selectOptions(within(dlg).getByLabelText('Type'), 'cash');
    await user.clear(within(dlg).getByLabelText('Opening balance'));
    await user.type(within(dlg).getByLabelText('Opening balance'), '1234.5');
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await readDataset(db)).accounts).toHaveLength(1));
    // amounts render the paise in a smaller span, so match on the amount element's full text
    expect((await screen.findAllByText((_, el) => el?.classList.contains('money') === true && el.textContent === '₹1,234.50')).length).toBeGreaterThan(0);
  });

  it('records an expense from the quick-add form and updates the balance; rejects bad amounts', async () => {
    const db = new MemoryDatabase();
    const { ensureSeed } = await import('../src/storage/dataset');
    await ensureSeed(db);
    await createAccount(db, { name: 'Wallet', type: 'cash', openingBalance: 100000, openingDate: '2025-01-01', allowOverdraft: false, notes: '' });
    window.location.hash = '#/quick-add';
    const user = userEvent.setup();
    render(<App db={db} />);
    const amount = await screen.findByLabelText('Amount');
    await user.click(screen.getByRole('button', { name: 'Save & add another' }));
    expect(await screen.findByText(/Enter an amount greater than zero/)).toBeInTheDocument();
    await user.type(amount, '12.345');
    await user.click(screen.getByRole('button', { name: 'Save & add another' }));
    expect(await screen.findByText(/Enter an amount greater than zero/)).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, '250');
    await user.selectOptions(screen.getByLabelText('Category'), 'Transport');
    await user.click(screen.getByRole('button', { name: 'Save & add another' }));
    await waitFor(async () => expect((await readDataset(db)).transactions).toHaveLength(1));
    const ds = await readDataset(db);
    expect(accountBalances(ds).get(ds.accounts[0]!.id)).toBe(75000);
    expect(await screen.findByRole('dialog', { name: 'Transaction saved' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add another' }));
    expect(screen.queryByRole('dialog', { name: 'Transaction saved' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveValue('');
  });

  it('applies the dark theme from preferences', async () => {
    const db = new MemoryDatabase();
    const { ensureSeed } = await import('../src/storage/dataset');
    await ensureSeed(db);
    const { setPrefs } = await import('./prefs');
    await setPrefs(db, { theme: 'dark' });
    setup(db);
    await screen.findByText(/set up your first account/i);
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
