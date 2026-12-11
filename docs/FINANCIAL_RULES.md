# Financial rules

All money is **integer paise**. Parsing (`parseRupees`) rejects more than 2 decimals; interest uses BigInt
`mulDivRound` (round half up). Dates are `YYYY-MM-DD` strings; calendar math is pure (no timezones).

## Account balance
`balance = openingBalance + Σ effect(transaction)` — computed, never stored (`domain/ledger.ts`).

| type | effect |
|---|---|
| expense | −amount on `accountId` |
| income, refund | +amount on `accountId` |
| adjustment | ±amount on `accountId` (`direction`) |
| transfer | −amount on `accountId`, +amount on `toAccountId` |

A change may not push an account below zero unless that account has *allow overdraft*. Transactions cannot be dated
before the account's opening date. Opening balance is counted once; corrections are adjustment transactions.

## Credit cards
A credit card is an account of type `credit_card` with a credit limit and optional statement/due day. Its balance is
**negative while you owe money** (`outstanding = −balance`), so purchases lower it, refunds raise it, and the same
`accountBalance` rule applies. A purchase may not take the balance below `−creditLimit`.
- **Purchases are spending** at purchase time (card spend is also shown separately on the dashboard).
- **Paying the bill is a transfer** (bank/cash → card, "Pay bill" on the account), never an expense, so nothing is counted twice.
  Overpaying leaves the card in credit.
- **Card debt is not deducted from "Available balance"**, which is cash + bank only. Outstanding, available credit
  (`limit − outstanding`) and utilisation are shown on their own.
- Card interest/fees: record as expenses on the card. EMI conversions on a card: create a loan (type "credit-card").

## Money lent to friends
`lend` takes money out of a cash/bank account and `lend_return` brings it back. Both are **neither spending nor income**: the
money moves between your account and a receivable ("someone owes me"), tracked per person (name matched ignoring case and extra
spaces). A repayment cannot exceed what that person still owes; deleting a loan that already has repayments is refused.
"Friends owe you" on the dashboard = Σ lent − Σ received. These entries appear in the transaction list but are managed
from the **Money lent** screen.

## Credit card dues in EMI & Loans
Every card purchase automatically raises the card's outstanding amount, which the **EMI & Loans** page lists under "Credit cards
to repay" (owed, limit used, statement/due dates, Pay bill, View purchases). A reminder is scheduled the day before the due day while
anything is owed.

## Dashboard / report metrics (`domain/metrics.ts`)
- **Income** = Σ income. Transfers, refunds, adjustments are *not* income.
- **Spending** = Σ expense − Σ refund (net). Transfers and adjustments are *not* spending.
- **EMI payments** are expenses (cash left an account) and are included in spending; also shown separately as "EMI paid".
- **Spending excl. EMI** = spending − EMI paid; the dashboard shows both next to each other.
- **Pending EMIs** = installments not fully paid across active loans; **pending contractual** = Σ their unpaid amounts (includes future interest, not a principal balance).
- **Net cash flow** = income − spending.
- **Loan balances are a liability stock** and are never mixed into spending.
- Σ(account balances) = Σ openings + income − spending ± adjustments (transfers net to zero) — covered by a test.

## Loans
Each loan stores its contractual **schedule** (rows: due date, amount, principal, interest/fees). Everything else is
**derived from the schedule plus active payment records** (`computeLoanState`), so edits/reversals cannot drift.

Models: *reducing* (EMI + rate generate the schedule; last installment absorbs rounding), *flat* (every installment =
EMI), *manual* (you enter the lender's schedule; principal column must sum to the principal).

Four distinct quantities are shown, never conflated:
1. **Scheduled installments** – rows in the schedule.
2. **Remaining contractual payments** – Σ unpaid remaining installment amounts (includes future interest).
3. **Estimated remaining principal** – principal − principal portions of payments − extra principal. Always labelled *estimate*.
4. **Lender-confirmed balance** – entered by you with a date; shown separately, never used in calculations.

Payments: an installment payment targets the lowest unpaid installment, may be partial, and may not exceed what is due.
Paying more is only possible through *Extra principal payment*, which reduces principal; for reducing-balance loans the
remaining schedule is re-amortised (same EMI and rate, fewer installments). For flat/manual loans the schedule is kept
and the loan completes when principal reaches zero. Interest/fees beyond the schedule are not modelled — put them in the
manual schedule's interest column or use the lender-confirmed balance.

Recording a payment writes the payment record **and** its linked expense in one storage transaction. Payment ids are
generated once per dialog, so a double tap cannot create two. Reversal removes the linked expense, marks the payment
`reversed` (kept for history) and is refused if it would make later payments inconsistent.
