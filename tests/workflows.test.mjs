// Offline tests for Phase 3 workflows: generated JSON in sync, static validation
// (including negative cases), and the Code-node logic run in a small n8n-like sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../scripts/lib/project.mjs';
import { build } from '../scripts/build-workflows.mjs';
import { validateAllWorkflows, validateWorkflow, expressionSegments } from '../scripts/validate-workflows.mjs';

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const settings = json('config/settings.json');
const model = json('config/data-model.json');
const WF00 = json('workflows/WF-00-data-access.json');
const WF99 = json('workflows/WF-99-error-handler.json');
const codeOf = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;

// Minimal stand-in for the n8n Code node: $input, $('Node'), $execution.
async function runCode(code, { input = [], nodes = {} } = {}) {
  const wrap = (arr) => ({ all: () => arr.map((j) => ({ json: j })), first: () => ({ json: arr[0] }), isExecuted: true });
  const ctx = {
    $input: wrap(input),
    $: (name) => {
      if (!(name in nodes)) return { isExecuted: false, all: () => { throw new Error(`node ${name} not executed`); }, first: () => { throw new Error(`node ${name} not executed`); } };
      return wrap(nodes[name]);
    },
    $execution: { id: 'test' },
  };
  const fn = vm.runInNewContext(`(async function($input, $, $execution){\n${code}\n})`, {});
  const out = await fn(ctx.$input, ctx.$, ctx.$execution);
  // Round-trip through JSON: objects from the vm realm have foreign prototypes (like n8n's item serialization).
  return JSON.parse(JSON.stringify(out.map((i) => i.json)));
}

const validate = (request) =>
  runCode(codeOf(WF00, 'Validate Request'), {
    input: [{ data: settings }, { data: model }],
    nodes: { 'Receive Data Request': [request] },
  }).then((r) => r[0]);

const campaign = () => ({
  campaign_id: 'CMP-20991201-0000test', campaign_name: 'Test', brand_name: 'BRAND_NAME_PLACEHOLDER', niche: 'AI', platform: 'instagram',
  country: 'PK', target_audience: ['Startups'], objective: 'awareness_engagement', start_date: '2099-12-01', end_date: '2099-12-05',
  duration_days: 5, budget_total: 2000, budget_daily: 400, currency: 'PKR', status: 'initialized', config_hash: 'x',
  created_at: '2026-12-12T12:00:00+05:00', updated_at: '2026-12-12T12:00:00+05:00',
});

test('generated workflow JSON matches its sources', () => {
  assert.deepEqual(build({ check: true }), []);
});

test('all workflow files pass static validation', () => {
  for (const r of validateAllWorkflows()) assert.deepEqual(r.errors, [], `${r.file}: ${r.errors.join('; ')}`);
});

test('validator catches broken workflows', () => {
  const all = new Map([[WF00.id, WF00], [WF99.id, WF99]]);
  const broken = structuredClone(WF00);
  broken.active = true;
  broken.nodes.find((n) => n.name === 'Find Rows').typeVersion = 1;
  broken.nodes.find((n) => n.name === 'Find Rows').parameters.limit = '={{ $json.limit + }}';
  broken.nodes.find((n) => n.name === 'Insert Rows').parameters.dataTableId.value = "={{ $('No Such Node').first().json.x }}";
  broken.connections['Build Response'] = { main: [[{ node: 'Ghost', type: 'main', index: 0 }]] };
  broken.settings.errorWorkflow = WF99.id;
  broken.nodes.find((n) => n.name === 'Update Rows').parameters.filters = { conditions: [] };
  broken.nodes.find((n) => n.name === 'Find Rows').parameters.filters = { conditions: '={{ $json.conditions }}' };
  const { errors } = validateWorkflow(broken, 'x', all);
  const text = errors.join('\n');
  for (const want of ['inactive', 'is not the newest', 'expression syntax error', 'missing node "No Such Node"', 'missing node "Ghost"', 'must not have an error workflow', 'at least one entry', 'matches every row']) {
    assert.ok(text.includes(want), `expected "${want}" in:\n${text}`);
  }
});

test('WF-00 Create Table nodes match the data model column for column', () => {
  const creates = WF00.nodes.filter((n) => n.type === 'n8n-nodes-base.dataTable' && n.parameters.operation === 'create');
  assert.equal(creates.length, model.tables.length);
  for (const t of model.tables) {
    const node = creates.find((n) => n.name === `Create Table ${t.key}`);
    assert.ok(node, `missing Create Table ${t.key}`);
    assert.deepEqual(node.parameters.columns.column, t.columns.map((c) => ({ name: c.name, type: c.type })));
    assert.equal(node.parameters.options.createIfNotExists, true);
    assert.equal(node.executeOnce, true);
  }
});

test('expression splitter handles nested braces and strings', () => {
  assert.deepEqual(expressionSegments("={{ { a: '}}' } }} and {{ $json.x }}").map((s) => s.code), ["{ a: '}}' }", '$json.x']);
  assert.ok(expressionSegments('={{ $json.x ').at(-1).error);
});

test('WF-00 validate: a good insert is normalized', async () => {
  const r = await validate({ action: 'insert', table: 'campaigns', payload: campaign(), options: { table_prefix: 'test_' } });
  assert.equal(r.valid, true, r.errors?.join('; '));
  assert.equal(r.route, 'insert');
  assert.equal(r.physical_table, 'test_campaigns');
  assert.equal(r.pk, 'campaign_id');
  assert.equal(r.rows[0].target_audience, '["Startups"]');
  assert.deepEqual(r.requested_keys, ['CMP-20991201-0000test']);
});

test('WF-00 validate: missing metrics stay null, real zero stays 0', async () => {
  const r = await validate({
    action: 'insert', table: 'ad_analytics', options: { table_prefix: 'test_' },
    payload: { record_id: 'ADR-1', campaign_id: 'CMP-1', report_date: '2099-12-01', meta_campaign_name: 'x', source: 'csv_import', currency: 'PKR', import_batch_id: 'IMP-1', imported_at: '2026-12-12T12:00:00+05:00', amount_spent: '', reach: null, link_clicks: 0, impressions: '1200' },
  });
  assert.equal(r.valid, true, r.errors?.join('; '));
  const row = r.rows[0];
  assert.equal(row.amount_spent, null);
  assert.equal(row.reach, null);
  assert.equal(row.link_clicks, 0);
  assert.equal(row.impressions, 1200);
  assert.equal('profile_visits' in row, false, 'omitted columns are not invented');
});

test('WF-00 validate: rejects bad requests with readable errors', async () => {
  const cases = [
    [{ action: 'list', table: 'customers' }, 'unknown table "customers"'],
    [{ action: 'nuke', table: 'campaigns' }, 'unknown action "nuke"'],
    [{ action: 'insert', table: 'campaigns', payload: { ...campaign(), colour: 'red' } }, 'unknown column "colour"'],
    [{ action: 'insert', table: 'campaigns', payload: { ...campaign(), status: 'live' } }, 'is not one of'],
    [{ action: 'insert', table: 'campaigns', payload: { ...campaign(), campaign_name: ' ' } }, 'required column "campaign_name"'],
    [{ action: 'insert', table: 'campaigns', payload: { ...campaign(), budget_total: '2,000' } }, '"budget_total" must be a number'],
    [{ action: 'insert', table: 'campaigns', payload: { ...campaign(), start_date: '01/12/2099' } }, 'must be an ISO date'],
    [{ action: 'insert', table: 'campaigns', payload: { ...campaign(), id: 5 } }, 'reserved column name'],
    [{ action: 'insert', table: 'campaigns', payload: [campaign(), campaign()] }, 'duplicate campaign_id'],
    [{ action: 'get', table: 'campaigns', filter: { status: 'initialized' } }, 'get needs filter {"campaign_id"'],
    [{ action: 'update', table: 'campaigns', payload: { status: 'running' } }, 'update needs a filter'],
    [{ action: 'update', table: 'campaigns', filter: { status: 'initialized' }, payload: { campaign_id: 'X' } }, 'cannot change the primary key'],
    [{ action: 'drop_test_tables', options: { table_prefix: 'mkt_' } }, 'only works with table_prefix "test_"'],
    [{ action: 'list', table: 'campaigns', options: { table_prefix: 'Bad-Prefix' } }, 'table_prefix "Bad-Prefix" is invalid'],
    [{ action: 'list', table: 'campaigns', filter: { nope: 1 } }, 'unknown column "nope"'],
    [{ action: 'list', table: 'campaigns', options: { limit: 5000 } }, 'options.limit'],
  ];
  for (const [req, want] of cases) {
    const r = await validate(req);
    assert.equal(r.valid, false, `expected rejection for ${JSON.stringify(req).slice(0, 80)}`);
    assert.ok(r.errors.join(' | ').includes(want), `expected "${want}", got: ${r.errors.join(' | ')}`);
  }
});

test('WF-00 validate: one request per call', async () => {
  const r = await runCode(codeOf(WF00, 'Validate Request'), {
    input: [{ data: settings }, { data: model }],
    nodes: { 'Receive Data Request': [{ action: 'list', table: 'campaigns' }, { action: 'list', table: 'campaigns' }] },
  });
  assert.equal(r[0].valid, false);
  assert.match(r[0].errors.join(' '), /exactly one request/);
});

test('WF-00 validate: dates are stored as explicit UTC instants, never left to the server timezone', async () => {
  const r = await validate({ action: 'insert', table: 'campaigns', payload: { ...campaign(), start_date: '2099-12-01', end_date: '2099-12-05', created_at: '2026-12-12T12:00:00+05:00', updated_at: '2026-12-12T12:00' } });
  assert.equal(r.valid, true, r.errors?.join('; '));
  assert.equal(r.rows[0].start_date, '2099-12-01T00:00:00.000Z', 'date-only column = calendar day at UTC midnight');
  assert.equal(r.rows[0].created_at, '2026-12-12T07:00:00.000Z');
  assert.equal(r.rows[0].updated_at, '2026-12-12T07:00:00.000Z', 'a timestamp without offset is Asia/Karachi');
  const ts = await validate({ action: 'insert', table: 'campaigns', payload: { ...campaign(), start_date: '2099-12-01T23:30:00+05:00' } });
  assert.equal(ts.rows[0].start_date, '2099-12-01T00:00:00.000Z', 'a timestamp in a date-only column becomes its Karachi calendar day');
  const late = await validate({ action: 'insert', table: 'campaigns', payload: { ...campaign(), start_date: '2099-12-01T20:30:00Z' } });
  assert.equal(late.rows[0].start_date, '2099-12-02T00:00:00.000Z', '20:30 UTC is already the next day in Karachi');
  const bad = await validate({ action: 'insert', table: 'campaigns', payload: { ...campaign(), start_date: '2099-02-30' } });
  assert.match(bad.errors.join(' '), /is not a real date/);
  const f = await validate({ action: 'list', table: 'campaigns', filter: { start_date: '2099-12-01' } });
  assert.equal(f.conditions[0].keyValue, '2099-12-01T00:00:00.000Z');
});

test('WF-00 build response: *_date as YYYY-MM-DD, timestamps in +05:00', async () => {
  const req = { route: 'read', action: 'list', table: 'campaigns', pk: 'campaign_id', columns: ['campaign_id', 'start_date', 'created_at', 'budget_total'], column_types: { campaign_id: 'string', start_date: 'date', created_at: 'date', budget_total: 'number' }, warnings: [], backend: 'datatable', table_prefix: 'test_', physical_table: 'test_campaigns' };
  const [res] = await runCode(codeOf(WF00, 'Build Response'), { input: [{ id: 1, campaign_id: 'C', start_date: '2099-12-01T00:00:00.000Z', created_at: '2026-12-12T07:00:00.000Z', budget_total: null }], nodes: { 'Validate Request': [req] } });
  assert.deepEqual(res.rows[0], { campaign_id: 'C', start_date: '2099-12-01', created_at: '2026-12-12T12:00:00.000+05:00', budget_total: null });
});

test('data model: date-only columns are exactly the *_date columns', () => {
  for (const t of model.tables) for (const c of t.columns.filter((x) => x.type === 'date')) {
    if (c.example === '' || c.example === null) continue;
    assert.equal(/^\d{4}-\d{2}-\d{2}$/.test(c.example), /_date$/.test(c.name), `${t.key}.${c.name} example ${c.example}`);
  }
});

test('WF-00 validate: log fills id, level and timestamp', async () => {
  const r = await validate({ action: 'log', payload: { workflow: 'WF-01 | Campaign Initialization', execution_id: '42', event: 'started', message: 'ok' } });
  assert.equal(r.valid, true, r.errors?.join('; '));
  assert.equal(r.table, 'execution_log');
  assert.match(r.rows[0].log_id, /^LOG-42-started-[0-9a-f]{8}$/);
  assert.equal(r.rows[0].level, 'info');
  assert.match(r.rows[0].logged_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, 'stored as an explicit UTC instant');
});

test('WF-00 validate: bootstrap lists all 12 tables with prefix', async () => {
  const r = await validate({ action: 'bootstrap', options: { table_prefix: 'test_' } });
  assert.equal(r.valid, true);
  assert.equal(r.table_defs.length, 12);
  assert.ok(r.table_defs.every((t) => t.table_name.startsWith('test_') && t.columns.length > 0));
  assert.equal(r.table_defs.reduce((s, t) => s + t.columns.length, 0), 162);
});

test('WF-00 plan new rows: existing keys are skipped', async () => {
  const req = { pk: 'campaign_id', rows: [{ campaign_id: 'A' }, { campaign_id: 'B' }] };
  const out = await runCode(codeOf(WF00, 'Plan New Rows'), { input: [{ id: 1, campaign_id: 'A' }], nodes: { 'Validate Request': [req] } });
  assert.deepEqual(out, [{ campaign_id: 'B' }]);
  const none = await runCode(codeOf(WF00, 'Plan New Rows'), { input: [{ campaign_id: 'A' }, { campaign_id: 'B' }], nodes: { 'Validate Request': [req] } });
  assert.deepEqual(none, [{ __no_items: true }]);
});

test('WF-00 prepare row updates: only rows matching the filter, keyed by internal id', async () => {
  const req = { rows: [{ status: 'running' }], conditions: [{ keyName: 'campaign_id', condition: 'eq', keyValue: 'A' }], match: 'allConditions', column_types: { campaign_id: 'string', status: 'string' } };
  const table = [{ id: 3, campaign_id: 'A', status: 'initialized' }, { id: 4, campaign_id: 'B', status: 'initialized' }];
  const out = await runCode(codeOf(WF00, 'Prepare Row Updates'), { input: table, nodes: { 'Validate Request': [req] } });
  assert.deepEqual(out, [{ id: 3, status: 'running' }], 'row B must not be touched');
  const none = await runCode(codeOf(WF00, 'Prepare Row Updates'), { input: [{}], nodes: { 'Validate Request': [req] } });
  assert.deepEqual(none, [{ __no_items: true }]);
});

test('WF-00 apply filter: conditions, any/all, empty cells, dates, like, limit', async () => {
  const types = { k: 'string', n: 'number', d: 'date', s: 'string' };
  const table = [
    { id: 1, k: 'A', n: 5, d: '2099-12-01T00:00:00.000Z', s: 'draft' },
    { id: 2, k: 'B', n: null, d: '2099-12-02T00:00:00.000Z', s: 'approved' },
    { id: 3, k: 'C', n: 0, d: '2099-12-03T00:00:00.000Z', s: '' },
  ];
  const run = async (conditions, match = 'allConditions', limit = 50) =>
    (await runCode(codeOf(WF00, 'Apply Filter'), { input: table, nodes: { 'Validate Request': [{ conditions, match, limit, column_types: types }] } })).map((r) => r.k ?? r);
  assert.deepEqual(await run([]), ['A', 'B', 'C']);
  assert.deepEqual(await run([{ keyName: 'k', condition: 'eq', keyValue: 'B' }]), ['B']);
  assert.deepEqual(await run([{ keyName: 'k', condition: 'eq', keyValue: 'NOPE' }]), [{ __no_items: true }]);
  assert.deepEqual(await run([{ keyName: 'n', condition: 'isEmpty' }]), ['B'], 'null is empty, 0 is not');
  assert.deepEqual(await run([{ keyName: 'n', condition: 'gte', keyValue: 0 }]), ['A', 'C'], 'empty cells never match comparisons');
  assert.deepEqual(await run([{ keyName: 'n', condition: 'neq', keyValue: 5 }]), ['C']);
  assert.deepEqual(await run([{ keyName: 'd', condition: 'eq', keyValue: '2099-12-02' }]), ['B'], 'date-only value equals stored UTC midnight');
  assert.deepEqual(await run([{ keyName: 'd', condition: 'gt', keyValue: '2099-12-01T05:00:00+05:00' }]), ['B', 'C']);
  assert.deepEqual(await run([{ keyName: 's', condition: 'like', keyValue: 'dr%' }]), ['A']);
  assert.deepEqual(await run([{ keyName: 's', condition: 'ilike', keyValue: 'APP_OVED' }]), ['B']);
  assert.deepEqual(await run([{ keyName: 'k', condition: 'eq', keyValue: 'A' }, { keyName: 'k', condition: 'eq', keyValue: 'C' }], 'anyCondition'), ['A', 'C']);
  assert.deepEqual(await run([{ keyName: 'k', condition: 'eq', keyValue: 'A' }, { keyName: 'k', condition: 'eq', keyValue: 'C' }]), [{ __no_items: true }]);
  assert.deepEqual(await run([], 'allConditions', 2), ['A', 'B']);
});

test('WF-00 plan test table drops: only test_<model table>', async () => {
  const req = { table_defs: [{ table_name: 'test_campaigns' }, { table_name: 'test_error_log' }] };
  const out = await runCode(codeOf(WF00, 'Plan Test Table Drops'), {
    input: [{ id: 'a', name: 'test_campaigns' }, { id: 'b', name: 'mkt_campaigns' }, { id: 'c', name: 'test_other' }, { id: 'd', name: 'test_error_log' }],
    nodes: { 'Validate Request': [req] },
  });
  assert.deepEqual(out.map((t) => t.name), ['test_campaigns', 'test_error_log']);
});

test('WF-00 build response: model columns only, absent values are null', async () => {
  const req = { route: 'read', action: 'get', table: 'ad_analytics', pk: 'record_id', columns: ['record_id', 'reach', 'link_clicks'], warnings: [], backend: 'datatable', table_prefix: 'test_', physical_table: 'test_ad_analytics' };
  const [res] = await runCode(codeOf(WF00, 'Build Response'), {
    input: [{ id: 7, createdAt: 'x', updatedAt: 'y', record_id: 'ADR-1', link_clicks: 0 }],
    nodes: { 'Validate Request': [req] },
  });
  assert.deepEqual(res.row, { record_id: 'ADR-1', reach: null, link_clicks: 0 });
  assert.equal(res.found, true);
  const [empty] = await runCode(codeOf(WF00, 'Build Response'), { input: [{}], nodes: { 'Validate Request': [req] } });
  assert.equal(empty.found, false);
  assert.equal(empty.row, null);
});

// ---------------------------------------------------------------- WF-99
const fake = (head, n) => head + 'FAKE0TEST'.repeat(8).slice(0, n);
const SECRETS = {
  googleKey: fake('AI' + 'za', 35),
  googleToken: fake('ya' + '29.', 40),
  metaToken: fake('E' + 'AA', 40),
  bearer: fake('tok', 30),
  password: 'hunter2-not-real',
  hex: 'ab'.repeat(20),
  email: 'someone' + '@example.com',
  phone: '+92' + '3001234567',
  jwt: 'eyJ' + 'a'.repeat(12) + '.' + 'b'.repeat(12) + '.' + 'c'.repeat(12),
  urlKey: 'https://example.com/v1?key=' + 'Q'.repeat(20),
  basicAuthUrl: 'https://user:' + 'pa55word' + '@example.com/x',
  pkMobile: '0300-1234567',
};

const redact = (payload) => runCode(codeOf(WF99, 'Extract and Redact Error'), { input: [payload] }).then((r) => r[0]);

test('WF-99 redacts secrets, tokens, credentials and contact details', async () => {
  const message =
    `fail key=${SECRETS.googleKey} Authorization: Bearer ${SECRETS.bearer} t ${SECRETS.googleToken} m ${SECRETS.metaToken} ` +
    `password=${SECRETS.password} h ${SECRETS.hex} e ${SECRETS.email} p ${SECRETS.phone} j ${SECRETS.jwt} u ${SECRETS.urlKey} ` +
    `b ${SECRETS.basicAuthUrl} m2 ${SECRETS.pkMobile} "x-goog-api-key": "abc123secretvalue"`;
  const out = await redact({
    execution: { id: '991', mode: 'trigger', lastNodeExecuted: 'Call Gemini API', error: { message, stack: 'Error: at secretFile.js:1', node: { name: 'Call Gemini API' } } },
    workflow: { id: 'abc', name: 'WF-03 | AI Content Generator' },
  });
  const msg = out.row.error_message;
  for (const [name, value] of Object.entries(SECRETS)) assert.ok(!msg.includes(value), `${name} leaked: ${msg}`);
  assert.ok(!msg.includes('abc123secretvalue'), msg);
  assert.ok(!msg.includes('pa55word'), msg);
  assert.ok(!msg.includes('secretFile'), 'stack trace must not be stored');
  assert.equal(out.row.error_id, 'ERR-991');
  assert.equal(out.row.execution_id, '991');
  assert.equal(out.row.failed_node, 'Call Gemini API');
  assert.equal(out.row.workflow, 'WF-03 | AI Content Generator');
  assert.equal(out.row.execution_mode, 'trigger');
  assert.match(out.row.occurred_at, /\+05:00$/);
  assert.deepEqual(out.options, {});
});

test('WF-99 keeps ordinary error text readable and truncates to 1,000 characters', async () => {
  const out = await redact({ execution: { id: '5', mode: 'cli', error: { message: '429 RESOURCE_EXHAUSTED quota exceeded for model gemini-3.8-flash. ' + 'x '.repeat(900) } }, workflow: { name: 'WF-02 | AI Marketing Strategist' } });
  assert.ok(out.row.error_message.startsWith('429 RESOURCE_EXHAUSTED quota exceeded for model gemini-3.8-flash.'));
  assert.ok(out.row.error_message.length <= 1000);
  assert.ok(out.row.error_message.endsWith('[truncated]'));
});

test('WF-99 handles trigger errors (no execution id) and routes TEST workflows to test_ tables', async () => {
  const out = await redact({ trigger: { mode: 'trigger', error: { message: 'Schedule failed' } }, workflow: { id: 'Wf06x', name: 'TEST | something' } });
  assert.match(out.row.error_id, /^ERR-TRIGGER-Wf06x-\d{14}$/);
  assert.equal(out.row.execution_id, 'trigger');
  assert.deepEqual(out.options, { table_prefix: 'test_' });
  const empty = await redact({});
  assert.match(empty.row.error_message, /Unknown error/);
});

test('WF-99 row passes WF-00 validation for error_log', async () => {
  const out = await redact({ execution: { id: '77', mode: 'integrated', error: { message: 'boom' } }, workflow: { name: 'WF-05 | Content Approval and Publishing' } });
  const r = await validate({ action: 'insert', table: 'error_log', payload: out.row });
  assert.equal(r.valid, true, r.errors?.join('; '));
});
