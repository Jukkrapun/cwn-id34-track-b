import fs from 'node:fs';
import path from 'node:path';
import { reset } from './api';
import { waitHealth, webEnv, webIsDefault, restoreWeb, startService } from './compose';

/** PRE-D4 / PRE-D5: stack healthy, web running with plain .env, record BUG_MODE actually in use. */
export default async function globalSetup(): Promise<void> {
  await waitHealth(600_000);
  if (!webIsDefault()) await restoreWeb();
  await startService('mock-ai-1');
  const info = {
    checkedAt: new Date().toISOString(),
    BUG_MODE: webEnv('BUG_MODE'),
    AI_MODE: webEnv('AI_MODE'),
    MOCK_DELAY_MS: webEnv('MOCK_DELAY_MS'),
    runTag: process.env.RUN_TAG ?? 'd4',
  };
  const work = path.resolve(__dirname, '..', '..', '.work');
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, `env-${info.runTag}.json`), JSON.stringify(info, null, 2));
  const expected = process.env.RUN_TAG === 'bughunt' ? '1' : '0';
  if (info.BUG_MODE !== expected) throw new Error(`BUG_MODE in web = ${info.BUG_MODE}, expected ${expected}`);
  await reset();
}
