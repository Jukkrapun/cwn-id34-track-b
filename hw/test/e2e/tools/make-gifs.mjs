#!/usr/bin/env node
// Convert each test's Playwright video(s) into hw/evidence/gif/TC-<id>.gif
// 10 fps · 960 px wide · ≤ 20 s (speed-up via setpts, never cut) · ≤ 3 MB.
// Input: hw/test/evidence/results-d4.json (Playwright JSON reporter).
// Usage: node tools/make-gifs.mjs [--only TC-R1-1,TC-SSE-1]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEST_DIR = path.resolve(HERE, '..', '..');
const RESULTS = path.join(TEST_DIR, 'evidence', 'results-d4.json');
const OUT_DIR = path.resolve(TEST_DIR, '..', 'evidence', 'gif');
const SUMMARY = path.join(TEST_DIR, '.work', 'gif-summary.json');
const MAX_SECONDS = 19.5;
const HARD_LIMIT = 3 * 1024 * 1024;
const SOFT_LIMIT = 1.5 * 1024 * 1024; // keeps the average near 1.2 MB
const COLOR_STEPS = [64, 48, 32, 24, 16];

const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? new Set(process.argv[onlyArg + 1].split(',')) : null;

function probe(file, entries) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', entries, '-of', 'json', file], { encoding: 'utf8' });
  return JSON.parse(out);
}

function duration(file) {
  const j = probe(file, 'format=duration:stream=duration,nb_frames,r_frame_rate');
  const d = Number(j.format?.duration ?? j.streams?.[0]?.duration);
  return Number.isFinite(d) ? d : 0;
}

function collectTests(suite, acc = []) {
  for (const s of suite.suites ?? []) collectTests(s, acc);
  for (const spec of suite.specs ?? []) {
    const id = (spec.title.match(/^(TC-[A-Z0-9]+-\d+)/) || [])[1];
    if (!id) continue;
    const result = spec.tests?.[0]?.results?.at(-1);
    if (!result) continue;
    const atts = result.attachments ?? [];
    const main = atts.filter((a) => a.name === 'video' && a.path);
    const extra = atts
      .filter((a) => /^video-extra-\d+$/.test(a.name) && a.path)
      .sort((a, b) => Number(a.name.split('-').pop()) - Number(b.name.split('-').pop()));
    acc.push({ id, title: spec.title, status: result.status, videos: [...main, ...extra].map((a) => a.path).filter((p) => fs.existsSync(p)) });
  }
  return acc;
}

function convert(videos, out, colors, factor) {
  const inputs = videos.flatMap((v) => ['-i', v]);
  const n = videos.length;
  const concat = n > 1 ? `${videos.map((_, i) => `[${i}:v]`).join('')}concat=n=${n}:v=1:a=0[c];[c]` : '[0:v]';
  const filter =
    `${concat}setpts=${factor.toFixed(4)}*PTS,fps=10,scale=960:-2:flags=lanczos,split[a][b];` +
    `[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-loop', '0', out], { stdio: 'inherit' });
}

const report = JSON.parse(fs.readFileSync(RESULTS, 'utf8'));
const tests = collectTests(report).filter((t) => !only || only.has(t.id));
fs.mkdirSync(OUT_DIR, { recursive: true });
const rows = [];
for (const t of tests) {
  const out = path.join(OUT_DIR, `${t.id}.gif`);
  if (!t.videos.length) {
    rows.push({ id: t.id, error: 'no video' });
    continue;
  }
  const total = t.videos.reduce((s, v) => s + duration(v), 0);
  const factor = total > MAX_SECONDS ? MAX_SECONDS / total : 1;
  let size = 0;
  let colors = 0;
  for (const c of COLOR_STEPS) {
    convert(t.videos, out, c, factor);
    size = fs.statSync(out).size;
    colors = c;
    if (size <= SOFT_LIMIT) break;
  }
  const g = probe(out, 'stream=width,r_frame_rate:format=duration');
  rows.push({
    id: t.id,
    status: t.status,
    videos: t.videos.length,
    srcSeconds: Number(total.toFixed(1)),
    speedup: Number((1 / factor).toFixed(2)),
    colors,
    width: g.streams?.[0]?.width,
    fps: g.streams?.[0]?.r_frame_rate,
    seconds: Number(Number(g.format?.duration).toFixed(1)),
    bytes: size,
    ok: size <= HARD_LIMIT && Number(g.format?.duration) <= 20 && g.streams?.[0]?.width === 960 && g.streams?.[0]?.r_frame_rate === '10/1',
  });
}

const prev = fs.existsSync(SUMMARY) && only ? JSON.parse(fs.readFileSync(SUMMARY, 'utf8')) : [];
const merged = [...prev.filter((p) => !rows.some((r) => r.id === p.id)), ...rows].sort((a, b) => a.id.localeCompare(b.id));
fs.mkdirSync(path.dirname(SUMMARY), { recursive: true });
fs.writeFileSync(SUMMARY, JSON.stringify(merged, null, 2));

const mb = (b) => (b / 1024 / 1024).toFixed(2);
console.log('id\tstatus\tvideos\tsrc_s\tspeedup\tcolors\twidth\tfps\tgif_s\tMB\tok');
for (const r of merged) console.log([r.id, r.status, r.videos, r.srcSeconds, r.speedup, r.colors, r.width, r.fps, r.seconds, mb(r.bytes ?? 0), r.ok ?? r.error].join('\t'));
const all = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.gif')).map((f) => fs.statSync(path.join(OUT_DIR, f)).size);
const totalBytes = all.reduce((s, b) => s + b, 0);
console.log(`\nGIFs: ${all.length} · total ${mb(totalBytes)} MB · average ${mb(totalBytes / Math.max(1, all.length))} MB · max ${mb(Math.max(0, ...all))} MB`);
if (totalBytes > 80 * 1024 * 1024) {
  console.error('TOTAL OVER 80 MB');
  process.exitCode = 1;
}
if (merged.some((r) => r.ok === false || r.error)) process.exitCode = 1;
