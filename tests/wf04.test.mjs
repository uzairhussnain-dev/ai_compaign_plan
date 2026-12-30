// Offline tests for WF-04 | Creative Generator: Code nodes, render job, and the real host renderer.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT, findChromium, readJson } from '../scripts/lib/project.mjs';
import { checkJob, unpackJobs } from '../scripts/lib/render-jobs.mjs';

const json = (p) => readJson(join(ROOT, p));
const text = (p) => readFileSync(join(ROOT, p), 'utf8');
const WF = Object.fromEntries([['2', 'WF-02-ai-marketing-strategist'], ['3', 'WF-03-ai-content-generator'], ['4', 'WF-04-creative-generator']].map(([k, f]) => [k, json(`workflows/${f}.json`)]));
const codeOf = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const brand = json('config/brand.json');
const configDocs = [{ data: brand }, { data: json('config/settings.json') }];
const TEMPLATE_FILES = ['templates/_shared/base.css', 'templates/_shared/logo.svg', 'templates/_shared/motif.svg', 'templates/carousel/slide.html', 'templates/feed-post/feed-post.html', 'templates/manifest.json', 'templates/reels/reel-cover.html', 'templates/story/story.html'];
let chromium = null;
try { chromium = findChromium(); } catch { /* render tests are skipped */ }
const tmp = mkdtempSync(join(tmpdir(), 'wf04-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

async function runCode(code, { input = [], nodes = {} } = {}) {
  const wrap = (arr) => ({ all: () => arr.map((j) => ({ json: j })), first: () => ({ json: arr[0] }), isExecuted: true });
  const $ = (n) => (n in nodes ? wrap(nodes[n]) : { isExecuted: false, all: () => { throw new Error(`${n} not executed`); }, first: () => { throw new Error(`${n} not executed`); } });
  const fn = vm.runInNewContext(`(async function($input, $, $workflow){\n${code}\n})`, {});
  return JSON.parse(JSON.stringify((await fn(wrap(input), $, { name: WF[4].name })).map((i) => i.json)));
}

const campaign = { campaign_id: 'CMP-20991215-0a1b2c3d', status: 'content_ready', created_at: '2026-12-12T12:00:00.000+05:00' };
const loaded = { 'Parse Config JSON': configDocs, 'Read Template Files': TEMPLATE_FILES.map((f) => ({ fileName: f.split('/').pop() })), 'Parse Template Text': TEMPLATE_FILES.map((f) => ({ data: text(f) })) };
const prepare = async (input, over = {}) => (await runCode(codeOf(WF[4], 'Prepare Creative Run'), { nodes: { ...loaded, ...over, ...(input ? { 'Receive Creative Request': [input] } : {}) } }))[0];
const check = async (run, rows) => (await runCode(codeOf(WF[4], 'Check Campaign'), { input: [{ rows }], nodes: { 'Prepare Creative Run': [run] } }))[0];

// Real content: WF-02's template calendar, then WF-03's template posts.
const { calendar, content } = await (async () => {
  const cc = { 'Check Campaign': [{ campaign: { ...campaign, start_date: '2099-12-15', duration_days: 5 } }], 'Parse Config JSON': configDocs };
  const [t] = await runCode(codeOf(WF[2], 'Build Template Strategy'), { input: [{ use_ai: false }] });
  const [n] = await runCode(codeOf(WF[2], 'Normalize Strategy'), { input: [t], nodes: cc });
  const [c] = await runCode(codeOf(WF[3], 'Assemble Content'), { input: [{}], nodes: { ...cc, 'Prepare Content Run': [{ ai: { enabled: false, prompt_version: 'v1' } }], 'Plan Content': [{ slots: n.calendar_rows }], 'Read Existing Content': [{ rows: [] }] } });
  return { calendar: n.calendar_rows.map((r) => ({ ...r, status: 'content_generated' })), content: c.rows };
})();

async function plan({ rows = content, slots = calendar, assets = [], manifest = { error: 'No file(s) found' }, prefix = 'mkt_', docs } = {}) {
  const run = await prepare({ campaign_id: campaign.campaign_id, table_prefix: prefix });
  const nodes = { 'Parse Config JSON': docs ?? configDocs, 'Prepare Creative Run': [run], 'Check Campaign': [await check(run, [campaign])], 'Read Content': [{ rows }], 'Read Calendar': [{ rows: slots }], 'Read Existing Assets': [{ rows: assets }] };
  return (await runCode(codeOf(WF[4], 'Plan Creatives'), { input: [manifest], nodes }))[0];
}
const render = (dir, ...args) => execFileSync(process.execPath, [join(ROOT, 'scripts/render.mjs'), ...args], { env: { ...process.env, GENERATED_DIR: dir }, stdio: 'pipe', encoding: 'utf8' });
const manifestOf = (dir) => ({ data: readJson(join(dir, campaign.campaign_id, 'render-manifest.json')) });

test('10 posts become 18 creatives with exact sizes, templates and paths', async () => {
  const p = await plan();
  assert.equal(p.ready, true, p.errors.join('; '));
  assert.deepEqual([p.counts.posts, p.counts.assets, p.counts.created, p.counts.ready_to_render], [10, 18, 18, 18]);
  const sizes = {};
  for (const r of p.rows) {
    sizes[`${r.asset_type} ${r.width}x${r.height}`] = (sizes[`${r.asset_type} ${r.width}x${r.height}`] || 0) + 1;
    assert.equal(r.html_path, `${campaign.campaign_id}/html/${r.asset_id}.html`);
    assert.deepEqual([r.png_path, r.png_sha256, r.drive_file_id, r.render_status], [null, null, null, 'ready_to_render']);
    assert.match(r.created_at, /\+05:00$/);
  }
  assert.deepEqual(sizes, { 'feed 1080x1350': 1, 'carousel_slide 1080x1350': 10, 'story 1080x1920': 5, 'reel_cover 1080x1920': 2 });
  assert.ok(p.rows.some((r) => r.asset_id === `AST-CNT-CAL-${campaign.campaign_id}-D4-02-v1-feed-01`));
  assert.equal(new Set(p.rows.map((r) => r.asset_id)).size, 18);
  assert.deepEqual(p.warnings, []);
  assert.ok(JSON.parse(p.job_json).assets.every((a) => a.html.includes(brand.brand_name)));
  const docs = structuredClone(configDocs);
  docs[0].data.brand_name = 'BRAND_NAME_PLACEHOLDER';
  assert.ok((await plan({ docs })).warnings.some((w) => w.includes('placeholder brand name')));
  const job = checkJob(JSON.parse(p.job_json));
  assert.equal(job.assets.length, 18);
  for (const a of job.assets) assert.doesNotMatch(a.html, /<script|\{\{|undefined|>null</i);
});

test('no cut-off cover titles, and question stories contain their answer', async () => {
  const html = Object.fromEntries(JSON.parse((await plan()).job_json).assets.map((a) => [a.asset_id.split('-').slice(-5).join('-'), a.html]));
  const headline = (h) => h.match(/<h1[^>]*>([^<]*)<\/h1>/)[1];
  for (const h of Object.values(html)) assert.doesNotMatch(headline(h), /…/);
  assert.equal(headline(html['D3-02-v1-carousel-01']), 'Where leads get lost: from Instagram DMs to one simple follow-up list (example)');
  assert.match(html['D2-01-v1-story-01'], /With quick replies you still tap send\. Automation sends the message for you\./);
  assert.match(html['D1-01-v1-story-01'], /Reply with your answer/);
});

test('logo: same file as assets/brand, plain shapes only, on every design', async () => {
  const logo = text('templates/_shared/logo.svg');
  assert.equal(logo, text(brand.visual.logo.file));
  assert.doesNotMatch(logo, /<script|<image|<foreignObject|\son\w+=|href=|url\((?!#)/i);
  for (const a of JSON.parse((await plan()).job_json).assets) assert.ok(a.html.includes(`<span class="logo">${logo}`), a.asset_id);
});

test('re-runs: unchanged rows are not saved again, partly saved rows are completed', async () => {
  const first = await plan();
  const again = await plan({ assets: first.rows });
  assert.deepEqual([again.has_rows, again.counts.skipped_unchanged, again.pending], [false, 18, 18]);
  const partial = await plan({ assets: first.rows.slice(0, 5) });
  assert.deepEqual([partial.counts.created, partial.counts.skipped_unchanged], [13, 5]);
});

test('empty content, content under review and skipped slots', async () => {
  assert.match((await plan({ rows: [] })).errors[0], /has no content in mkt_generated_content; run WF-03 first/);
  assert.match((await plan({ rows: content.map((c) => ({ ...c, status: 'needs_review' })) })).errors[0], /none of the 10 posts .* is validated or approved/);
  const some = await plan({ rows: content.map((c, i) => (i ? c : { ...c, status: 'needs_review' })) });
  assert.equal(some.counts.posts, 9);
  assert.ok(some.warnings.some((w) => w.startsWith('1 post(s) skipped')));
});

test('input, campaign and template file checks', async () => {
  for (const [input, want] of [[{ campaign_id: '../../etc' }, 'not a valid campaign ID'], [{ table_prefix: 'X' }, 'is invalid']]) assert.ok((await prepare(input)).errors.join().includes(want));
  const missing = await prepare(null, { 'Read Template Files': loaded['Read Template Files'].slice(1), 'Parse Template Text': loaded['Parse Template Text'].slice(1) });
  assert.ok(missing.errors.includes('template file base.css could not be read'));
  const run = await prepare(null);
  assert.equal(run.valid, true, run.errors.join('; '));
  assert.match((await check(run, [])).errors[0], /run WF-03 first/);
  assert.match((await check(run, [{ ...campaign, status: 'cancelled' }])).errors[0], /is cancelled/);
  const t = await check(await prepare({ campaign_id: campaign.campaign_id, table_prefix: 'test_' }), [campaign]);
  assert.deepEqual([t.dir, t.job_file], [`_test/${campaign.campaign_id}`, `_test-${campaign.campaign_id}.render-job.json`]);
});

test('text can never inject HTML or template tags', async () => {
  const evil = '<img src=x onerror=alert(1)> {{{shared_css}}} {{brand_name}}';
  const p = await plan({ rows: content.map((c) => ({ ...c, hook: evil, cta: '<b>{{x}}</b>', carousel_slides: c.carousel_slides && JSON.stringify([1, 2, 3].map(() => ({ title: evil, body: evil }))) })) });
  for (const a of JSON.parse(p.job_json).assets) {
    assert.doesNotMatch(a.html, /<img|<b>/);
    assert.ok(a.html.includes('&lt;img'));
  }
});

test('render jobs can only write HTML inside their own campaign folder', async () => {
  const good = JSON.parse((await plan()).job_json);
  const bad = [
    (j) => { j.dir = '../outside'; },
    (j) => { j.dir = '/tmp/x'; },
    (j) => { j.assets[0].asset_id = 'AST-../../x'; },
    (j) => { j.assets[0].html_path = '../../evil.html'; },
    (j) => { j.assets[0].width = 5000; },
    (j) => { j.assets[0].html += '<!-- changed -->'; },
    (j) => { delete j.schema_version; },
  ];
  for (const change of bad) {
    const j = structuredClone(good);
    change(j);
    assert.throws(() => checkJob(j));
  }
  const dir = mkdtempSync(join(tmp, 'jobs-'));
  writeFileSync(join(dir, `${campaign.campaign_id}.render-job.json`), JSON.stringify(good));
  assert.deepEqual(unpackJobs(dir), { jobs: 1, written: 18, unchanged: 0 });
  assert.deepEqual(unpackJobs(dir), { jobs: 1, written: 0, unchanged: 18 });
  assert.equal(readdirSync(join(dir, campaign.campaign_id, 'html')).length, 18);
});

test('full loop with the real renderer: ready_to_render, rendered, brand change, failure', { skip: !chromium && 'no Chromium available', timeout: 120000 }, async () => {
  const dir = mkdtempSync(join(tmp, 'loop-'));
  const jobFile = join(dir, `${campaign.campaign_id}.render-job.json`);
  const first = await plan();
  writeFileSync(jobFile, first.job_json);
  render(dir);
  const manifest = manifestOf(dir);
  assert.equal(manifest.data.files.length, 18);
  for (const f of manifest.data.files) assert.deepEqual(f.qa_issues, [], f.png);
  const done = await plan({ assets: first.rows, manifest });
  assert.deepEqual([done.counts.rendered, done.counts.updated, done.pending, done.needs_job], [18, 18, 0, false]);
  assert.equal(done.new_campaign_status, 'creatives_ready');
  assert.equal(done.mark_filter.length, 10);
  for (const r of done.rows) assert.ok(existsSync(join(dir, r.png_path)) && /^[0-9a-f]{64}$/.test(r.png_sha256));
  assert.equal((await plan({ assets: done.rows, manifest })).has_rows, false);
  assert.match(render(dir), /Nothing to render/);

  // A new brand name sends every design back, without new rows.
  const docs = structuredClone(configDocs);
  docs[0].data.brand_name = 'Example Studio';
  const renamed = await plan({ assets: done.rows, manifest, docs });
  assert.deepEqual([renamed.counts.created, renamed.counts.updated, renamed.counts.ready_to_render], [0, 18, 18]);
  assert.ok(renamed.rows.every((r) => r.png_path === null && r.png_sha256 === null));

  // One edited post only affects its own image.
  const edited = await plan({ assets: done.rows, manifest, rows: content.map((c) => (c.format === 'feed_post' ? { ...c, hook: 'An edited headline' } : c)) });
  assert.deepEqual([edited.counts.updated, edited.counts.rendered, edited.counts.ready_to_render], [1, 17, 1]);

  const failing = structuredClone(manifest);
  const [f] = failing.data.files.splice(0, 1);
  failing.data.failed = [{ html: f.html, html_sha256: f.html_sha256, error: 'test failure' }];
  const failedPlan = await plan({ assets: first.rows, manifest: failing });
  assert.equal(failedPlan.counts.failed, 1);
  assert.equal(failedPlan.new_campaign_status, 'content_ready');
});

test('worst-case text lengths still fit every design', { skip: !chromium && 'no Chromium available', timeout: 120000 }, async () => {
  const fill = (n) => 'Automation conversations management workflow '.repeat(8).slice(0, n).trim();
  // The headline font changes at 38 and 70 characters, so each step is checked at its longest.
  const one = (format, hookLength, points) => {
    const c = content.find((x) => x.format === format);
    const key = `${format.replace('_', '')}${hookLength}${points ? 'p' : ''}`;
    return {
      ...c,
      calendar_id: `${c.calendar_id}-${key}`,
      content_id: `${c.content_id}-${key}`,
      hook: fill(hookLength),
      cta: fill(40),
      caption: [fill(hookLength), fill(300), ...(points ? [`• ${fill(60)}: x\n• ${fill(60)}: x\n• ${fill(60)}: x`] : [])].join('\n\n'),
      carousel_slides: format === 'carousel' ? JSON.stringify(Array.from({ length: 3 }, (_, i) => ({ title: i === 0 && hookLength > 60 ? `${fill(59)}…` : fill(Math.min(60, hookLength)), body: fill(260) }))) : null,
    };
  };
  const rows = [38, 70, 90].flatMap((n) => [one('feed_post', n, true), one('feed_post', n, false), one('story', n, false), one('reel', n, false), one('carousel', n, false)]);
  const slots = rows.map((r) => ({ ...calendar.find((s) => r.calendar_id.startsWith(s.calendar_id)), calendar_id: r.calendar_id }));
  const p = await plan({ rows, slots });
  assert.equal(p.counts.assets, 21);
  const dir = mkdtempSync(join(tmp, 'long-'));
  writeFileSync(join(dir, `${campaign.campaign_id}.render-job.json`), p.job_json);
  render(dir);
  const issues = manifestOf(dir).data.files.filter((f) => f.qa_issues.length).map((f) => `${f.png.split('-v1-').pop()}: ${f.qa_issues.join()}`);
  assert.deepEqual(issues, []);
});

test('renderer refuses a tampered job and renders nothing', () => {
  const dir = mkdtempSync(join(tmp, 'bad-'));
  writeFileSync(join(dir, 'x.render-job.json'), JSON.stringify({ schema_version: 1, dir: '../x', assets: [] }));
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/render.mjs')], { env: { ...process.env, GENERATED_DIR: dir }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not a WF-04 render job/);
});

test('WF-04 wiring: inactive, WF-99, no host commands, writes only the render job', () => {
  assert.equal(WF[4].active, false);
  assert.equal(WF[4].settings.errorWorkflow, 'Wf99ErrorHandler');
  const types = WF[4].nodes.map((n) => n.type);
  assert.ok(!types.some((t) => /executeCommand|localFileTrigger|ssh/i.test(t)));
  const writes = WF[4].nodes.filter((n) => n.type.endsWith('readWriteFile') && n.parameters.operation === 'write');
  assert.deepEqual(writes.map((n) => n.parameters.fileName), ["=/home/node/.n8n-files/generated/{{ $('Check Campaign').first().json.job_file }}"]);
});
