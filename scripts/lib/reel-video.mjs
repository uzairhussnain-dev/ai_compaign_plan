// Turns an approved Reel script (from the WF-05 publishing package) into the video's HTML.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { P, engine, loadProject } from './project.mjs';

export const SIZE = { width: 1080, height: 1920 };
const plain = (s) => String(s).replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }').replace(/\s+/g, ' ').trim();

// The video has no voice, so the words of the voiceover that are not on screen yet are shown too.
export function spokenRest(scene) {
  const title = plain(scene.on_screen_text);
  const voice = plain(scene.voiceover);
  const rest = voice.startsWith(title) ? voice.slice(title.length) : voice.replace(`${title}.`, '');
  return rest.replace(/^[.\s]+/, '').trim();
}

export function reelHtml(script, project = loadProject()) {
  const { scenes, duration_seconds } = script;
  if (!Array.isArray(scenes) || scenes.length < 3) throw new Error('a Reel needs an opening, at least one point and a closing scene');
  const total = scenes.reduce((n, s) => n + s.seconds, 0);
  if (Math.abs(total - duration_seconds) > 1 || !(total >= 15 && total <= 60)) throw new Error(`scene times add up to ${total} s`);
  // Quoted statements are myths being answered; without a label they would read as our own claims.
  const isMyth = (s) => /^["“].*["”]$/.test(plain(s.on_screen_text));
  let start = 0;
  const parts = scenes.map((s, i) => {
    const title = plain(s.on_screen_text);
    const part = { start, len: Number(s.seconds), badge: isMyth(s) ? `Myth ${i}` : String(i), wide: isMyth(s) ? 'wide' : '', title, body: spokenRest(s), size: title.length > 45 ? 'long' : '' };
    start += part.len;
    return part;
  });
  const html = engine.renderTemplate(readFileSync(join(P.templates, 'reels', 'reel-video.html'), 'utf8'), {
    brand_css: engine.brandCss(project.brand, SIZE),
    shared_css: project.sharedCss,
    motif_svg: project.motifSvg,
    logo_svg: project.logoSvg,
    brand_name: project.brand.brand_name,
    handle: project.brand.handle,
    opening: [parts[0]],
    points: parts.slice(1, -1),
    closing: [parts.at(-1)],
  });
  return { html, seconds: total, parts };
}
