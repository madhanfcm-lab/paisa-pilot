# Storage, backup and limitations

## Storage
- **IndexedDB** (`finance-manager` DB) via `idb`: one object store per record type (accounts, transactions, categories,
  budgets, loans, emiPayments, templates) plus a `meta` store (preferences, recovery snapshots). No giant JSON blob.
- The same IndexedDB is used by the browser build and by the Android WebView. **SQLite was deliberately not added**: IndexedDB
  in the Android WebView is durable, gives the same multi-store atomic transactions, and avoids a native plugin and a second
  persistence code path. The `Database` interface (`src/storage/types.ts`) would allow a SQLite adapter later.
- Every multi-record change runs inside `Database.transaction()`; throwing rolls back everything (tested for both the in-memory
  adapter and IndexedDB, including an injected failure between the transaction and payment writes).
- Schema versioning: `DB_VERSION` + `IDB_MIGRATIONS` (database) and `SCHEMA_VERSION` + `MIGRATIONS` (backup files).
- Integrity checks (`domain/integrity.ts`) run in Settings → Data health; conservative repair never deletes a transaction.

## Backup file (JSON)
`{ app, schemaVersion, exportedAt, integrity: { counts, checksum(SHA-256 of canonical data) }, data }` with all accounts,
transactions, categories, budgets, loans (incl. schedules), EMI payments, templates and preferences. The app-lock hash is never exported.

Restore: file is fully validated first (size ≤ 50 MB, JSON, schema version, every record via Zod, duplicate ids, references,
loan/payment consistency, counts, checksum). A preview shows new/identical/conflicting/possible-duplicate counts per type.
- **Replace** – replaces all data; a recovery snapshot of the old data is stored in the same transaction.
- **Merge** – adds only records that do not exist; existing records win; probable duplicate transactions are skipped; refused if the result would be inconsistent.
Newer-schema files are rejected with a message. The last 3 recovery snapshots can be downloaded from Settings.

## CSV
Export: transactions (filtered list) and every report. Import: column mapping, row-level validation with line numbers, duplicate
detection, optional creation of missing categories, all-or-nothing write of valid rows, overdraft check. Cells starting with `= + @` are
prefixed with `'` on export to block spreadsheet formula injection.

## Limitations of local-only storage
- Browser and Android installs are **separate and do not sync**. Move data with a backup file.
- Clearing app/site data, uninstalling, losing the device or browser profile **destroys data that was not exported**.
- Android auto-backup is disabled on purpose (no cloud). The app requests **no INTERNET permission**.
- A browser PIN is a screen lock only; data in IndexedDB is not encrypted.
