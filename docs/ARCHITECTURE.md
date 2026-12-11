# Architecture

```
src/
  domain/      pure types, Zod schemas, money/date utils, ledger, loans, metrics, reports, reminders, integrity, csv
  storage/     Database interface + IndexedDB and in-memory adapters, dataset load/seed
  services/    transactional use-cases (ledgerService, emiService, backup, csvTransactions, migrations)
  platform/    Capacitor/browser adapters: runtime, files, notifications, lock
  ui/          React app: AppContext, Layout, components/, screens/
tests/         Vitest unit + component tests      e2e/  Playwright
```
Rules: `domain` imports nothing from UI/storage; services take a `Database` and do read → validate (domain) → write inside
one transaction; UI only calls services and renders derived data. The whole dataset is loaded into memory after each change
(personal-finance volumes), so every screen is a pure function of one snapshot.

Key decisions: integer paise; derived (not stored) balances and loan state; deterministic ids for idempotency
(`txn-<paymentId>`, `txn-<template>-<month>`); HashRouter (works in WebView and static hosting); Recharts with a single-hue magnitude
palette plus two validated categorical slots; no backend, analytics or network permission.

## Notifications
`platform/notifications.ts` + `domain/reminders.ts`. The plan is a pure function of data + clock; `syncEmiReminders` cancels our
previously scheduled notifications (ids ≥ 1000) and schedules the new plan. It runs on start, on resume and after every data/preference
change, so due-date edits, payments, timezone changes and DST are handled by re-planning with local wall-clock times.
Android: `@capacitor/local-notifications` for EMI/card reminders (OS alarms, inexact so no exact-alarm permission, restored after
reboot by the plugin; channel `emi-reminders`). The **quick-add notification is native code** (`android/app/src/main/java/app/localfinance/manager/`):
`QuickAddNotifier` posts an ongoing low-importance notification (channel `quick-add`) with a *delete intent*; `QuickAddReceiver`
re-posts it the moment it is swiped away and after reboot / app update; `QuickAddPlugin` is the JS switch. No foreground service and no polling,
so it can't drain the battery. It disappears only when switched off in Settings (or the channel is blocked in system settings). Taps open
`paisapilot://quick-add` (deep link) which routes to `/quick-add`, deferred until the app lock is released.
Browser: Notification API timers while the tab is open only; no persistent notification.
Reminders use inexact alarms (can drift a few minutes in Doze).
