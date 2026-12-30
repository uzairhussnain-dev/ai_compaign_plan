// Offline tests for WF-05 | Content Approval and Publishing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { deflateSync } from 'node:zlib';
import { P, ROOT, readJson, sha256 } from '../scripts/lib/project.mjs';
import { packageProblems } from '../scripts/check-package.mjs';

const json = (p) => readJson(join(ROOT, p));
const WF = Object.fromEntries([['2', 'WF-02-ai-marketing-strategist'], ['3', 'WF-03-ai-content-generator'], ['5', 'WF-05-content-approval-publishing']].map(([k, f]) => [k, json(`workflows/${f}.json`)]));
const node = (n) => WF[5].nodes.find((x) => x.name === n);
const codeOf = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const configDocs = [{ data: json('config/brand.json') }, { data: json('config/settings.json') }];
const tmp = mkdtempSync(join(tmpdir(), 'wf05-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

async function runCode(code, { input = [], nodes = {} } = {}) {
  const wrap = (arr) => ({ all: () => arr.map((j) => ({ json: j })), first: () => ({ json: arr[0] }), isExecuted: true });
  const $ = (n) => (n in nodes ? wrap(nodes[n]) : { isExecuted: false, all: () => { throw new Error(`${n} not executed`); }, first: () => { throw new Error(`${n} not executed`); } });
  const fn = vm.runInNewContext(`(async function($input, $, $workflow){\n${code}\n})`, {});
  return JSON.parse(JSON.stringify((await fn(wrap(input), $, { name: WF[5].name })).map((i) => i.json)));
}

const ID = 'CMP-20991215-0a1b2c3d';
const campaign = { campaign_id: ID, campaign_name: 'Pilot', status: 'creatives_ready', created_at: '2026-12-12T12:00:00.000+05:00' };
const { calendar, content } = await (async () => {
  const cc = { 'Check Campaign': [{ campaign: { ...campaign, start_date: '2099-12-15', duration_days: 5 } }], 'Parse Config JSON': configDocs };
  const [t] = await runCode(codeOf(WF[2], 'Build Template Strategy'), { input: [{ use_ai: false }] });
  const [n] = await runCode(codeOf(WF[2], 'Normalize Strategy'), { input: [t], nodes: cc });
  const [c] = await runCode(codeOf(WF[3], 'Assemble Content'), { input: [{}], nodes: { ...cc, 'Prepare Content Run': [{ ai: { enabled: false, prompt_version: 'v1' } }], 'Plan Content': [{ slots: n.calendar_rows }], 'Read Existing Content': [{ rows: [] }] } });
  return { calendar: n.calendar_rows.map((r) => ({ ...r, status: 'creative_ready' })), content: c.rows };
})();
const hashOf = (asset) => sha256(Buffer.from(asset));
const assets = content.flatMap((c) => {
  const kind = { feed_post: 'feed', carousel: 'carousel', story: 'story', reel: 'reel' }[c.format];
  const n = c.format === 'carousel' ? JSON.parse(c.carousel_slides).length : 1;
  return Array.from({ length: n }, (_, i) => {
    const asset_id = `AST-${c.content_id}-${kind}-0${i + 1}`;
    return { asset_id, content_id: c.content_id, campaign_id: ID, width: 1080, height: kind === 'feed' || kind === 'carousel' ? 1350 : 1920, png_path: `${ID}/png/${asset_id}.png`, png_sha256: hashOf(asset_id), render_status: 'rendered' };
  });
});
const disk = (list = assets) => list.map((a) => ({ fileName: `${a.asset_id}.png`, sha256: a.png_sha256 }));
const prepare = async (input, over = {}) => (await runCode(codeOf(WF[5], 'Prepare Review Run'), { nodes: { 'Parse Config JSON': configDocs, 'Manual Run Input': [input ?? {}], ...over } }))[0];
const base = { campaign_id: ID, table_prefix: 'test_', test_override: { allow_placeholder_brand: true } };

async function review(input, { logs = [], rows = content, images = assets, files, docs = configDocs } = {}) {
  const run = await prepare({ ...base, ...input }, { 'Parse Config JSON': docs });
  assert.equal(run.valid, true, run.errors.join('; '));
  const [cc] = await runCode(codeOf(WF[5], 'Check Campaign'), { input: [{ rows: [campaign] }], nodes: { 'Prepare Review Run': [run] } });
  const nodes = { 'Prepare Review Run': [run], 'Check Campaign': [cc], 'Read Content': [{ rows }], 'Read Calendar': [{ rows: calendar }], 'Read Assets': [{ rows: images }], 'Read Publishing Logs': [{ rows: logs }] };
  const [r] = await runCode(codeOf(WF[5], 'Review Posts'), { input: files ?? disk(images), nodes });
  return { ...r, pkg: JSON.parse(r.package_json), nodes };
}
const merge = (logs, rows) => [...new Map([...logs, ...rows].map((r) => [r.publish_key, r])).values()];

test('input checks: defaults, named posts, unsupported values', async () => {
  const d = await prepare(node('Manual Run Input').parameters.jsonOutput && JSON.parse(node('Manual Run Input').parameters.jsonOutput));
  assert.deepEqual([d.valid, d.action, d.table_prefix, d.brand_blocked], [true, 'list_pending', 'mkt_', false]);
  assert.deepEqual((await prepare({ action: 'approve', post_ids: ' D1-01, D1-02 ,D1-01' })).post_ids, ['D1-01', 'D1-02']);
  for (const [input, want] of [
    [{ action: 'publish_now' }, 'is not supported'],
    [{ action: 'approve' }, 'approve needs post_ids'],
    [{ action: 'reject', post_ids: [] }, 'reject needs post_ids'],
    [{ action: 'mark_published' }, 'mark_published needs post_ids'],
    [{ action: 'approve', post_ids: ['../x'] }, 'post_ids must be a list'],
    [{ action: 'approve', post_ids: { a: 1 } }, 'post_ids must be a list'],
    [{ campaign_id: 'x' }, 'not a valid campaign ID'],
    [{ approval_notes: 'x'.repeat(501) }, 'at most 500'],
    [{ test_override: { allow_placeholder_brand: true } }, 'only allowed with table_prefix "test_"'],
    [{ table_prefix: 'test_', test_override: { skip_approval: true } }, 'test_override.skip_approval is not supported'],
  ]) {
    const r = await prepare(input);
    assert.equal(r.valid, false, JSON.stringify(input));
    assert.ok(r.errors.join(' ').includes(want), r.errors.join(' '));
  }
});

test('refuses to run when a setting would allow automatic publishing', async () => {
  for (const change of [(p) => { p.auto_publish = true; }, (p) => { p.require_approval = false; }, (p) => { p.instagram_graph_api.enabled = true; }, (p) => { p.mode = 'instagram_graph_api'; }]) {
    const docs = structuredClone(configDocs);
    change(docs[1].data.publishing);
    assert.match((await prepare({}, { 'Parse Config JSON': docs })).errors.join(), /must keep manual_meta_business_suite/);
  }
});

test('list_pending is read-only and shows what you need to decide', async () => {
  const r = await review({});
  assert.deepEqual([r.allowed, r.has_rows, r.write_package, r.counts.states.pending], [true, false, false, 10]);
  const p = r.posts.find((x) => x.post === 'D1-02');
  assert.equal(p.images.length, 5);
  assert.equal(p.scheduled_for, '2099-12-15T19:00:00+05:00');
  assert.ok(p.caption && p.cta && p.hashtags.length && p.alt_text);
});

test('approve, package, publish: one row per post, nothing repeated', async () => {
  const a = await review({ action: 'approve', post_ids: ['D1-02', 'D2-02'], approval_notes: 'ok' });
  assert.equal(a.rows.length, 2);
  assert.equal(a.write_package, false, 'approval alone never writes a package');
  for (const r of a.rows) {
    assert.deepEqual([r.approval_status, r.publish_status, r.published_at, r.approved_by, r.permalink], ['approved', 'not_started', null, null, null]);
    assert.match(r.approved_at, /\+05:00$/);
  }
  let logs = a.rows;
  assert.equal((await review({ action: 'approve', post_ids: ['D1-02'] }, { logs })).has_rows, false);

  const p = await review({ action: 'prepare_package' }, { logs });
  assert.deepEqual([p.rows.length, p.counts.in_package, p.write_package], [2, 2, true]);
  assert.deepEqual(p.pkg.posts.map((x) => x.post), ['D1-02', 'D2-02']);
  assert.deepEqual(p.pkg.posts[0].images.map((i) => i.file), [1, 2, 3, 4, 5].map((n) => `assets/generated/${ID}/png/AST-CNT-CAL-${ID}-D1-02-v1-carousel-0${n}.png`));
  assert.equal(p.pkg.posts[0].reel_script, null);
  assert.ok(p.pkg.posts[1].reel_script.scenes.length && p.pkg.posts[1].images[0].role === 'cover');
  assert.ok(p.pkg.posts[0].caption_with_hashtags.endsWith(p.pkg.posts[0].hashtags.join(' ')));
  logs = merge(logs, p.rows);
  const again = await review({ action: 'prepare_package' }, { logs });
  assert.deepEqual([again.has_rows, again.counts.in_package, again.counts.unchanged], [false, 2, 2]);

  const m = await review({ action: 'mark_published', post_ids: ['D1-02'] }, { logs });
  assert.equal(m.rows[0].publish_status, 'published');
  assert.match(m.rows[0].published_at, /\+05:00$/);
  assert.deepEqual(m.pkg.posts.map((x) => x.post), ['D2-02'], 'published posts leave the package');
  logs = merge(logs, m.rows);
  assert.equal(logs.length, 2);
  for (const action of ['prepare_package', 'approve', 'reject', 'mark_published']) {
    const r = await review({ action, post_ids: ['D1-02'] }, { logs });
    assert.equal(r.allowed, false, action);
    assert.match(r.errors[0], /already/);
    assert.deepEqual([r.rows, r.write_package], [[], false]);
  }
});

test('nothing is packaged or published without an approval', async () => {
  assert.match((await review({ action: 'prepare_package' })).errors[0], /no approved posts/);
  assert.match((await review({ action: 'prepare_package', post_ids: ['D1-01'] })).errors[0], /is not approved \(pending\)/);
  assert.match((await review({ action: 'mark_published', post_ids: ['D1-01'] })).errors[0], /not in the approved publishing package/);
  const { rows } = await review({ action: 'approve', post_ids: ['D1-01'] });
  assert.match((await review({ action: 'mark_published', post_ids: ['D1-01'] }, { logs: rows })).errors[0], /not in the approved publishing package \(approved\)/);
  const mixed = await review({ action: 'prepare_package', post_ids: ['D1-01', 'D1-02'] }, { logs: rows });
  assert.deepEqual([mixed.allowed, mixed.rows, mixed.write_package], [false, [], false]);
});

test('rejecting a packaged post takes it out of the package', async () => {
  let { rows: logs } = await review({ action: 'approve', post_ids: ['D1-01', 'D1-02'] });
  logs = merge(logs, (await review({ action: 'prepare_package' }, { logs })).rows);
  const r = await review({ action: 'reject', post_ids: ['D1-01'], approval_notes: 'no' }, { logs });
  assert.deepEqual([r.rows[0].approval_status, r.rows[0].publish_status, r.rows[0].approved_at, r.rows[0].approval_fingerprint], ['rejected', 'not_started', null, null]);
  assert.equal(r.write_package, true);
  assert.deepEqual(r.pkg.posts.map((x) => x.post), ['D1-02']);
  const back = await review({ action: 'approve', post_ids: ['D1-01'] }, { logs: merge(logs, r.rows) });
  assert.equal(back.rows[0].approval_status, 'approved', 'you can change your mind');
});

test('unrendered, missing or changed images block approval and packaging', async () => {
  const d1 = (a) => a.asset_id.includes('-D1-02-');
  const cases = [
    [{ images: assets.map((a) => (a.asset_id.endsWith('D1-02-v1-carousel-03') ? { ...a, render_status: 'ready_to_render', png_path: null, png_sha256: null } : a)) }, /1 of 5 images are not rendered/],
    [{ images: assets.filter((a) => !a.asset_id.endsWith('D1-02-v1-carousel-05')) }, /4 of 5 images exist/],
    [{ images: assets.filter((a) => !d1(a)) }, /0 of 5 images exist/],
    [{ files: disk().filter((f) => !f.fileName.endsWith('D1-02-v1-carousel-02.png')) }, /1 image file\(s\) are missing or changed on disk/],
    [{ files: disk().map((f) => (f.fileName.endsWith('D1-02-v1-carousel-02.png') ? { ...f, sha256: 'x' } : f)) }, /missing or changed on disk/],
    [{ files: [{ error: 'No file(s) found' }] }, /5 image file\(s\) are missing/],
    [{ rows: content.map((c) => ({ ...c, status: 'needs_review' })) }, /did not pass the content checks/],
  ];
  const { rows: logs } = await review({ action: 'approve', post_ids: ['D1-02'] });
  for (const [state, want] of cases) {
    assert.match((await review({ action: 'approve', post_ids: ['D1-02'] }, state)).errors[0], want);
    assert.match((await review({ action: 'prepare_package', post_ids: ['D1-02'] }, { ...state, logs })).errors[0], want);
  }
});

test('a change after approval needs a new approval', async () => {
  let { rows: logs } = await review({ action: 'approve', post_ids: ['D1-01', 'D1-02'] });
  logs = merge(logs, (await review({ action: 'prepare_package' }, { logs })).rows);
  const images = assets.map((a) => (a.asset_id.includes('-D1-01-') ? { ...a, png_sha256: hashOf('new design') } : a));
  assert.equal((await review({}, { logs, images })).counts.states.changed_after_approval, 1);
  assert.match((await review({ action: 'prepare_package', post_ids: ['D1-01'] }, { logs, images })).errors[0], /changed after you approved it/);
  assert.match((await review({ action: 'mark_published', post_ids: ['D1-01'] }, { logs, images })).errors[0], /changed_after_approval/);
  const rest = await review({ action: 'prepare_package' }, { logs, images });
  assert.deepEqual(rest.pkg.posts.map((x) => x.post), ['D1-02']);
  assert.ok(rest.warnings.some((w) => w.startsWith('D1-01 was taken out of the package')));
  const text = content.map((c) => (c.calendar_id.endsWith('D1-01') ? { ...c, cta: 'New button' } : c));
  assert.equal((await review({}, { logs, rows: text })).counts.states.changed_after_approval, 1);
  assert.equal((await review({ action: 'approve', post_ids: ['D1-01'] }, { logs, images })).rows[0].publish_status, 'not_started');
});

test('placeholder brand name or handle blocks packaging, but not approval', async () => {
  const docs = structuredClone(configDocs);
  docs[0].data.handle = '@BRAND_HANDLE_PLACEHOLDER';
  const { rows: logs, allowed } = await review({ action: 'approve', post_ids: ['D1-01'], test_override: null }, { docs });
  assert.equal(allowed, true);
  assert.match((await review({ action: 'prepare_package', test_override: null }, { logs, docs })).errors[0], /brand name is still a placeholder/);
  assert.equal((await review({ action: 'prepare_package' }, { logs, docs })).allowed, true, 'tests may lift it on test_ tables');
  assert.equal((await review({ action: 'prepare_package', test_override: null }, { logs })).allowed, true, 'the real brand name is not blocked');
});

test('package checker compares every file on disk', async () => {
  // Smallest valid PNG header with the right size; the checker reads size and SHA-256 only.
  const png = (w, h, salt) => {
    const b = Buffer.alloc(33);
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b);
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return Buffer.concat([b, deflateSync(Buffer.from(salt))]);
  };
  const images = assets.map((a) => {
    const file = join(tmp, a.png_path);
    const data = png(a.width, a.height, a.asset_id);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
    return { ...a, png_sha256: sha256(data) };
  });
  const { rows: logs } = await review({ action: 'approve', post_ids: ['D1-02', 'D2-02'] }, { images });
  const { pkg } = await review({ action: 'prepare_package' }, { logs, images });
  assert.deepEqual(packageProblems(pkg, tmp), []);
  writeFileSync(join(tmp, images.find((a) => a.asset_id.includes('D2-02')).png_path), png(1080, 1920, 'other'));
  assert.match(packageProblems(pkg, tmp).join(), /D2-02: .* is not the approved image/);
  assert.match(packageProblems({ ...pkg, posts: [...pkg.posts, pkg.posts[0]] }, tmp).join(), /listed twice/);
  assert.match(packageProblems({ ...pkg, posts: [{ ...pkg.posts[0], approved_at: null }] }, tmp).join(), /no approval/);
  assert.match(packageProblems({ ...pkg, posts: [{ ...pkg.posts[0], images: [{ ...pkg.posts[0].images[0], file: 'assets/generated/../../.env' }] }] }, tmp).join(), /does not exist/);
});

test('run result: next step, package path and short post list', async () => {
  const { rows: logs } = await review({ action: 'approve', post_ids: ['D1-01'] });
  const { nodes, pkg, ...r } = await review({ action: 'prepare_package' }, { logs });
  const [out] = await runCode(codeOf(WF[5], 'Build Run Result'), { nodes: { ...nodes, 'Review Posts': [r] } });
  assert.deepEqual([out.status, out.package_file], ['package_prepared', `assets/generated/_test-${ID}.publishing-package.json`]);
  assert.match(out.next_step, /mark_published/);
  assert.match(out.message, /package_prepared: D1-01 \(9 waiting for review, 1 approved/);
});

test('WF-05 wiring: inactive, WF-99, no network calls, only the package file is written', () => {
  assert.equal(WF[5].active, false);
  assert.equal(WF[5].settings.errorWorkflow, 'Wf99ErrorHandler');
  assert.ok(!WF[5].nodes.some((n) => /httpRequest|facebook|instagram|webhook|executeCommand/i.test(n.type)));
  assert.doesNotMatch(JSON.stringify(WF[5]), /graph\.facebook|graph\.instagram/);
  const writes = WF[5].nodes.filter((n) => n.type.endsWith('readWriteFile') && n.parameters.operation === 'write');
  assert.deepEqual(writes.map((n) => n.parameters.fileName), ["=/home/node/.n8n-files/generated/{{ $('Check Campaign').first().json.package_file }}"]);
  assert.ok(P.generated && readFileSync(join(ROOT, '.gitignore'), 'utf8').includes('assets/generated/*'));
});
