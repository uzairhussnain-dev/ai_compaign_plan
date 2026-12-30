// Content rules shared by WF-03 (Gemini and template content are checked the same way).
// Uses contentIssues() from strategy-rules.js, which must be inserted before this file.
// checkContent returns { hard, soft, score }: any hard problem means the content is not used
// as it is; soft problems only lower the score. Rule-based, not an AI opinion.
const CONTENT_LIMITS = { hook: 90, caption: 2200, cta: 40, alt_text: 300, slide_title: 60, slide_body: 260, hashtags_min: 3, hashtags_max: 15, total_tags: 30 };
const CONTENT_MIN_SCORE = 70;
const CONTENT_BANNED = [
  [/\b(100|hundred) ?(%|percent)/i, 'an absolute claim'],
  [/\b\d+(\.\d+)?\s*percent\b/i, 'a percentage (statistics are not allowed)'],
  [/\bbest in (pakistan|town|the (country|world|market))\b/i, 'a "best in" claim'],
  [/\b(double|triple) your\b/i, 'a growth promise'],
  [/\b\d+\+?\s*(clients|customers|businesses|companies|brands)\b/i, 'an invented customer count'],
  [/\bour (client|customer)\b/i, 'a claim about clients'],
  [/\b(rs\.?|pkr)\s*\d/i, 'an invented price or amount'],
  [/\b(limited time|act now|hurry|last chance|before it'?s too late)\b/i, 'high-pressure language'],
  [/https?:\/\/|\bwww\./i, 'a link that is not in brand.json'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, 'an e-mail address'],
  [/(\+92|\b0)3\d{2}[\s-]?\d{7}\b/, 'a phone number'],
  [/PLACEHOLDER/, 'an unfinished placeholder'],
  [/[\u0600-\u06FF]/, 'Urdu script (not requested in brand.json)'],
];

function checkContent(c, format) {
  const hard = [];
  const soft = [];
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
  if (!isObj(c)) return { hard: ['content is not an object'], soft, score: 0 };
  const L = CONTENT_LIMITS;
  for (const f of ['hook', 'caption', 'cta', 'alt_text']) if (!text(c[f], L[f])) hard.push(`${f} must be 1-${L[f]} characters`);

  const tags = Array.isArray(c.hashtags) ? c.hashtags : [];
  if (tags.length < L.hashtags_min || tags.length > L.hashtags_max) hard.push(`hashtags must have ${L.hashtags_min}-${L.hashtags_max} entries`);
  if (!tags.every((t) => typeof t === 'string' && /^#[A-Za-z0-9_]+$/.test(t))) hard.push('every hashtag must match #letters_digits');
  else if (new Set(tags.map((t) => t.toLowerCase())).size !== tags.length) hard.push('hashtags must be unique');
  const captionTags = (String(c.caption || '').match(/#[A-Za-z0-9_]+/g) || []).length;
  if (captionTags + tags.length > L.total_tags) hard.push(`more than ${L.total_tags} hashtags in total`);

  const texts = [c.hook, c.caption, c.cta, c.alt_text, ...tags];
  if (format === 'carousel') {
    const slides = Array.isArray(c.carousel_slides) ? c.carousel_slides : [];
    if (slides.length < 3 || slides.length > 10) hard.push('carousel_slides must have 3-10 slides');
    slides.forEach((s, i) => {
      if (!isObj(s) || !text(s.title, L.slide_title) || !text(s.body, L.slide_body)) hard.push(`slide ${i + 1} needs a title (max ${L.slide_title}) and body (max ${L.slide_body})`);
      else texts.push(s.title, s.body);
    });
  } else if (c.carousel_slides !== null && c.carousel_slides !== undefined) hard.push('carousel_slides is only allowed for a carousel');

  if (format === 'reel') {
    const r = c.reel_script;
    if (!isObj(r) || !Array.isArray(r.scenes) || r.scenes.length < 2 || r.scenes.length > 10) hard.push('reel_script needs 2-10 scenes');
    else {
      if (!Number.isFinite(r.duration_seconds) || r.duration_seconds < 15 || r.duration_seconds > 60) hard.push('reel_script.duration_seconds must be 15-60');
      let sum = 0;
      r.scenes.forEach((s, i) => {
        const ok = isObj(s) && Number.isFinite(s.seconds) && s.seconds > 0 && ['on_screen_text', 'voiceover', 'visual'].every((k) => text(s[k], 300));
        if (!ok) hard.push(`scene ${i + 1} needs seconds, on_screen_text, voiceover and visual`);
        else {
          sum += s.seconds;
          texts.push(s.on_screen_text, s.voiceover, s.visual);
        }
      });
      if (Number.isFinite(r.duration_seconds) && Math.abs(sum - r.duration_seconds) > 1) hard.push(`scene seconds add up to ${sum}, not ${r.duration_seconds}`);
    }
  } else if (c.reel_script !== null && c.reel_script !== undefined) hard.push('reel_script is only allowed for a reel');

  const all = texts.filter((t) => typeof t === 'string').join('\n');
  hard.push(...contentIssues(all, 'content'));
  for (const [re, label] of CONTENT_BANNED) if (re.test(all)) hard.push(`content: contains ${label}`);

  if (text(c.caption, L.caption) && c.caption.trim().length < 60) soft.push('caption is very short');
  if (typeof c.hook === 'string' && c.hook.length > 70) soft.push('hook is long for a phone screen');
  if (tags.length > 10) soft.push('many hashtags');
  if (/[A-Z]{5,}\s+[A-Z]{5,}/.test(all)) soft.push('text in capitals');
  if ((all.match(/!/g) || []).length > 3) soft.push('many exclamation marks');
  return { hard: [...new Set(hard)], soft, score: Math.max(0, 100 - soft.length * 10 - hard.length * 40) };
}
