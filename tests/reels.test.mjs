// Offline tests for the Reel video maker (HTML only; the video itself needs ffmpeg).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { designFor, motionHtml } from '../scripts/lib/reel-motion.mjs';
import { reelHtml, spokenRest } from '../scripts/lib/reel-video.mjs';

const scene = (seconds, on_screen_text, voiceover) => ({ seconds, on_screen_text, voiceover, visual: 'x' });
const script = (points) => ({ duration_seconds: 8 + points.length * 6, scenes: [scene(4, 'Opening', 'Opening'), ...points, scene(4, 'Follow for more', 'Start small. Follow for more.')] });

test('voiceover words that are not on screen yet are shown as text', () => {
  assert.equal(spokenRest(scene(6, 'The away reply', 'The away reply. Say when you are back.')), 'Say when you are back.');
  assert.equal(spokenRest(scene(4, 'Follow for more', 'Start small. Follow for more.')), 'Start small.');
});

test('scenes run one after another, and only quoted statements are labelled as myths', () => {
  const { seconds, parts, html } = reelHtml(script([scene(6, 'A tip', 'A tip. Do it.'), scene(6, '"It is never wrong"', '"It is never wrong". It can be.')]));
  assert.equal(seconds, 20);
  assert.deepEqual(parts.map((p) => [p.start, p.len]), [[0, 4], [4, 6], [10, 6], [16, 4]]);
  assert.deepEqual(parts.slice(1, 3).map((p) => p.badge), ['1', 'Myth 2']);
  assert.ok(html.includes('FlowPilot') && html.includes('@flowpilot.pk'));
  assert.doesNotMatch(html, /\{\{/);
});

test('script text cannot inject HTML, and bad timings are refused', () => {
  const { html } = reelHtml(script([scene(6, '<img src=x onerror=1> {{{shared_css}}}', 'x'), scene(6, 'b', 'b')]));
  assert.doesNotMatch(html, /<img/);
  assert.throws(() => reelHtml({ ...script([scene(6, 'a', 'a')]), duration_seconds: 40 }), /add up to 14 s/);
  assert.throws(() => reelHtml({ duration_seconds: 8, scenes: [scene(4, 'a', 'a'), scene(4, 'b', 'b')] }), /needs an opening/);
});

const opening = 'Three WhatsApp Business replies you could automate this week';
const animated = (title = 'The away reply') => ({ duration_seconds: 26, scenes: [scene(4, opening, opening), scene(6, title, `${title}. Say when you are back.`), scene(6, 'b', 'b. c'), scene(6, 'd', 'd. e'), scene(4, 'Follow', 'Start small. Follow.')] });

test('only scripts with their own design are animated', () => {
  assert.equal(designFor(animated()), 'whatsapp-replies.html');
  assert.equal(designFor({ scenes: [scene(4, 'Is automation only for big companies? An honest answer for small businesses', 'x')] }), 'automation-myths.html');
  assert.equal(motionHtml(script([scene(6, 'a', 'a'), scene(6, 'b', 'b')])), null);
  const wrong = animated();
  wrong.scenes[1].seconds = 5;
  assert.throws(() => motionHtml(wrong), /is timed for scenes/);
});

test('animated page: valid code, approved words, no outside links, script text stays data', () => {
  const { html } = motionHtml(animated('</script><img src=x onerror=1>'));
  assert.equal(html.match(/<\/script>/g).length, 1, 'script text cannot close the script tag');
  const code = html.match(/<script>([\s\S]*)<\/script>/)[1];
  new vm.Script(code);
  const window = {};
  vm.runInNewContext(code.split('function build()')[0], { window });
  assert.equal(window.SCRIPT.scenes[0].on_screen_text, opening);
  assert.equal(window.SCRIPT.scenes[1].on_screen_text, '</script><img src=x onerror=1>');
  assert.equal(window.SCRIPT.handle, '@flowpilot.pk');
  assert.doesNotMatch(html, /(src|href)=["']?https?:/i);
});
