import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { MemoryDatabase } from '../src/storage/memory';
import { ensureSeed, readDataset } from '../src/storage/dataset';
import { accountBalances } from '../src/domain/ledger';
import { loadSampleData } from '../src/services/sampleData';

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
const cashBalance = async (db: MemoryDatabase) => accountBalances(await readDataset(db)).get('sample-acc-cash') ?? 0;

describe('cash in hand', () => {
  it('dashboard shows Cash in hand as its own card, with quick actions, and opens the cash account', async () => {
    const { user } = await setup('/');
    const card = await screen.findByRole('region', { name: 'Cash in hand' });
    expect(within(card).getByText(/Received/)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Cash expense' })).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Cash income' })).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Count cash' })).toBeInTheDocument();
    await user.click(within(card).getByRole('link', { name: /Open cash account/ }));
    expect(await screen.findByRole('heading', { name: /Cash in hand/ })).toBeInTheDocument();
    expect(screen.getByText('Available cash')).toBeInTheDocument();
    expect(screen.getByText('Cash received')).toBeInTheDocument();
    expect(screen.getByText('Cash spent')).toBeInTheDocument();
    const actions = screen.getByRole('group', { name: 'Account actions' });
    expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cash in', 'Cash out', 'Transfer', 'Count', 'Statement']);
  });

  it('counting cash adds up notes and coins live and compares with the recorded balance', async () => {
    const { user } = await setup('/accounts/sample-acc-cash');
    await user.click(await screen.findByRole('button', { name: 'Count cash' }));
    const dlg = await screen.findByRole('dialog', { name: /Count cash/ });
    await user.type(within(dlg).getByLabelText('Number of ₹500 notes'), '3');
    await user.type(within(dlg).getByLabelText('Number of ₹100 notes'), '2');
    await user.type(within(dlg).getByLabelText('Number of ₹5 coins'), '4');
    expect(within(dlg).getByText('₹1,500.00')).toBeInTheDocument(); // 3 x 500
    const summary = dlg.querySelector('.recon-sum')!;
    expect(within(summary as HTMLElement).getByText('₹1,720.00')).toBeInTheDocument(); // counted total
    expect(within(summary as HTMLElement).getByText(/Cash short by|Cash extra by/)).toBeInTheDocument();
    await user.type(within(dlg).getByLabelText('Number of ₹1 coins'), '1.5');
    expect(await within(dlg).findByText(/whole numbers only/)).toBeInTheDocument();
    expect(within(dlg).getByRole('button', { name: 'Record adjustment' })).toBeDisabled();
  });

  it('an adjustment needs a reason and a confirmation; declining records nothing', async () => {
    const { db, user } = await setup('/accounts/sample-acc-cash');
    const before = await cashBalance(db);
    await user.click(await screen.findByRole('button', { name: 'Count cash' }));
    const dlg = await screen.findByRole('dialog', { name: /Count cash/ });
    await user.type(within(dlg).getByLabelText('Number of ₹500 notes'), '1');
    const record = within(dlg).getByRole('button', { name: 'Record adjustment' });
    expect(record).toBeDisabled(); // no reason yet
    await user.click(within(dlg).getByRole('button', { name: 'Lost or misplaced' }));
    expect(record).toBeEnabled();
    await user.click(record);
    const confirmDlg = (await screen.findAllByRole('dialog')).at(-1)!;
    expect(within(confirmDlg).getByText(/Reason: Lost or misplaced/)).toBeInTheDocument();
    await user.click(within(confirmDlg).getByRole('button', { name: 'Cancel' }));
    expect(await cashBalance(db)).toBe(before);
    // now accept it
    await user.click(within(dlg).getByRole('button', { name: 'Record adjustment' }));
    const confirmDlg2 = (await screen.findAllByRole('dialog')).at(-1)!;
    await user.click(within(confirmDlg2).getByRole('button', { name: 'Record adjustment' }));
    await waitFor(async () => expect(await cashBalance(db)).toBe(50000));
    const ds = await readDataset(db);
    const adj = ds.transactions.find((t) => t.tags.includes('cash-count'))!;
    expect(adj.type).toBe('adjustment');
    expect(adj.description).toContain('Lost or misplaced');
    expect(adj.notes).toContain('1 × ₹500 note');
  });

  it('a matching count offers no adjustment', async () => {
    const { db, user } = await setup('/accounts/sample-acc-cash');
    const bal = await cashBalance(db);
    await user.click(await screen.findByRole('button', { name: 'Count cash' }));
    const dlg = await screen.findByRole('dialog', { name: /Count cash/ });
    await user.click(within(dlg).getByRole('button', { name: 'Enter total' }));
    await user.type(within(dlg).getByLabelText('Cash you have'), String(bal / 100));
    expect(await within(dlg).findByText('Matches')).toBeInTheDocument();
    expect(within(dlg).getByRole('button', { name: 'Record adjustment' })).toBeDisabled();
  });

  it('ATM withdrawal and cash deposit are offered as transfers between your own accounts', async () => {
    const { user } = await setup('/accounts/sample-acc-cash');
    await user.click(await screen.findByRole('button', { name: 'Transfer' }));
    const dlg = await screen.findByRole('dialog', { name: 'Transfer' });
    const purpose = within(dlg).getByRole('group', { name: 'Transfer purpose' });
    expect(within(purpose).getAllByRole('button').map((b) => b.textContent)).toEqual(['ATM', 'Deposit', 'Other']);
    expect(within(dlg).getByText(/not income or spending/)).toBeInTheDocument();
    expect(within(dlg).getByLabelText('To account')).toHaveValue('sample-acc-cash');
    await user.click(within(purpose).getByRole('button', { name: 'Cash deposit' }));
    expect(within(dlg).getByLabelText('To account')).not.toHaveValue('sample-acc-cash');
  });
});

describe('account types', () => {
  it('a digital wallet can be created and appears as its own type', async () => {
    const { db, user } = await setup('/accounts');
    await user.click((await screen.findAllByRole('button', { name: 'Add account' }))[0]!);
    const dlg = await screen.findByRole('dialog');
    await user.type(within(dlg).getByLabelText('Account name'), 'Paytm wallet');
    await user.selectOptions(within(dlg).getByLabelText('Type'), 'wallet');
    await user.clear(within(dlg).getByLabelText('Opening balance'));
    await user.type(within(dlg).getByLabelText('Opening balance'), '250');
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await readDataset(db)).accounts.some((a) => a.name === 'Paytm wallet' && a.type === 'wallet')).toBe(true));
    expect(await screen.findByText('Digital wallet')).toBeInTheDocument();
  });
});
