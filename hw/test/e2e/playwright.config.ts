import { defineConfig } from '@playwright/test';
import path from 'node:path';

// RUN_TAG=bughunt → D5 run (same suite, different report paths, no video)
const isBughunt = process.env.RUN_TAG === 'bughunt';
const evidenceDir = path.resolve(__dirname, '..', 'evidence');
const workDir = path.resolve(__dirname, '..', '.work');

export default defineConfig({
  testDir: './specs',
  outputDir: path.join(workDir, isBughunt ? 'results-bughunt' : 'results-d4'),
  workers: 1,
  retries: 0,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  globalSetup: './helpers/global-setup.ts',
  globalTeardown: './helpers/global-teardown.ts',
  reporter: isBughunt
    ? [
        ['list'],
        ['json', { outputFile: path.join(evidenceDir, 'bughunt', 'results-bughunt.json') }],
        ['junit', { outputFile: path.join(evidenceDir, 'bughunt', 'junit-bughunt.xml') }],
      ]
    : [
        ['list'],
        ['json', { outputFile: path.join(evidenceDir, 'results-d4.json') }],
        ['junit', { outputFile: path.join(evidenceDir, 'junit-d4.xml') }],
      ],
  use: {
    baseURL: 'http://127.0.0.1:3430',
    viewport: { width: 960, height: 540 },
    video: isBughunt ? 'off' : { mode: 'on', size: { width: 960, height: 540 } },
    screenshot: isBughunt ? 'only-on-failure' : 'off',
    trace: 'off',
    locale: 'th-TH',
    timezoneId: 'Asia/Bangkok',
  },
});
