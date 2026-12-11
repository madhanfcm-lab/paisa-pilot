import { test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshApp } from './helpers';

/**
 * Captures the redesigned screens at 320/360/393/412 px in light and dark themes and builds one contact sheet per
 * screen and theme (four widths side by side). Run on demand:  npx playwright test e2e/screenshots.spec.ts --project=shots
 */
const OUT = join(process.cwd(), 'docs', 'screenshots');
const WIDTHS = [{ w: 320, h: 640 }, { w: 360, h: 800 }, { w: 393, h: 852 }, { w: 412, h: 915 }];
const THEMES = ['light', 'dark'] as const;

interface Shot { name: string; hash: string; prep?: (page: import('@playwright/test').Page) => Promise<void>; full?: boolean }
const SHOTS: Shot[] = [
  { name: 'dashboard', hash: '/', full: true },
  { name: 'activity', hash: '/transactions' },
  { name: 'accounts', hash: '/accounts' },
  { name: 'account-bank', hash: '/accounts/sample-acc-bank', full: true },
  { name: 'account-card', hash: '/accounts/sample-acc-card', full: true },
  { name: 'txn-details', hash: '/accounts/sample-acc-bank', prep: async (p) => { await p.locator('.txn-row').nth(1).click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(350); } },
  { name: 'filter-sheet', hash: '/transactions', prep: async (p) => { await p.getByRole('button', { name: /^Filter/ }).click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(350); } },
  { name: 'statement', hash: '/accounts/sample-acc-bank', prep: async (p) => { await p.getByRole('button', { name: 'Statement' }).click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(350); } },
  { name: 'quick-add', hash: '/quick-add' },
  { name: 'account-cash', hash: '/accounts/sample-acc-cash' },
  { name: 'count-cash', hash: '/accounts/sample-acc-cash', prep: async (p) => { await p.getByRole('button', { name: 'Count cash' }).click(); const d = p.getByRole('dialog'); await d.waitFor(); await d.getByLabel('Number of ₹500 notes').fill('15'); await d.getByLabel('Number of ₹100 notes').fill('4'); await d.getByLabel('Number of ₹5 coins').fill('7'); await p.waitForTimeout(300); await d.locator('.dialog-body').evaluate((e) => { e.scrollTop = 9999; }); await p.waitForTimeout(200); } },
  { name: 'atm-transfer', hash: '/accounts/sample-acc-cash', prep: async (p) => { await p.getByRole('button', { name: 'Transfer', exact: true }).click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(350); } },
  { name: 'emi', hash: '/emi', full: true },
  { name: 'lent', hash: '/lent' },
  { name: 'budgets', hash: '/budgets', full: true },
  { name: 'reports', hash: '/reports', full: true },
  { name: 'manage', hash: '/manage' },
  { name: 'settings', hash: '/settings' },
  { name: 'more', hash: '/more' },
];

test.use({ deviceScaleFactor: 2 });

test('capture mobile screenshots', async ({ page }) => {
  test.setTimeout(600_000);
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 360, height: 800 });
  await freshApp(page);
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await page.getByText('Available balance').first().waitFor();
  for (const theme of THEMES) {
    for (const s of SHOTS.filter((x) => !process.env.ONLY || process.env.ONLY.split(',').includes(x.name))) {
      for (const { w, h } of WIDTHS) {
        await page.setViewportSize({ width: w, height: h });
        await page.goto(`/#${s.hash}`);
        await page.evaluate((t) => { sessionStorage.clear(); document.documentElement.dataset.theme = t; }, theme);
        await page.reload();
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.waitForTimeout(500);
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.waitForTimeout(150);
        if (s.prep) await s.prep(page);
        await page.screenshot({ path: join(OUT, `${s.name}-${theme}-${w}.png`), fullPage: Boolean(s.full) && !s.prep });
      }
      const imgs = WIDTHS.map(({ w }) => `<img src="${s.name}-${theme}-${w}.png" style="height:auto;width:${w}px;border:1px solid #888;align-self:flex-start">`).join('');
      writeFileSync(join(OUT, `sheet-${s.name}-${theme}.html`), `<body style="margin:0;padding:12px;background:#777;display:flex;gap:12px;align-items:flex-start">${imgs}</body>`);
      await page.setViewportSize({ width: 1500, height: 1000 });
      await page.goto(`file://${join(OUT, `sheet-${s.name}-${theme}.html`)}`);
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(OUT, `sheet-${s.name}-${theme}.png`), fullPage: true });
    }
  }
});
