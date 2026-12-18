/**
 * docker compose helpers for project supporttriage34 (never touches other projects).
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { BASE_URL, sleep } from './api';

export const PROJECT = 'supporttriage34';
export const APP_DIR = path.resolve(__dirname, '..', '..', '..', 'app');
export const FIXTURES = path.resolve(__dirname, '..', 'fixtures');
export const NGINX_LOG = path.join(APP_DIR, 'logs', 'nginx_access.log');
const MAIN = path.join(APP_DIR, 'docker-compose.yml');

function run(args: string[], allowFail = false): string {
  try {
    return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });
  } catch (e) {
    if (allowFail) return '';
    const err = e as { stderr?: string; message: string };
    throw new Error(`docker ${args.join(' ')} failed: ${err.stderr ?? err.message}`);
  }
}

export function compose(args: string[], extraFiles: string[] = [], allowFail = false): string {
  const files = [MAIN, ...extraFiles].flatMap((f) => ['-f', f]);
  return run(['compose', '-p', PROJECT, '--project-directory', APP_DIR, ...files, ...args], allowFail);
}

export function webEnv(name: string): string {
  return compose(['exec', '-T', 'web', 'printenv', name], [], true).trim();
}

export function webExec(cmd: string): string {
  return compose(['exec', '-T', 'web', 'sh', '-c', cmd], [], true);
}

export async function waitHealth(timeoutMs = 180_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      await r.text();
      if (r.status === 200) return;
    } catch {
      // not up yet
    }
    await sleep(1000);
  }
  throw new Error('web health timeout');
}

/** Recreate web (and stub-ai) with an env override file from fixtures/env. */
export async function webWithOverride(envFile: string): Promise<void> {
  const stub = path.join(FIXTURES, 'compose.stub.yml');
  const env = path.join(FIXTURES, 'env', envFile);
  compose(['up', '-d', '--no-deps', '--force-recreate', 'stub-ai', 'web'], [stub, env]);
  await waitHealth();
}

/** Restore web to the plain .env configuration and remove the stub. Idempotent. */
export async function restoreWeb(): Promise<void> {
  compose(['up', '-d', '--no-deps', '--force-recreate', 'web']);
  run(['rm', '-f', `${PROJECT}-stub-ai-1`], true);
  await waitHealth();
}

/** True when web runs with exactly the .env defaults this suite expects. */
export function webIsDefault(): boolean {
  return (
    webEnv('AI_MODE') === 'mock' &&
    webEnv('AI_BASE_URL') === 'http://nginx:8080' &&
    webEnv('ENABLE_TEST_API') === '1' &&
    webEnv('AI_API_KEY') === readDotEnv('AI_API_KEY')
  );
}

export function readDotEnv(key: string): string {
  const txt = fs.readFileSync(path.join(APP_DIR, '.env'), 'utf8');
  const m = txt.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}

export function stopService(svc: string): void {
  compose(['stop', svc]);
}

export async function startService(svc: string): Promise<void> {
  compose(['start', svc]);
  const start = Date.now();
  while (Date.now() - start < 90_000) {
    const st = run(['inspect', '-f', '{{.State.Health.Status}}', `${PROJECT}-${svc}-1`], true).trim();
    if (st === 'healthy') return;
    await sleep(1000);
  }
}

export function nginxLogLines(): string[] {
  if (!fs.existsSync(NGINX_LOG)) return [];
  return fs.readFileSync(NGINX_LOG, 'utf8').split(/\r?\n/).filter(Boolean);
}
