import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engine, loadProject, buildFromFixture, P, readJson } from '../scripts/lib/project.mjs';
import { join } from 'node:path';

const { renderTemplate, brandCss, buildCreative } = engine;

test('escapes HTML in values (AI text can never inject markup)', () => {
  assert.equal(renderTemplate('<p>{{x}}</p>', { x: '<script>alert(1)</script>&"\'' }), '<p>&lt;script&gt;alert(1)&lt;/script&gt;&amp;&quot;&#39;</p>');
});

test('raw placeholders only allowed for trusted partials', () => {
  assert.throws(() => renderTemplate('{{{headline}}}', { headline: '<b>x</b>' }), /not allowed/);
  assert.equal(renderTemplate('{{{shared_css}}}', { shared_css: 'a>b' }), 'a>b');
});

test('sections, inverted sections and @index', () => {
  const t = '{{#has}}<ul>{{#items}}<li>{{@index}}.{{name}}</li>{{/items}}</ul>{{/has}}{{^none}}empty{{/none}}';
  assert.equal(renderTemplate(t, { has: true, items: [{ name: 'a' }, { name: 'b' }], none: [] }), '<ul><li>1.a</li><li>2.b</li></ul>empty');
  assert.equal(renderTemplate('{{#l}}[{{.}}]{{/l}}', { l: ['x', 'y'] }), '[x][y]');
});

test('unresolved tags are an error', () => {
  assert.throws(() => renderTemplate('{{#a}}x', { a: true }), /Unresolved/);
});

test('brandCss sanitises colours and fonts', () => {
  const b = readJson(join(P.config, 'brand.json'));
  const bad = JSON.parse(JSON.stringify(b));
  bad.visual.colors.primary = 'red;}</style><script>';
  bad.visual.typography.heading_family = "Inter'</style>";
  const css = brandCss(bad, { width: 1080, height: 1350 });
  assert.ok(!css.includes('<') && !css.includes('script'));
  assert.match(css, /--c-primary:#000000/);
});

test('missing required field and over-long field are rejected', () => {
  const p = loadProject();
  const t = p.templates['feed-post/feed-post'];
  const args = { entry: t.entry, templateHtml: t.html, sharedCss: p.sharedCss, motifSvg: p.motifSvg, logoSvg: p.logoSvg, brand: p.brand };
  assert.throws(() => buildCreative({ ...args, fields: { eyebrow: 'x', cta: 'y' } }), /missing required field\(s\): headline/);
  assert.throws(() => buildCreative({ ...args, fields: { eyebrow: 'x', cta: 'y', headline: 'h'.repeat(111) } }), /exceeds 110/);
});

test('every sample fixture builds to a complete HTML document with the right size tag', () => {
  const p = loadProject();
  const fx = readJson(join(P.fixtures, 'sample-creatives.json'));
  for (const item of fx.items) {
    const html = buildFromFixture(p, item);
    const e = p.templates[item.template_id].entry;
    assert.match(html, /^<!DOCTYPE html>/);
    assert.ok(html.includes(`<meta name="render:size" content="${e.width}x${e.height}">`), item.name);
    assert.ok(html.includes(p.brand.brand_name), item.name);
    assert.ok(!/<script/i.test(html), `${item.name} must not contain scripts`);
  }
});
