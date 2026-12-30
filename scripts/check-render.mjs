#!/usr/bin/env node
// Checks the PNGs of one campaign folder: node scripts/check-render.mjs <dir>
// Every creative in the WF-04 render job must have a PNG with the exact size, the recorded
// SHA-256, the right HTML fingerprint and no layout warning.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { P, pngSize, readJson, sha256 } from './lib/project.mjs';

const dir = process.argv[2];
const jobs = readdirSync(P.generated).filter((n) => n.endsWith('.render-job.json')).map((n) => readJson(join(P.generated, n)));
const job = jobs.find((j) => j.dir === dir);
const manifestPath = join(P.generated, dir ?? '', 'render-manifest.json');
if (!job || !existsSync(manifestPath)) {
  console.error(`no render job or manifest for "${dir}"`);
  process.exit(1);
}
const { files, failed } = readJson(manifestPath);
const problems = failed.map((f) => `${f.html}: ${f.error}`);
const sizes = {};
for (const a of job.assets) {
  const f = files.find((x) => x.html === a.html_path);
  if (!f) { problems.push(`${a.asset_id}: not rendered`); continue; }
  const png = readFileSync(join(P.generated, f.png));
  const { width, height } = pngSize(png);
  if (width !== a.width || height !== a.height) problems.push(`${a.asset_id}: ${width}x${height}`);
  if (sha256(png) !== f.sha256 || f.html_sha256 !== a.html_sha256) problems.push(`${a.asset_id}: fingerprint mismatch`);
  if (f.qa_issues.length) problems.push(`${a.asset_id}: ${f.qa_issues.join('; ')}`);
  sizes[`${width}x${height}`] = (sizes[`${width}x${height}`] || 0) + 1;
}
console.log(`${job.assets.length} creatives checked: ${Object.entries(sizes).map(([k, n]) => `${n} at ${k}`).join(', ')}; ${problems.length} problem(s)`);
for (const p of problems) console.log(`  ${p}`);
process.exit(problems.length ? 1 : 0);
