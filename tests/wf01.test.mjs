// Offline tests for WF-01 | Campaign Initialization (Code-node logic and shared helpers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import Ajv2020 from 'ajv/dist/2020.js';
import { ROOT } from '../scripts/lib/project.mjs';

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const WF01 = json('workflows/WF-01-campaign-initialization.json');
const WF99 = json('workflows/WF-99-error-handler.json');
const codeOf = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const files = ['brand', 'campaign', 'settings', 'data-model'].map((f) => json(`config/${f}.json`));
const schemas = ['brand', 'campaign', 'settings'].map((f) => json(`config/schemas/${f}.schema.json`));

// Load shared helper functions into a sandbox.
function helpers(relPath) {
  const ctx = {};
  vm.runInNewContext(`${read(relPath)}\nthis.out = { ${relPath.includes('sha256') ? 'sha256Hex, stableStringify' : 'schemaErrors'} };`, ctx);
  return ctx.out;
}
const { sha256Hex, stableStringify } = helpers('workflows/src/_shared/sha256.js');
const { schemaErrors } = helpers('workflows/src/_shared/json-schema.js');

async function runCode(code, { input = [], nodes = {} } = {}) {
  const wrap = (arr) => ({ all: () => arr.map((j) => ({ json: j })), first: () => ({ json: arr[0] }), isExecuted: true });
  const $ = (name) => (name in nodes ? wrap(nodes[name]) : { isExecuted: false, all: () => { throw new Error('not executed'); }, first: () => { throw new Error('not executed'); } });
  const fn = vm.runInNewContext(`(async function($input, $, $execution, $workflow){\n${code}\n})`, {});
  const out = await fn(wrap(input), $, { id: '1' }, { name: 'WF-01 | Campaign Initialization' });
  return JSON.parse(JSON.stringify(out.map((i) => i.json)));
}

const configInput = (mutate = {}) => {
  const docs = structuredClone([...files, ...schemas]);
  for (const [i, fn] of Object.entries(mutate)) fn(docs[i]);
  return docs.map((d) => ({ data: d }));
};
const validate = (run, mutate) =>
  runCode(codeOf(WF01, 'Validate Campaign Config'), { input: configInput(mutate), nodes: run ? { 'Receive Run Request': [run] } : {} }).then((r) => r[0]);

test('sha256Hex matches node:crypto, including non-ASCII text', () => {
  for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), 'Pakistan — کاروبار 🚀', 'instagram awareness pilot|2099-12-15|instagram|PK']) {
    assert.equal(sha256Hex(s), createHash('sha256').update(s, 'utf8').digest('hex'), JSON.stringify(s).slice(0, 40));
  }
  assert.equal(stableStringify({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
});

test('schema checker agrees with ajv on the real configs and on broken copies', () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const mutations = [
    (c) => c,
    (c) => ({ ...c, budget_total: 2500 }),
    (c) => ({ ...c, objective: 'sales' }),
    (c) => ({ ...c, duration_days: 0 }),
    (c) => ({ ...c, start_date: '15-12-2099' }),
    (c) => { const x = { ...c }; delete x.currency; return x; },
    (c) => ({ ...c, guardrails: { ...c.guardrails, fabricated_results_allowed: true } }),
    (c) => ({ ...c, target_audience: [] }),
  ];
  for (const m of mutations) {
    const doc = m(structuredClone(files[1]));
    assert.equal(schemaErrors(schemas[1], doc, 'campaign.json').length === 0, ajv.validate(schemas[1], doc), JSON.stringify(doc).slice(0, 80));
  }
  const brandFinal = { ...structuredClone(files[0]), brand_name: 'BRAND_NAME_PLACEHOLDER', status: 'finalized' };
  assert.equal(ajv.validate(schemas[0], brandFinal), false);
  assert.ok(schemaErrors(schemas[0], brandFinal, 'brand.json').some((e) => e.includes('forbidden value')));
  const badColor = structuredClone(files[0]);
  badColor.visual.colors.primary = 'blue';
  assert.equal(ajv.validate(schemas[0], badColor), false);
  assert.ok(schemaErrors(schemas[0], badColor, 'brand.json').length > 0);
  for (const i of [0, 1, 2]) assert.equal(schemaErrors(schemas[i], files[i], 'x').join('; '), '', `real config ${i} must pass`);
  const settingsBad = { ...structuredClone(files[2]), publishing: { ...files[2].publishing, auto_publish: true } };
  assert.equal(schemaErrors(schemas[2], settingsBad, 'settings.json').length > 0, ajv.validate(schemas[2], settingsBad) === false);
});

test('valid run: deterministic id, dates, rows ready for WF-00', async () => {
  const r = await validate({ start_date: '2099-12-15', table_prefix: 'test_' });
  assert.equal(r.valid, true, r.errors?.join('; '));
  const expectedHash = createHash('sha256').update(['instagram awareness pilot - ai & business automation', '2099-12-15', 'instagram', 'PK'].join('|')).digest('hex').slice(0, 8);
  assert.equal(r.campaign_id, `CMP-20991215-${expectedHash}`);
  assert.equal(r.end_date, '2099-12-19');
  assert.equal(r.table_prefix, 'test_');
  const row = r.campaign_row;
  assert.equal(row.budget_daily, 400);
  assert.equal(row.status, 'initialized');
  assert.equal(row.target_audience, '["Small businesses","Startups"]');
  assert.match(row.config_hash, /^[0-9a-f]{64}$/);
  assert.match(row.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+05:00$/);
  assert.ok(r.brand_rows.length >= 20);
  assert.ok(r.brand_rows.some((b) => b.setting_key === 'visual.colors.primary' && b.value_type === 'string'));
  assert.ok(r.brand_rows.some((b) => b.setting_key === 'services' && b.value_type === 'json'));
  assert.ok(r.brand_rows.every((b) => typeof b.setting_value === 'string'));
  assert.deepEqual(r.warnings, []);
  assert.equal(row.brand_name, files[0].brand_name);
  const unnamed = (d) => { d.brand_name = 'BRAND_NAME_PLACEHOLDER'; };
  const placeholder = await validate({ start_date: '2099-12-15', table_prefix: 'test_' }, { 0: unnamed, 1: unnamed });
  assert.ok(placeholder.warnings.some((w) => w.includes('BRAND_NAME_PLACEHOLDER')));
  const again = await validate({ start_date: '2099-12-15', table_prefix: 'test_' });
  assert.equal(again.campaign_id, r.campaign_id);
  assert.equal(again.config_hash, r.config_hash);
  const renamed = await validate({ start_date: '2099-12-15', table_prefix: 'test_', campaign_name: 'Other pilot' });
  assert.notEqual(renamed.campaign_id, r.campaign_id);
});

test('defaults: manual run reads config only, prefix from settings', async () => {
  const r = await validate(null, { 1: (c) => { c.start_date = null; } });
  assert.equal(r.valid, false);
  assert.match(r.errors.join(' '), /start_date is required/);
  const ok = await validate(null, { 1: (c) => { c.start_date = '2099-12-15'; } });
  assert.equal(ok.valid, true, ok.errors?.join('; '));
  assert.equal(ok.table_prefix, 'mkt_');
});

test('invalid configs are rejected with readable errors', async () => {
  const cases = [
    [{ start_date: '2099-12-15', table_prefix: 'test_', overrides: { budget_total: 2500, budget_daily: 500 } }, 'budget_total exceeds cap 2000'],
    [{ start_date: '2020-01-01', table_prefix: 'test_' }, 'is in the past'],
    [{ start_date: '2099-02-30', table_prefix: 'test_' }, 'not a real date'],
    [{ start_date: '2099-12-15', table_prefix: 'test_', overrides: { duration_days: 7, budget_daily: 285 } }, 'duration_days must be 5'],
    [{ start_date: '2099-12-15', table_prefix: 'test_', overrides: { objective: 'sales' } }, 'objective must be "awareness_engagement"'],
    [{ start_date: '2099-12-15', table_prefix: 'test_', overrides: { budget_daily: 450 } }, 'budget_daily must be budget_total / duration_days'],
    [{ start_date: '2099-12-15', table_prefix: 'test_', overrides: { currency: 'USD' } }, 'currency must be PKR'],
    [{ start_date: '2099-12-15', table_prefix: 'test_', overrides: { brand_name: 'Other' } }, 'does not match brand.json'],
    [{ start_date: '2099-12-15', table_prefix: 'test_', overrides: { guardrails: { ads_launch: 'auto', publishing: 'manual_approval_required', max_total_spend: 2000, fabricated_results_allowed: true } } }, 'fabricated_results_allowed'],
    [{ start_date: '2099-12-15', overrides: { budget_total: 100 } }, 'overrides are only allowed with table_prefix "test_"'],
    [{ start_date: '2099-12-15', table_prefix: 'BAD' }, 'table_prefix "BAD" is invalid'],
  ];
  for (const [run, want] of cases) {
    const r = await validate(run);
    assert.equal(r.valid, false, `expected rejection: ${JSON.stringify(run)}`);
    assert.ok(r.errors.join(' | ').includes(want), `expected "${want}" in: ${r.errors.join(' | ')}`);
  }
  const settingsBroken = await validate({ start_date: '2099-12-15', table_prefix: 'test_' }, { 2: (s) => { s.ads.auto_launch = true; } });
  assert.equal(settingsBroken.valid, false);
  const missingFile = await runCode(codeOf(WF01, 'Validate Campaign Config'), { input: configInput().slice(1), nodes: {} });
  assert.match(missingFile[0].errors.join(' '), /brand\.json could not be read/);
});

test('rejection message carries the test tag only for test_ runs', () => {
  const node = WF01.nodes.find((n) => n.name === 'Reject Invalid Config');
  assert.match(node.parameters.errorMessage, /\[table_prefix:test_\]/);
  assert.equal(WF01.settings.errorWorkflow, 'Wf99ErrorHandler');
  assert.equal(WF01.id, 'Di9njXxf9J5ODYGa');
  assert.equal(WF01.active, false);
});

test('WF-99 routes tagged test-run errors to test_ tables and strips the tag', async () => {
  const out = (await runCode(codeOf(WF99, 'Extract and Redact Error'), {
    input: [{ execution: { id: '9', mode: 'integrated', error: { message: '[table_prefix:test_] WF-01 rejected the campaign config: budget_total exceeds cap 2000 (got 2500)' } }, workflow: { name: 'WF-01 | Campaign Initialization' } }],
  }))[0];
  assert.deepEqual(out.options, { table_prefix: 'test_' });
  assert.equal(out.row.error_message, 'WF-01 rejected the campaign config: budget_total exceeds cap 2000 (got 2500)');
  const prod = (await runCode(codeOf(WF99, 'Extract and Redact Error'), { input: [{ execution: { id: '10', error: { message: 'boom' } }, workflow: { name: 'WF-01 | Campaign Initialization' } }] }))[0];
  assert.deepEqual(prod.options, {});
});
