// TEST | WF-01: check every WF-01 response, then what was actually stored.
const cases = $('Build Test Cases').all().map((i) => i.json);
const results = $('Run WF-01').all().map((i) => i.json);
const read = (name) => $(name).first().json;
const campaigns = read('Read Campaigns');
const brand = read('Read Brand Settings');
const execLog = read('Read Execution Log');
const errLog = read('Read Error Log');
const get = (o, path) => path.split('.').reduce((a, k) => (a === null || a === undefined ? undefined : a[k]), o);
const report = [];
const add = (name, problems) => report.push({ case: report.length + 1, name, pass: problems.length === 0, problems });

cases.forEach((c, i) => {
  const r = results[i];
  const p = [];
  if (!r) p.push('no response');
  else if (c.expect_error) {
    if (!r.error) p.push(`expected an error containing "${c.expect_error}", got ${JSON.stringify(r).slice(0, 200)}`);
    else if (!String(r.error).includes(c.expect_error)) p.push(`error was "${r.error}"`);
  } else if (r.error) p.push(`unexpected error: ${r.error}`);
  else {
    for (const [path, op, want] of c.checks || []) {
      const got = get(r, path);
      const ok = op === 'eq' ? JSON.stringify(got) === JSON.stringify(want) : op === 'match' ? typeof got === 'string' && new RegExp(want).test(got) : false;
      if (!ok) p.push(`${path} ${op} ${JSON.stringify(want)} (got ${JSON.stringify(got)})`);
    }
  }
  add(c.name, p);
});

const first = results[0] || {};
const second = results[1] || {};
const renamed = results[7] || {};
const p1 = [];
if (second.campaign_id !== first.campaign_id) p1.push('the duplicate run computed a different campaign_id (not deterministic)');
if (renamed.campaign_id === first.campaign_id) p1.push('a different campaign name gave the same campaign_id');
add('campaign_id is deterministic and depends on the name', p1);

const p2 = [];
const rows = campaigns.rows || [];
if (campaigns.error) p2.push(`reading campaigns failed: ${campaigns.error}`);
if (rows.length !== 2) p2.push(`expected 2 campaign rows (no duplicates), found ${rows.length}`);
const row = rows.find((r) => r.campaign_id === first.campaign_id);
if (rows.filter((r) => r.campaign_id === first.campaign_id).length !== 1) p2.push('the first campaign is not stored exactly once');
if (row) {
  if (row.status !== 'initialized') p2.push(`status is ${row.status}`);
  if (!/^[0-9a-f]{64}$/.test(row.config_hash || '')) p2.push('config_hash is not a SHA-256 hex string');
  if (row.target_audience !== '["Small businesses","Startups"]') p2.push(`target_audience is ${row.target_audience}`);
  if (row.budget_total !== 2000 || row.budget_daily !== 400 || row.duration_days !== 5) p2.push('budget or duration stored wrongly');
  if (row.currency !== 'PKR' || row.objective !== 'awareness_engagement' || row.platform !== 'instagram') p2.push('currency/objective/platform stored wrongly');
  if (Date.parse(row.created_at) !== Date.parse(first.created_at_pkt)) p2.push(`created_at ${row.created_at} is not the same instant as ${first.created_at_pkt}`);
}
add('stored campaigns: exactly one row per campaign, correct values', p2);

const p3 = [];
if (brand.error) p3.push(`reading brand_settings failed: ${brand.error}`);
const brows = brand.rows || [];
if (brows.length !== get(first, 'counts.brand_settings_upserted')) p3.push(`stored ${brows.length} brand settings, WF-01 reported ${get(first, 'counts.brand_settings_upserted')}`);
if (brows.length < 20) p3.push(`only ${brows.length} brand settings stored`);
const nameRow = brows.find((r) => r.setting_key === 'brand_name');
if (!nameRow || nameRow.setting_value !== 'BRAND_NAME_PLACEHOLDER') p3.push('brand_name setting missing or wrong');
const colorRow = brows.find((r) => r.setting_key === 'visual.colors.primary');
if (!colorRow || !/^#[0-9A-Fa-f]{6}$/.test(colorRow.setting_value)) p3.push('visual.colors.primary missing or wrong');
if (new Set(brows.map((r) => r.setting_key)).size !== brows.length) p3.push('duplicate setting_key rows (upsert not idempotent)');
add('stored brand settings: flattened once, idempotent across runs', p3);

const p4 = [];
const logs = (execLog.rows || []).filter((r) => r.workflow === 'WF-01 | Campaign Initialization');
const events = logs.map((r) => r.event).sort();
if (JSON.stringify(events) !== JSON.stringify(['campaign_initialized', 'campaign_initialized', 'skipped_duplicate'])) p4.push(`execution_log events: ${JSON.stringify(events)}`);
if (logs.some((r) => !/^LOG-\d+-/.test(r.log_id) || !r.logged_at)) p4.push('log_id or logged_at malformed');
add('execution log: one record per successful run', p4);

const p5 = [];
const errs = (errLog.rows || []).filter((r) => r.workflow === 'WF-01 | Campaign Initialization');
const expected = cases.filter((c) => c.expect_error);
if (errs.length !== expected.length) p5.push(`expected ${expected.length} error_log rows from WF-99, found ${errs.length}`);
for (const c of expected) if (!errs.some((e) => String(e.error_message).includes(c.expect_error))) p5.push(`no error_log row containing "${c.expect_error}"`);
for (const e of errs) {
  if (!/^ERR-\d+$/.test(e.error_id) || e.error_id !== `ERR-${e.execution_id}`) p5.push(`bad error_id ${e.error_id}`);
  if (e.failed_node !== 'Reject Invalid Config') p5.push(`failed_node ${e.failed_node}`);
  if (String(e.error_message).includes('[table_prefix:test_]')) p5.push('test tag not removed from the stored message');
}
add('invalid configs logged by WF-99 (test_error_log)', p5);

const failed = report.filter((r) => !r.pass).length;
return [{ json: { suite: 'WF-01 Campaign Initialization', total: report.length, passed: report.length - failed, failed, report } }];
