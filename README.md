# Paisa Pilot — personal finance & EMI tracker

Local-first React + TypeScript app (Vite) packaged for Android with Capacitor. No backend, account, analytics or network permission:
all data stays on the device (IndexedDB). Accounts (cash, bank, credit cards with limits and bill payment), income/expense/transfer/refund transactions, money lent to friends, budgets, reports, EMI/loan
schedules with payment tracking, JSON backup/restore, CSV import/export, Android reminders and quick-add notification, app lock.

## Requirements
Node ≥ 22 (tested 26.10), npm 11. For Android: JDK 21, Android SDK (platform 36 + build-tools 36), Gradle 8.14.x (wrapper included).

## Run in the browser
```bash
npm install
npm run dev            # http://localhost:5173
npm run build && npm run preview   # production build on :4173
```

## Checks
```bash
npm run typecheck && npm run lint
npm test               # Vitest unit + component tests
npx playwright install chromium && npm run test:e2e   # browser end-to-end (desktop + mobile viewport)
npm run check          # typecheck + lint + tests + build
```

## Android APK
```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21            # your JDK 21
export ANDROID_HOME=$HOME/Library/Android/sdk
sdkmanager --sdk_root=$ANDROID_HOME "platforms;android-36" "build-tools;36.0.0"
npm run apk:debug      # → android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```
Release: `cp android/keystore.properties.example android/keystore.properties`, create a keystore (command in that file), then
`npm run apk:release` → `android/app/build/outputs/apk/release/app-release.apk` (signed only if keystore.properties exists;
otherwise it is unsigned and cannot be installed). Keep the keystore safe — it is needed for every future update.
If the Gradle wrapper cannot download its distribution, install Gradle 8.14.x manually and run `gradle assembleDebug` in `android/`
(Gradle ≥ 9.6 is incompatible with the Android Gradle Plugin used by Capacitor 8).

## Docs
[Architecture](docs/ARCHITECTURE.md) · [Financial rules](docs/FINANCIAL_RULES.md) · [Storage, backup & limitations](docs/STORAGE_AND_BACKUP.md) · [Manual test checklist](docs/MANUAL_TEST_CHECKLIST.md)

## Important limitations
- Browser and Android data are separate installs and do not sync; use backup files to move data.
- Clearing data, uninstalling or losing the device/browser profile destroys un-exported records. Export backups regularly.
- Remaining loan principal is an **estimate** unless you enter a lender-confirmed balance. Fees/charges outside the schedule are not modelled.
- Browser notifications fire only while a tab is open; the persistent quick-add notification is Android-only (and dismissible on Android 14+).
- Browser PIN lock is not encryption.
