#!/usr/bin/env node
// Render creative HTML files to PNG with a local headless Chromium.
//
//   npm run render                 unpack WF-04 render jobs, then render new/changed HTML
//   npm run render -- --force      re-render everything
//   npm run render -- --dir CMP-…  only one campaign folder
//   npm run render:samples         build + render the sample creatives (tests/fixtures)
//
// Safety: JavaScript is disabled in pages, all network requests are blocked,
// fonts are embedded locally. Nothing is uploaded anywhere.
import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative, dirname, basename } from 'node:path';
import { chromium } from 'playwright-core';
import { unpackJobs } from './lib/render-jobs.mjs';
import { P, readJson, sha256, loadProject, buildFromFixture, pngSize, walk, findChromium, fontFaceCss } from './lib/project.mjs';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const SAMPLES = flag('--samples');
const FORCE = flag('--force') || SAMPLES;
const ONLY_DIR = opt('--dir');

function buildSamples() {
  const project = loadProject();
  const fixtures = readJson(join(P.fixtures, 'sample-creatives.json'));
  const outDir = join(P.generated, '_samples', 'html');
  mkdirSync(outDir, { recursive: true });
  for (const item of fixtures.items) {
    writeFileSync(join(outDir, `${item.name}.html`), buildFromFixture(project, item));
  }
  console.log(`Built ${fixtures.items.length} sample HTML files in ${relative(process.cwd(), outDir)}`);
}

function readSize(html, file) {
  const m = html.match(/<meta name="render:size" content="(\d+)x(\d+)">/);
  if (!m) throw new Error(`${file}: missing <meta name="render:size">`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

async function main() {
  if (SAMPLES) buildSamples();
  else {
    const u = unpackJobs(P.generated, ONLY_DIR);
    if (u.jobs) console.log(`WF-04 render jobs: ${u.jobs} (${u.written} HTML files new or changed, ${u.unchanged} unchanged)`);
  }
  const base = ONLY_DIR ? join(P.generated, ONLY_DIR) : SAMPLES ? join(P.generated, '_samples') : P.generated;
  const htmlFiles = walk(base, (p) => p.endsWith('.html') && basename(dirname(p)) === 'html').sort();
  const jobs = htmlFiles.map((html) => ({ html, png: join(dirname(dirname(html)), 'png', basename(html).replace(/\.html$/, '.png')) }))
    .filter((j) => FORCE || !existsSync(j.png) || statSync(j.png).mtimeMs < statSync(j.html).mtimeMs);
  if (!jobs.length) { console.log('Nothing to render (use --force to re-render).'); return; }

  const chrome = findChromium();
  const fonts = fontFaceCss();
  const watermark = SAMPLES ? `<style>body::after{content:"SAMPLE · placeholder copy";position:fixed;right:24px;bottom:18px;z-index:99;font:600 18px/1 Inter,sans-serif;color:#fff;background:rgba(15,23,42,.55);padding:8px 12px;border-radius:8px}</style>` : '';
  const browser = await chromium.launch({ executablePath: chrome.path, headless: true, args: ['--disable-gpu', '--font-render-hinting=none', '--disable-lcd-text'] });
  console.log(`Chromium ${browser.version()} — ${chrome.how}`);

  const manifests = new Map();
  let failures = 0;
  // A few pages at a time: faster, without loading the whole laptop.
  const queue = [...jobs];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const rel = relative(P.generated, job.html);
      // The manifest lives next to html/ and png/, so WF-04 finds it by campaign folder.
      const campaignDir = dirname(dirname(rel));
      if (!manifests.has(campaignDir)) manifests.set(campaignDir, { files: [], failed: [] });
      let htmlHash = null;
      try {
        const html = readFileSync(job.html, 'utf8');
        htmlHash = sha256(Buffer.from(html, 'utf8'));
        const size = readSize(html, rel);
        const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, javaScriptEnabled: false, offline: true });
        await ctx.route('**/*', (route) => (route.request().url().startsWith('data:') ? route.continue() : route.abort()));
        const page = await ctx.newPage();
        await page.setContent(html.replace('</head>', `<style id="fonts">${fonts}</style>${watermark}</head>`), { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        // Layout QA: text block must stay inside its area and inside the canvas.
        const qa = await page.evaluate(() => {
          const issues = [];
          const canvas = document.querySelector('.canvas').getBoundingClientRect();
          for (const box of document.querySelectorAll('.content, .safe')) {
            const r = box.getBoundingClientRect();
            const kids = [...box.children].map((c) => c.getBoundingClientRect());
            if (!kids.length) continue;
            const top = Math.min(...kids.map((k) => k.top)); const bottom = Math.max(...kids.map((k) => k.bottom));
            if (top < r.top - 1 || bottom > r.bottom + 1) issues.push(`text overflows its area by ${Math.round(Math.max(r.top - top, bottom - r.bottom))}px`);
            if (top < canvas.top || bottom > canvas.bottom) issues.push('text leaves the canvas');
          }
          return issues;
        });
        mkdirSync(dirname(job.png), { recursive: true });
        await page.screenshot({ path: job.png, type: 'png', clip: { x: 0, y: 0, ...size } });
        await ctx.close();
        const buf = readFileSync(job.png);
        const real = pngSize(buf);
        if (real.width !== size.width || real.height !== size.height) throw new Error(`PNG is ${real.width}x${real.height}, expected ${size.width}x${size.height}`);
        manifests.get(campaignDir).files.push({ html: rel, html_sha256: htmlHash, png: relative(P.generated, job.png), width: real.width, height: real.height, bytes: buf.length, sha256: sha256(buf), qa_issues: qa });
        console.log(`${qa.length ? 'WARN' : ' OK '} ${real.width}x${real.height}  ${relative(P.generated, job.png)}${qa.length ? '  <- ' + qa.join('; ') : ''}`);
      } catch (err) {
        failures++;
        manifests.get(campaignDir).failed.push({ html: rel, html_sha256: htmlHash, error: String(err.message).slice(0, 300) });
        console.error(`FAIL ${rel}: ${err.message}`);
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2)), jobs.length) }, worker));
  } finally {
    await browser.close();
  }
  for (const [dir, { files, failed }] of manifests) {
    const p = join(P.generated, dir, 'render-manifest.json');
    const prev = existsSync(p) ? readJson(p) : {};
    const done = new Set([...files, ...failed].map((f) => f.html));
    const keep = (list) => (list || []).filter((f) => !done.has(f.html));
    const byHtml = (a, b) => a.html.localeCompare(b.html);
    writeFileSync(p, JSON.stringify({ rendered_at: new Date().toISOString(), renderer: 'scripts/render.mjs', files: [...keep(prev.files), ...files].sort(byHtml), failed: [...keep(prev.failed), ...failed].sort(byHtml) }, null, 2));
  }
  const warned = [...manifests.values()].flatMap((m) => m.files).filter((f) => f.qa_issues.length).length;
  console.log(`\nRendered ${jobs.length - failures}/${jobs.length}; layout warnings: ${warned}; failures: ${failures}`);
  if (failures) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
