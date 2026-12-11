# Manual test checklist

Run in both a desktop browser (`npm run dev`) and the Android app.

**First launch**
- [ ] Empty dashboard shows the welcome card; no errors.
- [ ] Add Cash and a bank account with opening balances; balances shown correctly.

**Transactions**
- [ ] Add expense from cash → only cash balance drops; from bank → only bank drops.
- [ ] Income adds; transfer moves money, dashboard income/spending unchanged.
- [ ] Amount 0, `1.234`, bad date, overdraft → clear inline errors; nothing saved.
- [ ] Same expense twice → "Possible duplicate" prompt. Double-tap Save → one record.
- [ ] Edit amount/account → balances recalc. Delete → Undo restores.
- [ ] Refund an expense → category spending drops; refund cannot exceed original.
- [ ] Search, month/date/category/account/type filters, sort, pagination; CSV export opens in a spreadsheet.
- [ ] Attach a receipt (≤1.5 MB image/PDF); oversize is rejected.

**Credit card**
- [ ] Add a card (limit, statement/due day, amount owed). Tile shows owed, limit, available credit, next statement/due.
- [ ] Card purchase → owed rises, counted in spending and "Card spend this month"; exceeding the limit is refused.
- [ ] Pay bill → transfer; spending unchanged; owed drops; "Available balance" never included card debt.

**Money lent**
- [ ] Lend to a friend from savings → account drops, "Friends owe you" rises, spending/income unchanged.
- [ ] Received (partial and full); over-collecting is refused; history/delete work. Layout stays clean at phone width.

**Filters**
- [ ] Transactions shows only a search box + Filters button; the sheet opens on tap, chips appear, each chip removes its filter.

**EMI**
- [ ] Create a reducing-balance loan; summary line shows installments and total interest. Try inconsistent EMI → error.
- [ ] Record payment → expense appears (category EMI Payments), account balance drops, paid/pending and next due update.
- [ ] Partial payment → installment "partial"; completing it → paid. Overpay is refused; Extra principal shortens the schedule.
- [ ] Edit payment (date/account/amount) and Reverse → balances, counts and history follow; reversed row kept.
- [ ] Enter lender-confirmed balance → shown separately from the estimate.
- [ ] Overdue/upcoming items on dashboard; loan completes after the last installment.

**Budgets & reports**
- [ ] Total and category budgets show progress, warning ≥80%, "Over budget" beyond 100%.
- [ ] Every report renders on mobile and desktop; each exports CSV; month/year boundaries correct.

**Backup**
- [ ] Export backup → "Last backup" updates. Wipe data (Clear site data / uninstall) → restore → all records and balances identical.
- [ ] Corrupt/edited/newer-version file is rejected or warned; nothing changes. Merge keeps existing records.
- [ ] CSV import: map columns, see row errors/duplicates, import valid rows.

**Android only**
- [ ] Allow notifications (Android 13+ prompt). Enable quick-add notification → swipe it away: it returns immediately; reboot: it returns; tap opens quick entry (app closed, background, locked). Switch it off in Settings: it disappears for good.
- [ ] Set a reminder time ~2 min ahead for a loan due tomorrow (lead 1 day) → notification arrives; tap opens the loan.
- [ ] Edit a due date / pay the installment → old reminder no longer fires. Reboot → reminders still fire.
- [ ] App lock with device credential; background >1 min → locks.
- [ ] Export backup opens the share sheet and can be saved to Files/Drive; import picks it back.

**Banking-style accounts and history (PP-03 / PP-04)** — details in docs/PP-03_PP-04_ACCOUNTS_AND_HISTORY.md
- [ ] Dashboard account cards are tappable and open `/accounts/<id>`; "View all accounts" opens the list; credit card shows outstanding and is not counted in available balance.
- [ ] Account screen: opening/current balance, total received/sent, this-month summary, quick add, transfer, statement, reconcile, edit.
- [ ] History starts at the opening date (not just this month), grouped by day, +/− signs, running balance on every row; loads more on scroll.
- [ ] Backdate a transaction → later running balances change; apply a filter → balances shown do NOT change.
- [ ] Filter sheet: every date preset, multi-select account/type/category, merchant, payment method, amount range, tags, receipt, status; Apply, Reset all, chips removable; count + in/out totals; empty state.
- [ ] Open a transaction and go back → filters kept. Search finds merchant, note, amount, category, account, tag, reference.
- [ ] Details sheet: balance before/after, linked loan/refund info; EMI and lent rows have no Edit/Delete; Reverse a transfer; receipt shows only when tapped.
- [ ] Statement: All / month / year / custom → CSV and PDF; opening + credits − debits = closing; "not an official bank statement" present.
- [ ] Phone preview at 320, 360, 393 and 412 px: no horizontal scrolling, touch targets comfortable, light and dark themes.

