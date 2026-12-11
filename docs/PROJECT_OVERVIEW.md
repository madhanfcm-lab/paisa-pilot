# Paisa Pilot — Project Document

Personal finance and EMI/loan tracker. Local-first: no backend, no account, no analytics, and the Android app requests no
INTERNET permission. All data lives on the device in IndexedDB.

| | |
|---|---|
| App name | Paisa Pilot |
| Android package / appId | `app.localfinance.manager` |
| Package name (npm) | `finance-manager` v1.0.0 (Android versionName 1.0, versionCode 1) |
| Platforms | Web (any modern browser) and Android (Capacitor 8 WebView), minSdk 24, compileSdk 36 |
| Language / UI | TypeScript, React 19, Vite 8 |
| Currency / locale | Indian rupee (₹), `en-IN` formatting; amounts stored as integer paise |

---

## 1. Purpose and scope

Track everyday money and borrowings in one place, privately:

- Accounts: cash, savings, current, credit card (limit, statement day, due day), other.
- Transactions: expense, income, transfer, refund, adjustment, lend, lend-return; with category, merchant, notes, tags, optional receipt.
- Credit cards: purchases count as spending; paying the bill is a transfer; outstanding, available credit and utilisation are shown.
- Money lent to friends: per-person outstanding balance, repayments, never counted as spending or income.
- Budgets: per month, total or per category.
- Loans / EMI: reducing-balance, flat, or manual lender schedule; payment recording, partial payments, extra-principal payments, reversals, lender-confirmed balances.
- Reports and dashboard: income, spending, net cash flow, category/merchant/month breakdowns, charts, CSV export.
- Backup/restore (JSON) and CSV import/export.
- Sample data: one-click demo accounts, transactions, loans, money lent and budgets for trying every screen (removable without touching real data).
- Android: EMI and card-due reminders, persistent quick-add notification, biometric/device-PIN or app PIN lock.

Out of scope by design: sync between devices, cloud storage, bank/SMS import, multi-currency, interest/fees outside a loan schedule.

---

## 2. Screens (routes)

Router: `HashRouter` (works in the Android WebView and on static hosting).

| Route | Screen | What it does |
|---|---|---|
| `/` | Dashboard | Balances, income/spending/net for the period, EMI paid, pending EMIs, friends-owe-you, card dues, charts |
| `/transactions` | Transactions | Search, filters (date, account, category, type), pagination, add/edit/delete/refund, CSV export |
| `/quick-add` | Quick add | Fast expense entry; target of the notification deep link |
| `/accounts` | Accounts | Create/edit/archive accounts, card bill payment, balances |
| `/emi`, `/emi/:id` | EMI & Loans / Loan detail | Loan list, credit-card dues, schedule, payments, prepayments, reversals, lender confirmations |
| `/lent` | Money lent | Lend, record repayments, per-person balances |
| `/budgets` | Budgets | Monthly total and per-category budgets, progress |
| `/reports` | Reports | Category, merchant, trend, EMI reports; export CSV |
| `/manage` | Categories & recurring | Manage categories and monthly recurring templates (apply per month) |
| `/settings` | Settings & backup | Theme, reminders, quick-add notification, app lock, backup/restore, CSV import, sample data, data health, about |
| `/more` | More | Mobile menu for the rest |

---

## 3. Architecture

```
src/
  domain/      pure logic: types, Zod schemas, money/dates, ledger, cards, loans, lent, metrics, reports, reminders, integrity, csv, categories
  storage/     Database interface; IndexedDB adapter (idb) and in-memory adapter; dataset load/seed
  services/    transactional use-cases: ledgerService, emiService, backup, csvTransactions, migrations, sampleData
  platform/    Capacitor/browser adapters: runtime, files (save/share), notifications, lock (PIN/biometrics), lockout (persistent PIN throttling)
  ui/          React app: App, AppContext, Layout, LockScreen, components/, screens/, styles.css
tests/         Vitest unit and component tests        e2e/   Playwright flows
android/       Capacitor Android project + native QuickAdd code
docs/          Architecture, financial rules, storage/backup, manual test checklist
```

Rules the code follows (see `docs/ARCHITECTURE.md`):

1. `domain` imports nothing from UI or storage.
2. A service takes a `Database` and does read → validate (domain/Zod) → write inside one transaction. Throwing rolls everything back.
3. The UI only calls services and renders derived data. After every change the whole dataset is reloaded into memory, so each screen is a pure function of one snapshot.
4. Balances and loan state are derived, never stored.
5. Deterministic ids give idempotency (`txn-<paymentId>`, `txn-<template>-<month>`), so a double tap cannot create duplicates.
6. `useAction` in `AppContext` ignores a second tap while an action is running.

### Technology stack

| Area | Library |
|---|---|
| UI | React 19, react-router-dom 7 (HashRouter), react-hook-form 7 + @hookform/resolvers |
| Validation | Zod 4 |
| Charts | Recharts 3 |
| Storage | IndexedDB through `idb` 8 |
| Native shell | Capacitor 8: app, filesystem, share, local-notifications, `@aparajita/capacitor-biometric-auth` 10 |
| Build / test | Vite 8, TypeScript ~6, Vitest 5 + Testing Library + fake-indexeddb, Playwright, ESLint 10 |

---

## 4. Data model

Seven IndexedDB object stores (key `id`) plus a `meta` store: `accounts`, `transactions` (indexes: `date`, `accountId`),
`categories`, `budgets`, `loans`, `emiPayments` (index: `loanId`), `templates`. `meta` holds preferences and recovery snapshots.

- **Account**: name, type, openingBalance, openingDate, allowOverdraft, creditLimit/statementDay/dueDay (cards), notes, archived.
- **Transaction**: type, amount (always > 0), date, time, accountId, toAccountId (transfer), direction (adjustment), counterparty (lend), categoryId, merchant, description, notes, tags, receipt (name, mime, base64 data URL), links to EMI payment, reversalOf, recurringTemplateId.
- **Category**: name, kind (expense/income), system flag, archived. Default categories are seeded; "EMI Payments" is `cat-emi-payments`.
- **Budget**: month `YYYY-MM`, optional categoryId (none = total), amount.
- **Loan**: name, lender, type (home, personal, vehicle, education, consumer, credit-card, other), model (reducing, flat, manual), principal, rate (basis points), EMI, frequency (weekly … yearly), dates, installment count, schedule rows, lender confirmations, cancelled/archived, reminder days.
- **EmiPayment**: loanId, kind (installment or prepayment), installment number, amount, date, accountId, linked transactionId, status (active/reversed).
- **RecurringTemplate**: name, amount, account, category, merchant, dayOfMonth, active. Applied per month with a deterministic id.
- **Preferences**: theme, default account, EMI reminders and time, quick-add notification, last backup, app lock (PIN salt + hash, or device auth).

Database versioning: `DB_VERSION` + ordered `IDB_MIGRATIONS`. Backup files carry `SCHEMA_VERSION` with their own migrations.

---

## 5. Financial rules (summary)

Full text: `docs/FINANCIAL_RULES.md`.

- Money is integer paise. Input allows at most 2 decimals. Interest uses BigInt rounding (half up).
- Dates are `YYYY-MM-DD` strings; calendar math is timezone-free. Reminder times use local wall-clock time.
- `balance = openingBalance + Σ effect(transaction)`. Expense −, income/refund +, adjustment ±, transfer moves between accounts.
- An account cannot go below zero unless overdraft is allowed. A card cannot go below `−creditLimit`. No transaction before an account's opening date.
- Card purchases are spending; the card bill payment is a transfer. Card debt is not subtracted from "Available balance" (cash + bank only).
- Lend / lend-return are neither spending nor income. A repayment cannot exceed what the person owes.
- Spending = expenses − refunds. Income excludes transfers, refunds and adjustments. EMI payments are expenses and also shown as "EMI paid".
- Loans: the stored schedule is contractual; state is derived from the schedule plus active payments. Four quantities are kept separate: scheduled installments, remaining contractual payments, estimated remaining principal (always labelled an estimate), and lender-confirmed balance.
- Installment payments go to the lowest unpaid installment and may be partial. Extra principal re-amortises reducing-balance loans (same EMI and rate, fewer installments). Reversing a payment is refused if it would make later payments inconsistent.

---

## 6. Storage, backup and import/export

- Every multi-record change is one IndexedDB transaction.
- **Backup (JSON)**: all data plus checksum (SHA-256 of canonical data), counts and schema version. The app-lock hash is never exported.
- **Restore**: validated first (size ≤ 50 MB, JSON, schema version, each record via Zod, duplicate ids, references, loan/payment consistency, counts, checksum), then a preview of new/identical/conflicting/duplicate records. *Replace* stores a recovery snapshot first (last 3 are kept and downloadable). *Merge* adds only missing records and refuses an inconsistent result.
- **CSV export**: filtered transactions and every report. Cells starting with `= + @` are prefixed with `'` to block spreadsheet formula injection.
- **CSV import**: column mapping, row-level validation with line numbers, duplicate detection, optional creation of missing categories, all-or-nothing write, overdraft check, 10 MB limit.
- **Integrity checks** (Settings → Data health) with a conservative repair that never deletes a transaction.

---

## 7. Android and platform features

- **Reminders** (`platform/notifications.ts`, `domain/reminders.ts`): the plan is a pure function of data and the clock. It is re-run on start, resume and every data or preference change; old notifications (ids ≥ 1000) are cancelled and the new plan scheduled. Inexact alarms (no exact-alarm permission); they can drift a few minutes in Doze. Channel `emi-reminders`.
- **Quick-add notification** (native, `android/app/src/main/java/app/localfinance/manager/`):
  - `QuickAddNotifier` posts an ongoing low-importance notification (channel `quick-add`) with a delete intent.
  - `QuickAddReceiver` re-posts it when swiped away and after reboot or app update.
  - `QuickAddPlugin` is the Capacitor bridge (`setEnabled`, `isEnabled`).
  - Tapping opens `paisapilot://quick-add`, which routes to `/quick-add` once the lock is released.
- **App lock** (`platform/lock.ts`, `platform/lockout.ts`, `ui/LockScreen.tsx`): 4–8 digit PIN (PBKDF2-SHA-256, 210,000 iterations, random salt, constant-time compare) or Android biometric / device credential. Locks after the app has been away for 1 minute. After 5 wrong PINs the wait is 5 s and doubles per further wrong PIN up to 5 minutes. The failure count and wait time are persisted in `localStorage` (not in the database, so restoring a backup cannot clear them), which means closing and reopening the app does not reset them. Clearing app data or changing the device clock still can. In a browser the PIN is only a screen lock; data is not encrypted.
- **Files** (`platform/files.ts`): browser download, or Android cache file plus the share sheet.
- Android auto-backup is disabled on purpose.

---

## 8. Testing the app in a browser (no APK needed)

The web build is the same React app as the APK, so the whole UI can be tried in a browser:

```bash
npm run dev      # http://localhost:5173 (uses the next free port if busy: read the printed address)
```
- **Phone view:** open `/phone.html` on the same dev server (e.g. `http://localhost:5173/phone.html`). It shows the app in a phone frame at 360×800, 390×844, 412×915 or 375×667, so the mobile layout (bottom tabs, round "+" button) is used. Dev server only; it is not part of the production build.
- **Phone preview URL parameters:** `phone.html?device=360x800&theme=dark&route=/accounts`. `device` is one of 320x640, 360x800, 393x852, 412x915, 390x844, 375x667; `theme` is `light` or `dark` (omit it to follow the app setting); `route` opens a screen. The frame draws its own status bar, notch and home indicator *outside* the app, so nothing can overlap app content.
- **Real phone, same Wi-Fi:** `npm run dev -- --host`, then open the printed Network address.
- **Sample data:** on the welcome screen click "Load sample data" (or Settings → Sample data). It creates 3 accounts (savings, cash, credit card), about 44 transactions over three months, a Netflix recurring template, 2 loans with due instalments paid, money lent to two people and budgets, all dated relative to today. Records have ids containing `sample-` and names ending "(sample)". Loading is refused if any account already exists. "Remove sample data" deletes only those records and refuses if you added your own transactions to a sample account.
- Browser data is per browser **and per address/port** (`localhost:5173` and `localhost:5174` do not share data), and is separate from the Android app. Use backup/restore to move data.
- Not available in a browser: persistent quick-add notification, EMI reminders when the tab is closed, biometric unlock, native share sheet.

---

## 9. Build, run and release

Requirements: Node ≥ 22, npm 11. For Android: JDK 21, Android SDK (platform 36, build-tools 36), Gradle 8.14.x (wrapper included; Gradle ≥ 9.6 is incompatible with Capacitor 8's Android Gradle Plugin).

```bash
npm install
npm run dev                    # http://localhost:5173
npm run build && npm run preview   # production build on :4173
npm run check                  # typecheck + lint + tests + build
npm run apk:debug              # build web, sync Capacitor, assemble debug APK, copy to apk/
npm run apk:release            # release APK (signed only if android/keystore.properties exists)
```

Release signing: copy `android/keystore.properties.example` to `android/keystore.properties`, create a keystore, then run `apk:release`. Keep the keystore safe: every future update must be signed with it.

---

## 10. Testing

- **Unit and component (Vitest, jsdom)**: 11 files, 100 tests, covering money/dates, ledger and cards, loans and EMI, lent money, services (including rollback), backup/restore, reports and reminders, UI, PIN lockout persistence and sample data (several "today" dates including month-end). Last run: all passing; `typecheck` and `lint` clean.
- **End-to-end (Playwright)**: `e2e/flows.spec.ts`, `mobile.spec.ts`, `visual.spec.ts`, desktop and mobile viewports.
- **Manual**: `docs/MANUAL_TEST_CHECKLIST.md`.

---

## 11. Known limitations

- Browser and Android installs do not sync; move data with a backup file. Clearing data or uninstalling destroys records that were not exported.
- Remaining loan principal is an estimate unless you enter a lender-confirmed balance. Fees and interest outside the schedule are not modelled.
- Browser notifications work only while a tab is open. The persistent quick-add notification is Android-only and can be dismissed on Android 14+.
- Backups are plain JSON and the browser PIN is not encryption.

---

## 12. Review notes and improvement backlog

From a code review on 2026-12-11 (checks, lint and tests were clean):

| Priority | Item |
|---|---|
| High | Put the project under version control (it currently has no git repository) and keep a private remote. |
| Done | PIN lockout persisted across restarts (`platform/lockout.ts`, 2026-12-11). |
| High | Offer passphrase-encrypted backups (AES-GCM, PBKDF2 key). |
| Medium | Receipts are stored as base64 inside transaction records (up to 1.5 MB each) and the whole dataset is held in memory; move receipts to a separate store loaded on demand. |
| Low | Memoise balance computation or load only the visible period if the data grows large. |

Feature ideas: savings goals; budget-threshold notifications (80% / 100%); automatic creation of recurring templates each month (today a template is applied manually per month); home-screen quick-add widget; net-worth-over-time and yearly reports; optional encrypted backup to a folder you choose; Hindi UI.

---

## 12a. Banking-style accounts and history (PP-03 / PP-04)

Account cards open a dedicated account screen (`/accounts/:id`) with a full running-balance history, a filter bottom sheet,
search, a transaction details sheet, reconciliation, a credit-card panel and CSV/PDF statements. The engine is
`src/domain/history.ts` (ledger, query), `domain/statement.ts` and `domain/cards.ts` (`cardSummary`); the UI is in
`src/ui/history/`. Full requirements, task IDs, dependencies, acceptance criteria, tests and open follow-ups are in
[PP-03_PP-04_ACCOUNTS_AND_HISTORY.md](PP-03_PP-04_ACCOUNTS_AND_HISTORY.md). Phone preview: `phone.html?device=320x640` (also 360x800, 393x852, 412x915).

## 12b. Design system (UI/UX redesign, 2026-12-11)

All styling lives in `src/ui/styles.css` (tokens at the top). Rules of the system:
- **Tokens:** spacing 4/8/12/16/20/24/32 (`--s1..--s8`), radii 10/14/18/26, teal accent, green = money in, orange-red = money out, indigo hero gradient, teal credit-card gradient; light and dark share the same token names.
- **Amounts:** always through `Money` (rupees large, paise smaller and quieter, tabular numerals). Credit shows `+`, debit `−`; card debt is "Owed", never cash.
- **Icons:** `CatIcon` gives every category, transfer, refund, EMI, lend and card-bill its own icon and tint, so rows are never a wall of identical glyphs.
- **Layout:** one grouped card per day (`.day-card`), rows min 68px, merchant first, category and method second, amount right-aligned with the running balance beneath. Labels use a two-column `.kv`/`.info` grid and never break inside words.
- **Sheets:** grabber, fixed header, scrolling body, sticky footer, `max-height` below the safe area; the sheet itself takes focus so the keyboard does not pop up. Viewport uses `interactive-widget=resizes-content`.
- **Navigation:** bottom bar with Home, Activity, a raised centre "+" (quick add), Accounts, More. There is no floating button, so nothing covers amounts; pages reserve bottom padding for the bar.
- **Dashboard order:** balance hero (income, spent, net, spent excl. EMI) → quick actions → upcoming and alerts → accounts → loans and credit tiles → charts → budgets → recent transactions.
- **Screenshots:** `npx playwright test e2e/screenshots.spec.ts --project=shots` (needs a running server: `BASE_URL=http://localhost:5173` for the dev server) writes every key screen at 320/360/393/412 px in light and dark to `docs/screenshots/` with one contact sheet per screen (`sheet-*.png`).

---

## 13. Change log

- 2026-12-11: UI/UX redesign: design system, new dashboard, receipt-style transaction details, category icons, bottom-nav rebuild with no floating button, sheets, month pill, phone.html frame rewrite; Playwright account/transaction specs (incl. real CSV/PDF downloads) and component tests.
- 2026-12-11: banking-style accounts and history (PP-03/PP-04): account detail screen, running-balance history, filter sheet, details sheet, statements (CSV/PDF), card panel, payment method field.
- 2026-12-11: persistent PIN lockout; sample data (load/remove); narrow-phone fix for the dashboard summary (income/spent/net stack instead of breaking mid-number); phone preview page; this document.

---

## 14. Origin note

The source in this folder is the original project. A separate reverse-engineered reconstruction from `PaisaPilot-debug.apk` exists in
`~/Downloads/song/ai/paisa-pilot`; it is only a reference and is not needed now that this source is available.
