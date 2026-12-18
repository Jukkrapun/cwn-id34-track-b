/**
 * Extended test fixture: `openAs(user)` opens an extra recorded browser context
 * logged in as `user`. Extra videos are attached as `video-extra-<n>` in order,
 * so tools/make-gifs.mjs can concatenate them after the main `video`.
 */
import { test as base, type Page, type BrowserContext } from '@playwright/test';
import { quiesce, reset, uiLogin, type User } from './api';

interface Fixtures {
  openAs: (user: User | null) => Promise<Page>;
  autoReset: void;
}

export const test = base.extend<Fixtures>({
  autoReset: [
    async ({}, use) => {
      await reset();
      await use();
      await quiesce();
    },
    { auto: true },
  ],
  openAs: async ({ browser }, use, testInfo) => {
    const opened: Array<{ ctx: BrowserContext; page: Page }> = [];
    const recording = testInfo.project.use.video !== 'off';
    await use(async (user) => {
      const ctx = await browser.newContext({
        baseURL: 'http://127.0.0.1:3430',
        viewport: { width: 960, height: 540 },
        locale: 'th-TH',
        timezoneId: 'Asia/Bangkok',
        ...(recording ? { recordVideo: { dir: testInfo.outputPath('extra-videos'), size: { width: 960, height: 540 } } } : {}),
      });
      const page = await ctx.newPage();
      if (user) await uiLogin(page, user);
      opened.push({ ctx, page });
      return page;
    });
    for (let i = 0; i < opened.length; i++) {
      const { ctx, page } = opened[i];
      const video = page.video();
      await ctx.close();
      if (video) {
        const p = testInfo.outputPath(`extra-${i + 1}.webm`);
        await video.saveAs(p);
        await testInfo.attach(`video-extra-${i + 1}`, { path: p, contentType: 'video/webm' });
      }
    }
  },
});

export { expect } from '@playwright/test';
