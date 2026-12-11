# Pilot Design System 1.0 — first deliverable

Research, audits and three design concepts. **Nothing in the production app was changed for this deliverable.** The concepts are isolated static pages in `design/` with fake data; they never read or write Paisa Pilot's storage.

## 1. Preview URLs (dev server, port 5173)

| Concept | URL |
|---|---|
| Index | `http://localhost:5173/design/index.html` |
| A · Ledger | `http://localhost:5173/phone.html?device=360x800&theme=light&src=/design/concept-a.html` |
| B · Cockpit | `http://localhost:5173/phone.html?device=360x800&theme=dark&src=/design/concept-b.html` |
| C · Pocket | `http://localhost:5173/phone.html?device=360x800&theme=light&src=/design/concept-c.html` |

Add `&screen=home|activity|account|more`, `&device=320x640|393x852|412x915`, `&theme=dark`. The **+** button opens a working quick-entry sheet (keypad, category, account, save toast). `src` is restricted to `/design/*.html`.
Static screenshots (5 screens x light/dark x 320/360 px): `docs/design-concepts/sheet-<a|b|c>-<light|dark>-<320|360>.png`.

## 2. Research findings and sources

Search results were thin in places. What was and was not found:

| Topic | Finding | Source |
|---|---|---|
| Touch targets (Apple) | Controls at least 44 x 44 pt | [Apple, Formatting Content](https://developer.apple.com/design/tips) |
| Dynamic type (Apple) | Apps should support text enlargement to about 200% | [Apple HIG, Accessibility](https://developer-rno.apple.com/design/human-interface-guidelines/foundations/accessibility) (not opened in full; verify wording) |
| Material 3 Expressive | Motion tokens, spring animation, accessibility researched in; **48 dp target and reduced-motion rules were not confirmed** by the results | [Android Developers](https://developer.android.com/design/ui/wear/guides/get-started/design-language), [Google Design](https://design.google/library/expressive-material-design-google-research) |
| Revolut | First principle is to speak users' language; modular system | [Revolut blog](https://www.revolut.com/blog/post/our-top-5-design-principles-at-revolut/) |
| Monzo | Own components outgrew Material; separate writing system; avoids a guilt tone in spending summaries (commentary, secondary) | [Monzo blog](https://monzo.com/blog/reimagining-monzo-com-building-a-modular-high-fidelity-web-design-system-that-scales), [Android case study](https://developer.android.com/stories/apps/monzo-compose?hl=el) |
| Linear | Reduce visual noise, keep alignment, "don't compete for attention you haven't earned" | [Linear, design refresh](https://linear.app/now/behind-the-latest-design-refresh), [UI redesign](https://linear.app/blog/how-we-redesigned-the-linear-ui) |
| CRED | NeoPOP is expressive and distinctive; a critic notes long animations get tiring when an action repeats many times a day (opinion) | [CRED NeoPOP](https://cred.club/neopop), [Analytics India Mag](https://analyticsindiamag.com/it-services/creds-design-philosophy) |
| PhonePe | Design-system governance; one system is not forced on every product | [PhonePe design](https://design.phonepe.com/stories/behind-phonepe-redesign) |
| Performance | INP "good" is 200 ms or less at the 75th percentile; split into input delay, processing, presentation | [web.dev INP](https://web.dev/articles/inp) |

**Not found:** usable primary sources for Jupiter, Zerodha Kite, Stripe, Samsung One UI, Airbnb, Apple or Google's own finance-data presentation. I have not claimed findings for them. A follow-up pass on those is a gap.

**Takeaways used in the concepts (judgement, not citations):**
1. Plain language beats finance jargon (Revolut, Monzo).
2. Less chrome and fewer competing elements helps scanning (Linear).
3. A daily-use app should keep motion short; delight must not cost seconds (CRED critique).
4. Tap targets of 44 pt or more, text that scales, and motion that respects reduced-motion are table stakes.
5. One owner for the system (PhonePe governance).

## 3. Existing UI and usability problems (from the current app)

1. **It is still a card-and-gradient UI**, which your brief rules out: 10 `linear-gradient` and 20 `box-shadow` rules in `styles.css`, indigo and teal gradient heroes, a bordered card for most sections.
2. **Quick expense takes too many steps.** + (or dashboard action) -> amount -> account select -> category select (native `<select>`) -> date/time shown -> Save: about 6 to 7 taps/interactions. Native selects open OS pickers. Target is 2 to 3.
3. **The Add form is long**: Type, Amount, Account, Category, Date, Time, Merchant, Description, Notes, Tags, Reference are all present at once in the sheet.
4. **Jargon**: Reconcile, Adjustment, Lend, Outstanding, "Spent excl. EMI".
5. **Dashboard is 12 sections and about 2,800 px long**; the first screen shows only the hero and quick actions.
6. **Inconsistent naming**: "Activity" tab opens a page titled "Transactions".
7. **EMI, Lent, Budgets, Reports, Settings, Manage** only inherit the new CSS. Stacked cards with checkbox rows, a "Show archived" checkbox next to the primary button, clipped Reports tabs.
8. **Navigation state**: filters persist (sessionStorage) but **scroll position is not restored** after opening a sheet or returning to a list; no `ScrollRestoration` is used.
9. **Android back**: no `backButton` listener exists (only appStateChange / appUrlOpen). Back behaviour with open sheets has not been verified on a device.
10. **No haptics** anywhere. **Reduced motion**: only 2 `prefers-reduced-motion` rules.
11. **Charts**: Recharts defaults; one single colour for different meanings.
12. The preview shows the same teal on every account; accounts have no identity beyond an icon.

## 4. Performance audit (measured)

**Method and limits.** Real app code in desktop Chromium (dev server, unminified), synthetic data in a separate IndexedDB (`pp-bench`, never your data), bench page `design/bench.html`. Production startup uses Playwright with CPU throttling. **No Android device or emulator was attached (`adb devices` is empty), so nothing here is a real-device number.** The 4x CPU throttle is only a rough stand-in.

| Records | Read whole dataset from IndexedDB | Rebuild ledgers | Query + sort | Dashboard calc | Save one expense | Save + reload |
|---|---|---|---|---|---|---|
| 1,000 | 4.5 ms | 0.3 ms | 0.5 ms | 0.2 ms | 6 ms | 9 ms |
| 10,000 | 42 ms | 4 ms | 6 ms | 1.5 ms | 45 ms | 90 ms |
| 50,000 | 188 ms | 26 ms | 32 ms | 7 ms | 202 ms | 404 ms |

Also measured:
- **Mounting the Transactions screen with 50,000 records**: 375 ms to the first row (dev build), 50 rows in DOM, 668 nodes, heap about 63 MB.
- **Scrolling the first 50 rows**: 16.7 ms average frame, 0 frames over 18 ms in this 60 Hz test. After scrolling to 300 rows: 3,492 DOM nodes (about 11.6 per row) and one 34 ms frame. **My first scroll test scrolled the wrong element and was discarded; the numbers above are from the corrected run.**
- **Production startup** (Playwright, 360 px, empty data): Dashboard heading visible in 100 ms (no throttle), 281 ms (4x CPU throttle), with 133 ms of long tasks at 4x.
- **Bundle**: one 1.0 MB JS file (302 KB gzip) and 38 KB CSS. No route-level code splitting (`lazy()` count 0).

**Bottlenecks, in order of evidence:**
1. **Whole-dataset read on every write.** Domain maths is cheap (all calculations under 35 ms at 50k). The cost is the IndexedDB read: about 190 ms, paid twice per save (the service reads everything, then the app reloads), so about 400 ms at 50k and 90 ms at 10k. Fine up to about 10k, visible at 50k.
2. **List windowing is absent.** Rows are paginated 50 at a time but never removed, so DOM grows linearly with scroll depth. Not a problem for typical use; a risk for long sessions on low-end phones.
3. **Single 1 MB bundle**, mostly Recharts, loaded before the first paint of screens that have no charts.
4. **Unmeasured:** real touch-to-paint latency, GC pauses, battery, memory on a phone, high-refresh-rate behaviour, Capacitor WebView startup. These need a device.

## 5. Three concepts

All three: no gradients, no glass, flat colour, one primary action per screen, **Add lives inside the bottom bar** (no floating button covering amounts), light and dark, `prefers-reduced-motion` respected, 44 px or larger targets, tabular numerals with quieter paise, and no horizontal overflow at 320, 360, 393 and 412 px (96 screen/theme/width combinations checked by script; fixed one overflow found in C at 320).

### A · Ledger (typographic, no cards)
Ink on warm paper, one deep green. Sections are separated by whitespace and thin rules, never boxes. The balance is a sentence: "money you have", then what is left after bills. Money in is green; money out stays neutral (no alarm red). Quick entry: Spent / Received / Moved tabs, chips for category and account, a large keypad, and "Again:" one-tap repeats of recent items.
*Strength:* calmest, most readable, cheapest to render, light and dark equally strong. *Weakness:* least eye-catching; needs a distinctive detail to be recognisable.

### B · Cockpit (dark-first instrument panel)
Near-black or cool grey with one amber signal colour. A spending ring, a "flight plan" timeline of bills on a 31-day axis, a month bar scrubber on Activity, a balance chart you can drag to read any day, a timeline rail for history. Pill-shaped small controls, dense but ordered.
*Strength:* feels precise and "pro"; the chart scrub and flight plan are memorable. *Weakness:* densest; most tinkering-oriented, less welcoming for casual daily spending; dark-first makes the light theme secondary.

### C · Pocket (colour-blocked, tactile)
Each account owns a colour (teal bank, marigold cash, coral wallet, plum card) used for its balance block and as a bar on every transaction row. Dashboard opens with a swipeable account stack and "Add in a tap" category tiles: tap Food, type amount, save (3 taps, about 3 seconds). Rounded, friendly type.
*Strength:* most distinctive, fastest entry, account identity is instantly clear. *Weakness:* most colour, so most care needed for contrast and consistency; at 320 px the account bar plus icon plus balance squeezes merchant names ("Chai P…").

### Proposals that are presentation only, but need your approval
These concepts show figures that do not exist in the app today: **"left after bills"** (balance minus EMI and card dues this month, A) and **"flight plan"** (existing due dates on a timeline, B). Per "no new financial features", they would only be built if you approve them; everything else uses existing numbers.

## 6. Recommendation

**Build on A (Ledger), with C's one-tap category entry and B's balance scrubber.**
- A best fits the brief: no card boxes, no gradients, least decoration, equal light and dark quality, the lowest rendering cost, and plain language that matches "understandable without tutorials".
- Its weakness (anonymity) is fixed by two things taken from the others: C's quick-entry tiles (this alone gets common expenses under 5 seconds) and a small account-colour dot on rows, and B's scrub-to-read balance chart on account detail.
- B as a whole is the riskiest for everyday users; C as a whole is the riskiest for consistency and 320 px.
- If you want maximum personality over calm, choose C. If your own use is analytical, choose B.

## 7. Scope of the full redesign

**Screens (15):** Dashboard, Activity (transactions), Quick add, Accounts, Account detail, EMI list, Loan detail, Money lent, Budgets, Reports, Categories and recurring, Settings and backup, More, Lock screen, plus boot/error/empty states.

**Sheets and dialogs (about 13):** Filters, Transaction details, Statement, Refund, Reconcile / Count cash, Transfer, Pay card bill, EMI payment, Loan form, Account form, Add transaction, Confirm, Lend dialogs.

**Shared components (about 24):** AccountCard and AccountTile, CardPanel, CatIcon, Money, Charts (3 chart types), Form fields, Modal, MonthPicker, Toasts, EmptyState, Skeleton, PageHead, TxnRow, HistoryList, HistoryView, FilterSheet, TxnDetail, TxnForm, bottom nav, icon set (about 70 icons), plus the design tokens and `styles.css` (about 700 lines).

## 8. Grouped implementation plan (starts only after you choose)

1. **Foundation (PDS 1.0 tokens and primitives):** type scale, colour (light and dark), spacing, motion, Money, icon set, buttons, fields, sheet, nav, empty/error/skeleton. Visual regression screenshots at 4 widths x 2 themes.
2. **Core flows:** Dashboard, Activity, Account detail, Accounts, Transaction detail, new quick entry (target: common expense in 2 to 3 taps), filters.
3. **Loans and planning:** EMI, loan detail, Lent, Budgets, Reports and charts.
4. **System screens:** Settings, Manage, More, Lock, dialogs (statement, refund, reconcile, transfer, pay bill).
5. **Performance:** (a) lazy-load Recharts and heavy screens, (b) avoid the double dataset read per save, (c) window long lists, (d) re-measure with the same bench. Then repeat measurements on a **real Android device** when one is available, including touch latency and frame times.
6. **Interaction polish:** haptics (Capacitor), scroll restoration, Android back for sheets, reduced motion, accessibility (contrast, large text, screen-reader labels).
7. **Verification:** update and extend vitest and Playwright, full before/after screenshots, interaction recordings where possible, financial regression run.

Estimated order of effort: 1 and 2 are the largest; 5 can run in parallel with 3 and 4.

## 9. What was not done

- No real-device performance, battery or memory measurements.
- No interaction recordings yet (static screenshots only).
- Research gaps listed in section 2.
- Haptics are stubbed with `navigator.vibrate` in the concepts only.
- No commit or push.
