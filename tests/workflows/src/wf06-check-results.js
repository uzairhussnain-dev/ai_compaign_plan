// TEST | WF-06: responses, then the stored rows, campaign status and logs.
const cases = $('Build Test Cases').all().map((i) => i.json);
const results = $('Run WF-06').all().map((i) => i.json);
const rows = (n) => $(n).first().json.rows || [];
const get = (o, p) => p.split('.').reduce((x, k) => (x === null || x === undefined ? undefined : x[k]), o);
const report = [];
const add = (name, problems) => report.push({ case: report.length + 1, name, pass: problems.length === 0, problems });
cases.forEach((c, i) => {
  const r = results[i] || {};
  if (c.expect_error) add(c.name, String(r.error || '').includes(c.expect_error) ? [] : [`expected "${c.expect_error}", got ${JSON.stringify(r).slice(0, 250)}`]);
  else add(c.name, r.error ? [String(r.error)] : [
    ...Object.entries(c.checks).filter(([k, v]) => get(r, k) !== v).map(([k, v]) => `${k} should be ${JSON.stringify(v)} (got ${JSON.stringify(get(r, k))})`),
    ...(c.warns || []).filter((w) => !r.warnings.some((x) => x.includes(w))).map((w) => `no warning "${w}"`),
  ]);
});
const id = cases[0].campaign_id;
const stored = rows('Read Results').sort((a, b) => a.report_date.localeCompare(b.report_date));
const want = [
  { report_date: '2099-12-15', amount_spent: 400.25, reach: 3000, impressions: 4000, link_clicks: 20, post_engagement: 60, profile_visits: 0, results: 3000, cost_per_result_reported: null },
  { report_date: '2099-12-16', amount_spent: 1250.5, reach: 5100, impressions: 7200, link_clicks: 31, post_engagement: 88, profile_visits: 4, results: 5100, cost_per_result_reported: null },
];
const p = stored.length === 2 ? [] : [`${stored.length} rows (expected 2)`];
want.forEach((w, i) => {
  const r = stored[i] || {};
  for (const [k, v] of Object.entries(w)) if (r[k] !== v) p.push(`${w.report_date} ${k}: ${JSON.stringify(r[k])} (expected ${JSON.stringify(v)})`);
  if (r.content_id !== `CNT-CAL-${id}-D2-02-v1`) p.push(`${w.report_date}: linked to ${r.content_id}`);
  if (r.source !== 'csv_import' || r.currency !== 'PKR' || !/^IMP-\d{8}T\d{6}-[0-9a-f]{8}$/.test(r.import_batch_id || '') || !/\+05:00$/.test(r.imported_at || '')) p.push(`${w.report_date}: source, currency, batch or time`);
});
add('stored rows: exact numbers, empty stays null, 0 stays 0, linked to the post', p);
const camp = rows('Read Campaigns').find((r) => r.campaign_id === id);
add('campaign is marked running', camp && camp.status === 'running' ? [] : [String(camp && camp.status)]);
const events = {};
for (const r of rows('Read Execution Log').filter((x) => x.workflow === 'WF-06 | Ad Performance Monitoring')) events[r.event] = (events[r.event] || 0) + 1;
const got = JSON.stringify(Object.fromEntries(Object.entries(events).sort()));
add('each file is remembered once, each run logged once', got === '{"ad_file_imported":2,"ad_results_imported":2,"ad_results_no_new_files":2}' ? [] : [got]);
const errs = rows('Read Error Log').filter((r) => r.workflow === 'WF-06 | Ad Performance Monitoring').map((r) => r.error_message);
const wanted = cases.filter((c) => c.expect_error).map((c) => c.expect_error);
add('refused imports logged by WF-99', [...(errs.length === wanted.length ? [] : [`${errs.length} rows (expected ${wanted.length})`]), ...wanted.filter((w) => !errs.some((e) => e.includes(w)))]);
const failed = report.filter((r) => !r.pass).length;
return [{ json: { suite: 'WF-06 Ad Performance Monitoring', total: report.length, passed: report.length - failed, failed, report } }];
