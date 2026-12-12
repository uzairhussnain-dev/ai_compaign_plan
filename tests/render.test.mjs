import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { P, ROOT, readJson, pngSize, sha256, findChromium } from '../scripts/lib/project.mjs';

let chromium = null;
try { chromium = findChromium(); } catch { /* skip below */ }

test('render:samples produces PNGs at exact Instagram sizes with no layout warnings', { skip: !chromium && 'no Chromium available', timeout: 180000 }, () => {
  execFileSync(process.execPath, [join(ROOT, 'scripts', 'render.mjs'), '--samples'], { cwd: ROOT, stdio: 'pipe' });
  const m = readJson(join(P.generated, '_samples', 'render-manifest.json'));
  const fx = readJson(join(P.fixtures, 'sample-creatives.json'));
  const tm = Object.fromEntries(readJson(join(P.templates, 'manifest.json')).templates.map((t) => [t.id, t]));
  assert.equal(m.files.length, fx.items.length);
  const sizes = new Set();
  for (const item of fx.items) {
    const f = m.files.find((x) => x.png === `_samples/png/${item.name}.png`);
    assert.ok(f, `manifest entry for ${item.name}`);
    const buf = readFileSync(join(P.generated, f.png));
    const real = pngSize(buf);
    assert.deepEqual(real, { width: tm[item.template_id].width, height: tm[item.template_id].height }, item.name);
    assert.equal(sha256(buf), f.sha256);
    assert.deepEqual(f.qa_issues, [], `${item.name} layout`);
    sizes.add(`${real.width}x${real.height}`);
  }
  assert.ok(sizes.has('1080x1350') && sizes.has('1080x1920'));
});
