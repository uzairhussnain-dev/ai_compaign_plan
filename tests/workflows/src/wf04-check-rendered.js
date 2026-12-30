// TEST | WF-04, part 2: the host's PNGs are recorded, once.
const [first, second] = $('Run WF-04').all().map((i) => i.json);
const id = $('Repeat Campaign A').first().json.campaign_id;
const rows = (n) => $(n).first().json.rows || [];
const before = new Map(rows('Read Assets Before').map((r) => [r.asset_id, r]));
const assets = rows('Read Assets');
const report = [];
const add = (name, problems) => report.push({ case: report.length + 1, name, pass: problems.length === 0, problems });
const expect = (r, want) => (!r || r.error ? [String((r && r.error) || 'no response')] : Object.entries(want).filter(([k, v]) => (k in r ? r[k] : r.counts[k]) !== v).map(([k, v]) => `${k} should be ${JSON.stringify(v)} (got ${JSON.stringify(k in r ? r[k] : r.counts[k])})`));
add('run after rendering records all 18 PNGs', expect(first, { status: 'updated', created: 0, updated: 18, rendered: 18, ready_to_render: 0, failed: 0, campaign_status: 'creatives_ready', render_job: null }));
add('one more run changes nothing', expect(second, { status: 'already_complete', created: 0, updated: 0, skipped_unchanged: 18 }));
const p = [];
if (assets.length !== 18 || before.size !== 18) p.push(`${before.size} rows before, ${assets.length} after (expected 18)`);
for (const x of assets) {
  if (x.render_status !== 'rendered') p.push(`${x.asset_id}: ${x.render_status}`);
  if (x.png_path !== `_test/${id}/png/${x.asset_id}.png`) p.push(`${x.asset_id}: png_path ${x.png_path}`);
  if (!/^[0-9a-f]{64}$/.test(x.png_sha256 || '')) p.push(`${x.asset_id}: png_sha256`);
  if (x.drive_file_id !== null) p.push(`${x.asset_id}: drive_file_id`);
  if (!before.has(x.asset_id) || before.get(x.asset_id).created_at !== x.created_at) p.push(`${x.asset_id}: created_at changed`);
}
add('same 18 rows, now with PNG path and fingerprint', p);
const camp = rows('Read Campaigns').find((r) => r.campaign_id === id);
const slots = rows('Read Calendar').filter((r) => r.campaign_id === id);
add('campaign and all 10 calendar slots are marked ready', [
  ...(camp && camp.status === 'creatives_ready' ? [] : [`campaign ${camp && camp.status}`]),
  ...(slots.length === 10 && slots.every((s) => s.status === 'creative_ready') ? [] : [`slots ${slots.map((s) => s.status).join(',')}`]),
]);
const events = rows('Read Execution Log').filter((r) => r.workflow === 'WF-04 | Creative Generator').map((r) => r.event).sort().join(',');
add('execution log: one record per successful run', events === 'creatives_already_complete,creatives_created,creatives_updated,creatives_waiting_for_render' ? [] : [events]);
const errs = rows('Read Error Log').filter((r) => r.workflow === 'WF-04 | Creative Generator').map((r) => r.error_message);
const wanted = ['has no content in test_generated_content', 'was not found in test_campaigns', 'is not a valid campaign ID'];
add('rejected runs logged by WF-99', [...(errs.length === 3 ? [] : [`${errs.length} rows (expected 3)`]), ...wanted.filter((w) => !errs.some((e) => e.includes(w)))]);
const failed = report.filter((r) => !r.pass).length;
return [{ json: { suite: 'WF-04 part 2', total: report.length, passed: report.length - failed, failed, report } }];
