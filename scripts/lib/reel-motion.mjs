// Builds the animated Reel page from a design in templates/reels/motion/ and an approved script.
// The words come from the script; the design adds only illustrations (sample chats, labels).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { P, engine, loadProject } from './project.mjs';
import { SIZE, spokenRest } from './reel-video.mjs';

const DIR = join(P.templates, 'reels', 'motion');
const read = (f) => readFileSync(join(DIR, f), 'utf8');

export function designFor(script) {
  return readdirSync(DIR).filter((f) => f.endsWith('.html') && f !== 'closing.html')
    .find((f) => read(f).match(/^<!-- opening: (.*) -->/)?.[1] === script.scenes[0].on_screen_text) ?? null;
}

export function motionHtml(script, project = loadProject()) {
  const design = designFor(script);
  if (!design) return null;
  if (JSON.stringify(script.scenes.map((s) => s.seconds)) !== '[4,6,6,6,4]') throw new Error(`${design} is timed for scenes of 4, 6, 6, 6 and 4 seconds`);
  // "<" is escaped, so script text can never close the tag; the page only uses textContent.
  const data = JSON.stringify({ handle: project.brand.handle, scenes: script.scenes.map((s) => ({ on_screen_text: s.on_screen_text, rest: spokenRest(s) })) }).replace(/</g, '\\u003c');
  const [, scenes, code] = read(design).match(/^([\s\S]*)<script>([\s\S]*)<\/script>\s*$/);
  return {
    design,
    seconds: script.duration_seconds,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${engine.brandCss(project.brand, SIZE)}\n${read('style.css')}</style></head><body>
<div id="stage"><div id="shake"><div id="bg"><div class="blob" style="--k:rgba(37,99,235,.55);left:-500px;top:900px"></div><div class="blob" style="--k:rgba(56,189,248,.3);left:300px;top:-500px"></div><div class="blob" style="--k:rgba(79,70,229,.42);left:200px;top:700px"></div><div id="grid"></div></div>
<div class="brand"><span class="logo">${project.logoSvg}</span>${engine.escapeHtml(project.brand.brand_name)}</div>
${scenes}${read('closing.html')}</div><div id="fx"></div><div id="flash"></div></div>
<script>window.SCRIPT=${data};\nfunction build(){${read('engine.js')}\n${code}\nwindow.reel={draw,SFX,BLURS};draw(0);}</script></body></html>`,
  };
}
