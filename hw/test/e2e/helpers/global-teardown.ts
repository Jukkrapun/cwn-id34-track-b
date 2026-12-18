import { reset } from './api';
import { webIsDefault, restoreWeb, startService } from './compose';

/** Safety net: always leave the stack in its original configuration. */
export default async function globalTeardown(): Promise<void> {
  try {
    if (!webIsDefault()) await restoreWeb();
  } catch {
    await restoreWeb();
  }
  await startService('mock-ai-1');
  await reset();
}
