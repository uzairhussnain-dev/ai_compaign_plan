// Offline tests for WF-06 | Ad Performance Monitoring. All numbers are fictional.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT, readJson } from '../scripts/lib/project.mjs';

const WF = readJson(join(ROOT, 'workflows/WF-06-ad-performance.json'));
const codeOf = (n) => WF.nodes.find((x) => x.name === n).parameters.jsCode;
const settings = { data: readJson(join(ROOT, 'config/settings.json')) };
const plain = (v) => JSON.parse(JSON.stringify(v));
const lib = (() => { const c = {}; vm.runInNewContext(readFileSync(join(ROOT, 'workflows/src/_shared/ads-csv.js'), 'utf8') + '\nthis.out={parseCsv,adDate,adNumber,readAdsFile};', c); return c.out; })();
const fixture = (d) => readdirSync(join(ROOT, 'tests/fixtures/ads', d)).sort().map((n) => ({ name: n, text: readFileSync(join(ROOT, 'tests/fixtures/ads', d, n), 'utf8') }));

async function runCode(name, { input = [], nodes = {} } = {}) {
  const wrap = (arr) => ({ all: () => arr.map((j) => ({ json: j })), first: () => ({ json: arr[0] }), isExecuted: true });
  const $ = (n) => (n in nodes ? wrap(nodes[n]) : { isExecuted: false, first: () => { throw new Error(n); }, all: () => { throw new Error(n); } });
  const fn = vm.runInNewContext(`(async function($input, $, $workflow){\n${codeOf(name)}\n})`, {});
  return plain((await fn(wrap(input), $, { name: WF.name })).map((i) => i.json))[0];
}
const campaign = { campaign_id: 'CMP-20991215-0a1b2c3d', status: 'creatives_ready', start_date: '2099-12-15', end_date: '2099-12-19', budget_total: 2000, created_at: '2026-12-12T12:00:00.000+05:00' };
const content = [{ campaign_id: campaign.campaign_id, calendar_id: `CAL-${campaign.campaign_id}-D2-02`, content_id: `CNT-CAL-${campaign.campaign_id}-D2-02-v1` }];
const prepare = (input) => runCode('Prepare Import Run', { nodes: { 'Parse Config JSON': [settings], ...(input ? { 'Receive Import Request': [input] } : {}) } });
const plan = async (files, { existing = [], history = [], camp = campaign } = {}) =>
  runCode('Plan Import', {
    input: files.length ? files.map((f) => ({ data: f.text })) : [{ error: 'x' }],
    nodes: { 'Prepare Import Run': [await prepare(null)], 'Check Campaign': [{ campaign: camp, table_prefix: 'mkt_' }], 'Read Existing Results': [{ rows: existing }], 'Read Content': [{ rows: content }], 'Read Import History': [{ rows: history }], 'Read CSV Files': files.length ? files.map((f) => ({ fileName: f.name })) : [{ error: 'No file(s) found' }] },
  });
const csv = (rows, head = 'Day,Campaign name,Ad name,Amount spent (PKR),Impressions,Reach') => ({ name: 'x.csv', text: [head, ...rows].join('\n') });

test('CSV reader: quotes, separators, line ends, cut-off files', () => {
  assert.deepEqual(plain(lib.parseCsv('\uFEFFa,b\r\n"x, ""y""",2\r\n\r\n')), [['a', 'b'], ['x, "y"', '2']]);
  assert.deepEqual(plain(lib.parseCsv('a;b\n1,5;2')), [['a', 'b'], ['1,5', '2']]);
  assert.deepEqual(plain(lib.parseCsv('a\tb\n"multi\nline"\t2')), [['a', 'b'], ['multi\nline', '2']]);
  assert.throws(() => lib.parseCsv('a,b\n"open,2'), /never closed/);
});

test('numbers and dates: exact or refused, never guessed', () => {
  for (const [v, want] of [['1,234.56', 1234.56], ['0', 0], ['', null], ['-', null], ['—', null], ['N/A', null], ['12', 12]]) assert.equal(lib.adNumber(v), want);
  for (const v of ['1.234,56', '-5', 'about 3', '1,23', '3%', '1e5']) assert.ok(Number.isNaN(lib.adNumber(v)), v);
  assert.equal(lib.adDate('2027-01-04'), '2027-01-04');
  assert.equal(lib.adDate('Jan 4, 2027'), '2027-01-04');
  for (const v of ['01/04/2027', '4.1.2027', '2027-02-30', 'yesterday']) assert.equal(lib.adDate(v), null, v);
});

test('unclear files are refused with a reason you can act on', () => {
  const head = 'Day,Campaign name,Ad name,Amount spent (PKR),Impressions';
  for (const [text, want] of [
    ['', 'the file is empty'],
    ['PK\u0000\u0003', 'export it as CSV, not Excel'],
    ['Name,Phone\na,b', 'is this an Ads Manager CSV export?'],
    ['Campaign name,Ad name,Amount spent (PKR)\na,b,1', 'choose Breakdown > Time > Day'],
    ['Day,Campaign name,Amount spent (PKR)\n2027-01-04,a,1', 'export from the Ads tab'],
    ['Day,Campaign name,Ad name,Amount spent\n2027-01-04,a,b,1', 'the currency is not stated'],
    [`${head}\n01/04/2027,a,b,1,2`, 'is not clear (expected 2027-01-04)'],
    [`${head}\n2027-01-04,a,b,1`, 'has 4 values, but there are 5 columns'],
    [`${head}\n2027-01-04,a,b,1,2.5`, 'should be a whole number'],
    [`${head}\n,,,5,6`, 'no ad rows'],
    ['Day,Day,Campaign name,Ad name,Amount spent (PKR)\n1,2,3,4,5', 'appears twice'],
  ]) assert.ok(lib.readAdsFile(text).errors.join(' | ').includes(want), `${want}: ${lib.readAdsFile(text).errors.join(' | ')}`);
});

test('first import: exact values, empty stays null, linked to the post, totals line skipped', async () => {
  const r = await plan(fixture('day1'));
  assert.equal(r.allowed, true, r.errors.join('; '));
  assert.equal(r.rows.length, 1);
  const row = r.rows[0];
  assert.deepEqual([row.amount_spent, row.reach, row.impressions, row.link_clicks, row.profile_visits, row.cost_per_result_reported], [310.25, 2400, 3100, 12, null, null]);
  assert.equal(row.content_id, content[0].content_id);
  assert.match(row.record_id, /^ADR-2099-12-15-[0-9a-f]{8}$/);
  assert.equal(r.new_campaign_status, 'running');
  assert.deepEqual(r.ignored_columns, ['Frequency']);
  assert.deepEqual(r.missing_days, [], 'future days are not missing');
});

test('later export updates the same day; an imported file never comes back', async () => {
  const first = await plan(fixture('day1'));
  const history = first.file_logs;
  assert.equal((await plan(fixture('day1'), { existing: first.rows, history })).has_files, false);
  const second = await plan(fixture('day2'), { existing: first.rows, history });
  assert.deepEqual([second.counts.rows_new, second.counts.rows_updated, second.counts.files_already_imported, second.counts.rows_outside_dates], [1, 1, 1, 1]);
  assert.equal(second.rows.find((x) => x.report_date === '2099-12-15').record_id, first.rows[0].record_id);
  assert.equal(second.totals.spend, 1650.75);
  assert.ok(second.warnings.some((w) => w.includes('PKR 10.00 spent on those days')));
  const old = await plan(fixture('day1'), { existing: second.rows, history: [...history, ...second.file_logs] });
  assert.deepEqual([old.has_rows, old.totals.spend], [false, 1650.75]);
  const both = await plan(fixture('day2'));
  assert.equal(both.rows.find((x) => x.report_date === '2099-12-15').amount_spent, 400.25, 'two new exports: the later numbers win');
});

test('budget, unlinked ads, double rows, lower spend and other campaigns', async () => {
  const over = await plan([csv(['2099-12-15,T,Ad one,2000,10,5'])]);
  assert.ok(over.warnings.some((w) => w.startsWith('BUDGET: PKR 2000.00 spent, which is 100%')));
  assert.ok(over.warnings.some((w) => w.includes('no post ID such as D2-02: Ad one')));
  assert.equal(over.rows[0].content_id, null);
  const twice = await plan([csv(['2099-12-15,T,D2-02,10,10,5', '2099-12-15,T,D2-02,20,30,5'])]);
  assert.match(twice.errors[0], /remove other breakdowns \(age, placement\)/);
  const a = await plan([csv(['2099-12-15,T,D2-02,50,10,5'])]);
  const lower = await plan([csv(['2099-12-15,T,D2-02,40,10,5'])], { existing: a.rows });
  assert.ok(lower.warnings.some((w) => w.includes('spend went down from 50 to 40')));
  const partly = await plan([csv(['2099-12-15,T,D2-02,50,,5', '2099-12-16,T,D2-02,50,10,5'])]);
  assert.equal(partly.totals.impressions, null, 'no total when a value is missing');
});

test('one bad file stops the whole import, and nothing is written', async () => {
  for (const d of ['usd', 'no-day', 'bad-number']) {
    const r = await plan([...fixture('day1'), ...fixture(d)]);
    assert.deepEqual([r.allowed, r.rows, r.file_logs, r.has_files, r.has_rows], [false, [], [], false, false], d);
  }
  assert.match((await plan([])).errors[0], /no CSV file in assets\/generated\/imports\//);
});

test('test numbers stay in the test folder and tables', async () => {
  assert.deepEqual([(await prepare(null)).folder, (await prepare(null)).table_prefix], ['imports', 'mkt_']);
  assert.equal((await prepare({ table_prefix: 'test_' })).folder, '_test-imports');
  for (const input of [{ test_override: { folder: 'day1' } }, { table_prefix: 'test_', test_override: { folder: '../imports' } }, { table_prefix: 'test_', test_override: { x: 1 } }, { campaign_id: 'x' }]) assert.equal((await prepare(input)).valid, false);
});

test('WF-06 wiring: inactive, WF-99, no network, files are only read', () => {
  assert.equal(WF.active, false);
  assert.equal(WF.settings.errorWorkflow, 'Wf99ErrorHandler');
  assert.ok(!WF.nodes.some((n) => /httpRequest|facebook|webhook|formTrigger|schedule/i.test(n.type)));
  assert.ok(WF.nodes.filter((n) => n.type.endsWith('readWriteFile')).every((n) => n.parameters.operation === 'read'));
});
