// Shared helpers for host-side scripts (render, validate, docs, tests).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const P = {
  config: join(ROOT, 'config'),
  templates: join(ROOT, 'templates'),
  // GENERATED_DIR lets tests render into a temporary folder.
  generated: process.env.GENERATED_DIR || join(ROOT, 'assets', 'generated'),
  fixtures: join(ROOT, 'tests', 'fixtures'),
  docs: join(ROOT, 'docs'),
};

const require = createRequire(import.meta.url);
export const engine = require('./template-engine.cjs');

export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export function loadProject() {
  const brand = readJson(join(P.config, 'brand.json'));
  const manifest = readJson(join(P.templates, 'manifest.json'));
  const sharedCss = readFileSync(join(P.templates, manifest.shared.css), 'utf8');
  const motifSvg = readFileSync(join(P.templates, manifest.shared.motif_svg), 'utf8');
  const logoSvg = readFileSync(join(P.templates, manifest.shared.logo_svg), 'utf8');
  const templates = Object.fromEntries(manifest.templates.map((t) => [t.id, { entry: t, html: readFileSync(join(P.templates, t.file), 'utf8') }]));
  return { brand, manifest, sharedCss, motifSvg, logoSvg, templates };
}

export function buildFromFixture(project, item) {
  const t = project.templates[item.template_id];
  if (!t) throw new Error(`Unknown template_id: ${item.template_id}`);
  return engine.buildCreative({ entry: t.entry, templateHtml: t.html, sharedCss: project.sharedCss, motifSvg: project.motifSvg, logoSvg: project.logoSvg, brand: project.brand, fields: item.fields });
}

/** Read width/height from a PNG's IHDR chunk. */
export function pngSize(buf) {
  const sig = '89504e470d0a1a0a';
  if (buf.subarray(0, 8).toString('hex') !== sig || buf.subarray(12, 16).toString('ascii') !== 'IHDR') throw new Error('Not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export function walk(dir, pred, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, pred, out); else if (pred(p)) out.push(p);
  }
  return out;
}

/**
 * Locate a Chromium binary without downloading anything:
 * 1) PLAYWRIGHT_CHROMIUM_PATH env, 2) the build playwright-core expects,
 * 3) the newest build already in ~/.cache/ms-playwright.
 */
export function findChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return { path: process.env.PLAYWRIGHT_CHROMIUM_PATH, how: 'env PLAYWRIGHT_CHROMIUM_PATH' };
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache', 'ms-playwright');
  const bin = (rev) => join(cache, `chromium-${rev}`, 'chrome-linux64', 'chrome');
  try {
    const b = require('playwright-core/browsers.json').browsers.find((x) => x.name === 'chromium');
    if (b && existsSync(bin(b.revision))) return { path: bin(b.revision), how: `expected build ${b.revision}` };
  } catch { /* ignore */ }
  const revs = existsSync(cache) ? readdirSync(cache).map((n) => /^chromium-(\d+)$/.exec(n)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => b - a) : [];
  for (const r of revs) if (existsSync(bin(r))) return { path: bin(r), how: `cached build ${r} (fallback)` };
  throw new Error(`No Chromium found. Set PLAYWRIGHT_CHROMIUM_PATH or run: npx playwright-core install chromium`);
}

/** @font-face rules with fonts embedded as data URLs (no file or network access at render time). */
export function fontFaceCss(family = 'Inter', weights = [400, 500, 600, 700, 800]) {
  const dir = join(dirname(require.resolve('@fontsource/inter/package.json')), 'files');
  return weights.map((w) => {
    const f = join(dir, `inter-latin-${w}-normal.woff2`);
    const b64 = readFileSync(f).toString('base64');
    return `@font-face{font-family:'${family}';font-style:normal;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2')}`;
  }).join('\n');
}
