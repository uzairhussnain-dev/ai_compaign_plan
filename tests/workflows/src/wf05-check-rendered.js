// TEST | WF-05, part 2: responses, publishing logs, statuses, execution and error log.
const cases = $('Build Test Cases').all().map((i) => i.json);
const results = $('Run WF-05').all().map((i) => i.json);
const id = $('Use Test Campaign').first().json.campaign_id;
const rows = (n) => $(n).first().json.rows || [];
const get = (o, p) => p.split('.').reduce((x, k) => (x === null || x === undefined ? undefined : x[k]), o);
const report = [];
const add = (name, problems) => report.push({ case: report.length + 1, name, pass: problems.length === 0, problems });
cases.forEach((c, i) => {
  const r = results[i] || {};
  if (c.expect_error) add(c.name, String(r.error || '').includes(c.expect_error) ? [] : [`expected "${c.expect_error}", got ${JSON.stringify(r).slice(0, 200)}`]);
  else add(c.name, r.error ? [String(r.error)] : Object.entries(c.checks).filter(([k, v]) => get(r, k) !== v).map(([k, v]) => `${k} should be ${JSON.stringify(v)} (got ${JSON.stringify(get(r, k))})`));
});
const late = String($('Run WF-05 With Unrendered Image').first().json.error || '');
add('an approved post whose image is no longer rendered is blocked', late.includes('D2-02 cannot be packaged (1 of 1 images are not rendered') ? [] : [late || 'no error']);

const logs = rows('Read Publishing Logs');
const p = [];
const WANT = { 'D1-01': ['approved', 'published', 'story'], 'D1-02': ['approved', 'prepared', 'feed'], 'D2-02': ['approved', 'prepared', 'reel'], 'D3-01': ['rejected', 'not_started', 'story'] };
if (logs.length !== 4) p.push(`${logs.length} rows (expected 4, one per decided post)`);
for (const [post, [approval, publish, placement]] of Object.entries(WANT)) {
  const r = logs.find((x) => x.publish_key === `CNT-CAL-${id}-${post}-v1|${placement}`);
  if (!r) { p.push(`${post}: no row`); continue; }
  if (r.approval_status !== approval || r.publish_status !== publish) p.push(`${post}: ${r.approval_status}/${r.publish_status}`);
  if (r.method !== 'manual_meta_business_suite') p.push(`${post}: method ${r.method}`);
  if ((r.published_at !== null) !== (publish === 'published')) p.push(`${post}: published_at ${r.published_at}`);
  if ((r.approved_at !== null) !== (approval === 'approved')) p.push(`${post}: approved_at ${r.approved_at}`);
  if (approval === 'approved' && (!/^[0-9a-f]{64}$/.test(r.approval_fingerprint || '') || !/T\d\d:\d\d:00\.000\+05:00$/.test(r.scheduled_for || ''))) p.push(`${post}: fingerprint or scheduled_for ${r.scheduled_for}`);
  if (r.approval_notes !== (approval === 'approved' ? 'Checked text and images' : 'Rewrite the question')) p.push(`${post}: notes ${r.approval_notes}`);
  for (const f of ['approved_by', 'ig_media_id', 'permalink', 'error_message']) if (r[f] !== null) p.push(`${post}: ${f} should be null`);
}
add('publishing_logs: one row per decision, missing fields null', p);
const contentOf = (post) => (rows('Read Content').find((r) => r.calendar_id === `CAL-${id}-${post}`) || {}).status;
const slotOf = (post) => (rows('Read Calendar').find((r) => r.calendar_id === `CAL-${id}-${post}`) || {}).status;
const seen = ['D1-01', 'D1-02', 'D3-01', 'D4-02'].map((x) => `${x}:${contentOf(x)}/${slotOf(x)}`).join(' ');
const wantSeen = 'D1-01:approved/published D1-02:approved/approved D3-01:rejected/creative_ready D4-02:validated/creative_ready';
add('content and calendar statuses follow the decisions', seen === wantSeen ? [] : [seen]);

const events = {};
for (const r of rows('Read Execution Log').filter((x) => x.workflow === 'WF-05 | Content Approval and Publishing')) events[r.event] = (events[r.event] || 0) + 1;
const want = { review_approve: 2, review_list_pending: 2, review_mark_published: 1, review_prepare_package: 2, review_reject: 1 };
const got = JSON.stringify(Object.fromEntries(Object.entries(events).sort()));
add('execution log: one record per successful run', got === JSON.stringify(want) ? [] : [got]);
const errs = rows('Read Error Log').filter((r) => r.workflow === 'WF-05 | Content Approval and Publishing').map((r) => r.error_message);
const wanted = [...cases.filter((c) => c.expect_error).map((c) => c.expect_error), 'D2-02 cannot be packaged', '5 of 5 images are not rendered'];
add('every blocked run logged by WF-99', [...(errs.length === cases.filter((c) => c.expect_error).length + 4 ? [] : [`${errs.length} rows`]), ...wanted.filter((w) => !errs.some((e) => e.includes(w)))]);
const failed = report.filter((r) => !r.pass).length;
return [{ json: { suite: 'WF-05 part 2', total: report.length, passed: report.length - failed, failed, report } }];
