import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: { command: 'npm run build && npm run preview', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: 'desktop', testIgnore: /(mobile|screenshots|accounts)\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'shots', testMatch: /screenshots\.spec\.ts/, use: { ...devices['Pixel 7'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /(mobile|visual|accounts)\.spec\.ts/ },
  ],
});
