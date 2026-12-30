#!/usr/bin/env node
// Checks a WF-05 publishing package before you post from it:
//   node scripts/check-package.mjs assets/generated/<campaign_id>.publishing-package.json [--expect D1-02,D2-02]
// Every image must exist with the recorded size and SHA-256, and every post must be approved.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { P, pngSize, readJson, sha256 } from './lib/project.mjs';

const PREFIX = 'assets/generated/';

export function packageProblems(pkg, generated = P.generated) {
  const problems = [];
  if (pkg.schema_version !== 1 || pkg.package_type !== 'meta_business_suite_manual' || !Array.isArray(pkg.posts)) return ['not a WF-05 publishing package'];
  if (new Set(pkg.posts.map((p) => p.publish_key)).size !== pkg.posts.length) problems.push('the same post is listed twice');
  for (const p of pkg.posts) {
    if (!p.approved_at) problems.push(`${p.post}: no approval`);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+05:00$/.test(p.scheduled_for)) problems.push(`${p.post}: scheduled_for ${p.scheduled_for}`);
    for (const f of ['caption', 'cta', 'alt_text']) if (!p[f]) problems.push(`${p.post}: ${f} is empty`);
    if ((p.format === 'reel') !== (p.reel_script !== null)) problems.push(`${p.post}: reel_script`);
    if (!p.images.length) problems.push(`${p.post}: no images`);
    for (const i of p.images) {
      const file = join(generated, i.file.slice(PREFIX.length));
      if (!i.file.startsWith(PREFIX) || i.file.includes('..') || !existsSync(file)) {
        problems.push(`${p.post}: ${i.file} does not exist`);
        continue;
      }
      const png = readFileSync(file);
      const size = pngSize(png);
      if (sha256(png) !== i.sha256) problems.push(`${p.post}: ${i.asset_id} is not the approved image`);
      if (size.width !== i.width || size.height !== i.height) problems.push(`${p.post}: ${i.asset_id} is ${size.width}x${size.height}`);
    }
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file] = process.argv.slice(2);
  if (!file || !existsSync(file)) {
    console.error(`no publishing package at "${file ?? ''}"`);
    process.exit(1);
  }
  const pkg = readJson(file);
  const problems = packageProblems(pkg);
  const i = process.argv.indexOf('--expect');
  const names = (pkg.posts || []).map((p) => p.post).join(',');
  if (i > 0 && names !== process.argv[i + 1]) problems.push(`posts are ${names}, expected ${process.argv[i + 1]}`);
  console.log(`package: ${pkg.posts?.length ?? 0} posts (${names}), ${(pkg.posts || []).reduce((n, p) => n + p.images.length, 0)} images checked on disk; ${problems.length} problem(s)`);
  for (const p of problems) console.log(`  ${p}`);
  process.exit(problems.length ? 1 : 0);
}
