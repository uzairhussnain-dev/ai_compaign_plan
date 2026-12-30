#!/usr/bin/env node
// Makes a Reel video (MP4, 1080x1920, 30 fps) for every approved Reel in a package:
//   npm run reels -- assets/generated/<campaign_id>.publishing-package.json [--only D2-02] [--stills]
// --stills only writes one picture per scene, for a quick look. Needs ffmpeg on the laptop.
// A script with its own design in templates/reels/motion/ gets the animated version with motion
// blur and an original soundtrack; any other script gets the simple, silent one. Nothing is uploaded.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { chromium } from 'playwright-core';
import { packageProblems } from './check-package.mjs';
import { P, ROOT, findChromium, fontFaceCss, loadProject, readJson } from './lib/project.mjs';
import { motionHtml } from './lib/reel-motion.mjs';
import { SIZE, reelHtml } from './lib/reel-video.mjs';

const FPS = 30;
const file = process.argv[2];
const stills = process.argv.includes('--stills');
if (!file || !existsSync(file)) throw new Error('usage: npm run reels -- <publishing-package.json>');
const pkg = readJson(file);
const problems = packageProblems(pkg);
if (problems.length) throw new Error(`the package has problems: ${problems.join('; ')}`);
if (!/^CMP-\d{8}-[0-9a-f]{8}$/.test(pkg.campaign_id)) throw new Error('bad campaign_id');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const reels = pkg.posts.filter((p) => p.format === 'reel' && (!only || p.post === only));
if (!reels.length) throw new Error('no approved Reels in this package');

const out = join(P.generated, pkg.campaign_id, 'reels');
mkdirSync(out, { recursive: true });
const project = loadProject();
const fonts = fontFaceCss();
const browser = await chromium.launch({ executablePath: findChromium().path, args: ['--disable-gpu', '--font-render-hinting=none', '--disable-lcd-text'] });
const open = async (html) => {
  const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, javaScriptEnabled: false, offline: true });
  const page = await ctx.newPage();
  await page.setContent(html.replace('</head>', `<style>${fonts}</style></head>`), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  // Keep every animation: Chromium drops finished ones from getAnimations(), and they could not be rewound.
  const n = await page.evaluate(() => { window.reelAnimations = document.getAnimations(); window.reelAnimations.forEach((a) => a.pause()); return window.reelAnimations.length; });
  if (n < 10) throw new Error(`only ${n} animations found`);
  return page;
};
// Moves the page to one moment; exactly one scene must be showing, or the video would flicker.
const seek = async (page, ms) => {
  const shown = await page.evaluate((t) => {
    window.reelAnimations.forEach((a) => { a.currentTime = t; });
    return [...document.querySelectorAll('.scene')].filter((s) => getComputedStyle(s).visibility === 'visible').length;
  }, ms);
  if (shown !== 1) throw new Error(`${shown} scenes visible at ${ms} ms`);
};
// Every visible text must stay clear of the areas Instagram covers.
const layout = (page) =>
  page.evaluate(() => [...document.querySelectorAll('.scene')].filter((s) => getComputedStyle(s).visibility === 'visible').flatMap((s) => [...s.querySelectorAll('.headline,.body,.num,.handle')])
    .map((e) => [e.getBoundingClientRect(), e.textContent.slice(0, 30)]).filter(([r]) => r.top < 270 || r.bottom > 1255 || r.left < 60 || r.right > 1020).map(([r, t]) => `"${t}" at ${Math.round(r.top)}-${Math.round(r.bottom)}`));

// Animated design: every frame is drawn from the time alone. Fast moments are drawn 4 times within
// half a frame and averaged, which is what a camera shutter does (motion blur).
const SUB = 4;
async function renderMotion(post, motion, dir) {
  const css = fontFaceCss('Inter', [500, 600, 700, 800, 900]);
  const open = async () => {
    const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, offline: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { throw new Error(`${motion.design}: ${e.message}`); });
    await page.setContent(motion.html.replace('</head>', () => `<style>${css}</style></head>`), { waitUntil: 'load' });
    await page.evaluate(async () => { await Promise.all([...document.fonts].map((f) => f.load())); build(); });
    return page;
  };
  const pages = await Promise.all(Array.from({ length: Math.min(4, Math.max(1, availableParallelism() - 1)) }, open));
  const { SFX, BLURS } = await pages[0].evaluate(() => ({ SFX: reel.SFX, BLURS: reel.BLURS }));
  const shots = [];
  const frames = Math.round(motion.seconds * FPS);
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const n = BLURS.some(([a, b]) => t >= a - 1 / FPS && t <= b) ? SUB : 1;
    for (let k = 0; k < n; k++) shots.push([f, k, t + k / SUB / FPS / 2, n]);
  }
  const name = (f, k) => join(dir, `${String(f * SUB + k).padStart(6, '0')}.jpg`);
  let next = 0;
  await Promise.all(pages.map(async (page) => {
    for (let i = next++; i < shots.length; i = next++) {
      const [f, k, t, n] = shots[i];
      await page.evaluate((x) => reel.draw(x), t);
      await page.screenshot({ path: name(f, k), type: 'jpeg', quality: 94 });
      if (n === 1) for (let j = 1; j < SUB; j++) symlinkSync(name(f, 0), name(f, j));
    }
    await page.context().close();
  }));
  writeFileSync(join(dir, 'cues.json'), JSON.stringify({ seconds: motion.seconds, music: motion.design.replace('.html', ''), sfx: SFX }));
  execFileSync('python3', [join(ROOT, 'scripts', 'reel_audio.py'), join(dir, 'cues.json'), join(dir, 'sound.wav')]);
  const video = join(out, `${post.post}-reel.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS * SUB), '-i', join(dir, '%06d.jpg'), '-i', join(dir, 'sound.wav'), '-t', String(motion.seconds),
    '-vf', `tmix=frames=${SUB},select='eq(mod(n,${SUB}),${SUB - 1})',setpts=N/${FPS}/TB,scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,noise=alls=5:allf=t,format=yuv420p`, '-r', String(FPS),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-maxrate', '16M', '-bufsize', '24M', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-af', 'loudnorm=I=-14:TP=-1:LRA=9', '-ar', '48000', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', video]);
  console.log(`${post.post}: ${relative(ROOT, video)} (${motion.design}, ${motion.seconds} s, ${shots.length} drawings for ${frames} frames, ${SFX.length} sound effects)`);
}

const tmp = mkdtempSync(join(tmpdir(), 'reels-'));
try {
  for (const post of reels) {
    const motion = stills ? null : motionHtml(post.reel_script, project);
    if (motion) {
      const dir = mkdtempSync(join(tmp, 'm-'));
      await renderMotion(post, motion, dir);
      rmSync(dir, { recursive: true, force: true });
      continue;
    }
    const { html, seconds, parts } = reelHtml(post.reel_script, project);
    const first = await open(html);
    for (const [i, p] of parts.entries()) {
      await seek(first, (p.start + p.len * 0.6) * 1000);
      const bad = await layout(first);
      if (bad.length) throw new Error(`${post.post} scene ${i + 1}: text outside the safe area: ${bad.join(', ')}`);
      if (stills) await first.screenshot({ path: join(tmpdir(), `reel-${post.post}-${i + 1}.png`) });
    }
    if (stills) { console.log(`${post.post}: ${parts.length} stills in ${tmpdir()}`); continue; }
    const frames = Math.round(seconds * FPS);
    const pages = [first];
    while (pages.length < Math.min(3, Math.max(1, availableParallelism() - 1))) pages.push(await open(html));
    let next = 0;
    await Promise.all(pages.map(async (page) => {
      for (let f = next++; f < frames; f = next++) {
        await seek(page, (f / FPS) * 1000);
        await page.screenshot({ path: join(tmp, `${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 95 });
      }
      await page.context().close();
    }));
    const video = join(out, `${post.post}-reel.mp4`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(tmp, '%05d.jpg'), '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', String(seconds),
      '-vf', 'scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', video]);
    for (let f = 0; f < frames; f++) rmSync(join(tmp, `${String(f).padStart(5, '0')}.jpg`));
    console.log(`${post.post}: ${relative(ROOT, video)} (${seconds} s, ${frames} frames)`);
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
