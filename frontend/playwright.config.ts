import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  expect: { timeout: 10000 },
  projects: [
    { name: 'unit', testMatch: '**/*.unit.ts' },
    {
      name: 'browser',
      testMatch: '**/*.spec.ts',
      use: { baseURL: process.env.EC_BROWSER_URL || 'http://127.0.0.1:5173', channel: 'chrome' },
    },
  ],
})
