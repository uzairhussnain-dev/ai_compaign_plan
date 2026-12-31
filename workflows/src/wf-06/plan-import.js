// WF-06 | Plan Import
// Reads every new CSV file in the folder and works out which rows are new, changed or the same.
// A file is imported once (its SHA-256 is kept in execution_log), so an older export that is
// still in the folder can never overwrite newer numbers. If any new file has a problem,
// nothing is imported.
// SHARED_SHA256
// SHARED_ADS_CSV
const run = $('Prepare Import Run').first().json;
const { campaign, table_prefix } = $('Check Campaign').first().json;
const existing = ($('Read Existing Results').first().json.rows || []).filter((r) => r.campaign_id === campaign.campaign_id);
const content = ($('Read Content').first().json.rows || []).filter((r) => r.campaign_id === campaign.campaign_id);
const seen = new Set(($('Read Import History').first().json.rows || []).map((r) => r.entity_id));
const names = $('Read CSV Files').all().map((i) => i.json || {});
const texts = $input.all().map((i) => i.json || {});
const pk = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
const now = pk.replace('Z', '+05:00');
const today = pk.slice(0, 10);
const start = String(campaign.start_date).slice(0, 10);
const end = String(campaign.end_date).slice(0, 10);
const errors = [];
const warnings = [];
const where = `assets/generated/${run.folder}/`;

const files = names.map((f, i) => ({ name: String(f.fileName || '').slice(0, 120), text: texts[i] && texts[i].data })).filter((f) => f.name);
if (files.length === 0) errors.push(`no CSV file in ${where}; export your results from Ads Manager and put the file there`);
const fresh = [];
const known = [];
for (const f of files) {
  if (typeof f.text !== 'string') { errors.push(`${f.name} could not be read`); continue; }
  if (f.text.length > 2000000) { errors.push(`${f.name} is too large for a 5-day campaign`); continue; }
  const hash = sha256Hex(f.text);
  const id = `CSV-${hash.slice(0, 16)}`;
  if (seen.has(id) || fresh.some((x) => x.id === id)) { known.push(f.name); continue; }
  const read = readAdsFile(f.text);
  for (const e of read.errors) errors.push(`${f.name}: ${e}`);
  fresh.push({ ...f, id, hash, read });
}

const NUMBERS = AD_METRICS;
const FIELDS = [...NUMBERS, 'result_type', 'content_id'];
const byId = new Map();
let outside = 0;
let outsideSpend = 0;
let conflicts = 0;
const slots = new Set();
for (const f of errors.length ? [] : fresh) {
  const batch = `IMP-${pk.slice(0, 19).replace(/[-:]/g, '')}-${f.hash.slice(0, 8)}`;
  f.dates = [...new Set(f.read.rows.map((r) => r.report_date))].sort();
  for (const r of f.read.rows) {
    if (r.report_date < start || r.report_date > end) {
      outside++;
      outsideSpend += r.amount_spent || 0;
      continue;
    }
    // An ad named after its post (such as "D2-02 Reel") is linked to that post.
    const slot = (String(r.ad_name).match(/\bD(\d)-(\d{2})\b/i) || [])[0];
    const post = slot ? content.find((c) => c.calendar_id.endsWith(`-${slot.toUpperCase()}`)) : null;
    if (!post) slots.add(r.ad_name);
    if (r.reach !== null && r.impressions !== null && r.impressions < r.reach) warnings.push(`${r.report_date} "${r.ad_name}": fewer impressions than reach; kept as reported`);
    const row = {
      record_id: `ADR-${r.report_date}-${sha256Hex([r.meta_campaign_name, r.ad_set_name || '', r.ad_name, r.report_date].join('|')).slice(0, 8)}`,
      campaign_id: campaign.campaign_id,
      report_date: r.report_date,
      meta_campaign_name: r.meta_campaign_name,
      ad_set_name: r.ad_set_name,
      ad_name: r.ad_name,
      content_id: post ? post.content_id : null,
      source: 'csv_import',
      currency: 'PKR',
      ...Object.fromEntries(NUMBERS.map((k) => [k, r[k]])),
      result_type: r.result_type,
      import_batch_id: batch,
      imported_at: now,
    };
    const other = byId.get(row.record_id);
    if (other && FIELDS.some((k) => other.row[k] !== row[k])) {
      if (other.file === f.name) { errors.push(`${f.name}: "${r.ad_name}" appears twice for ${r.report_date} with different numbers; remove other breakdowns (age, placement) and export again`); continue; }
      conflicts++;
      // Two new exports of the same day: totals only grow, so the higher one is the later one.
      if ((other.row.impressions ?? -1) >= (row.impressions ?? -1)) continue;
    }
    byId.set(row.record_id, { row, file: f.name });
  }
}
if (outside) warnings.push(`${outside} row(s) outside ${start} to ${end} were not imported${outsideSpend ? ` (PKR ${outsideSpend.toFixed(2)} spent on those days)` : ''}`);
if (conflicts) warnings.push(`${conflicts} row(s) appear in two new files; the higher, later numbers were used`);
if (slots.size) warnings.push(`not linked to a post, because the ad name has no post ID such as D2-02: ${[...slots].join(', ')}`);

const old = new Map(existing.map((r) => [r.record_id, r]));
const rows = [];
const counts = { files_found: files.length, files_new: fresh.length, files_already_imported: known.length, rows_new: 0, rows_updated: 0, rows_unchanged: 0, rows_outside_dates: outside };
for (const { row } of byId.values()) {
  const o = old.get(row.record_id);
  if (o && FIELDS.every((k) => (o[k] ?? null) === row[k])) { counts.rows_unchanged++; continue; }
  if (o && (row.amount_spent ?? 0) < (o.amount_spent ?? 0)) warnings.push(`${row.report_date} "${row.ad_name}": spend went down from ${o.amount_spent} to ${row.amount_spent ?? 'empty'}; the new export was used`);
  counts[o ? 'rows_updated' : 'rows_new']++;
  rows.push(row);
}
if (rows.length > 500) errors.push(`${rows.length} rows are too many for this campaign; check the breakdowns of the export`);

// Totals after this import. A total is only given when every row has the value.
const all = [...new Map([...existing, ...rows].map((r) => [r.record_id, r])).values()];
const sum = (list, k) => (list.length && list.every((r) => r[k] !== null && r[k] !== undefined) ? Math.round(list.reduce((n, r) => n + r[k], 0) * 100) / 100 : null);
const days = [...new Set(all.map((r) => r.report_date))].sort().map((d) => {
  const list = all.filter((r) => r.report_date === d);
  return { date: d, ads: list.length, spend: sum(list, 'amount_spent'), impressions: sum(list, 'impressions'), link_clicks: sum(list, 'link_clicks'), post_engagement: sum(list, 'post_engagement'), reach: list.length === 1 ? list[0].reach ?? null : null, partial: d >= today };
});
const spend = all.reduce((n, r) => n + (r.amount_spent || 0), 0);
const used = campaign.budget_total ? Math.round((spend / campaign.budget_total) * 1000) / 10 : null;
if (used !== null && used >= 100) warnings.push(`BUDGET: PKR ${spend.toFixed(2)} spent, which is ${used}% of PKR ${campaign.budget_total}; check that the ad has stopped`);
else if (used !== null && used >= 80) warnings.push(`BUDGET: ${used}% of PKR ${campaign.budget_total} is spent`);
if (days.some((d) => d.partial && d.date === today)) warnings.push(`the numbers for ${today} are not final; export again tomorrow`);
const missingDays = [];
for (let d = new Date(`${start}T00:00:00Z`); d.toISOString().slice(0, 10) <= end && d.toISOString().slice(0, 10) < today; d.setUTCDate(d.getUTCDate() + 1)) {
  const day = d.toISOString().slice(0, 10);
  if (!days.some((x) => x.date === day)) missingDays.push(day);
}
if (missingDays.length && all.length) warnings.push(`no results yet for ${missingDays.join(', ')}`);
const missing = NUMBERS.filter((k) => fresh.length && fresh.some((f) => f.read.missing_columns.includes(k)));
if (missing.length) warnings.push(`columns not in the export (stored as empty): ${missing.join(', ')}`);

const allowed = errors.length === 0;
return [
  {
    json: {
      allowed,
      errors,
      warnings,
      table_prefix,
      has_files: allowed && fresh.length > 0,
      has_rows: allowed && rows.length > 0,
      rows: allowed ? rows : [],
      new_campaign_status: campaign.status === 'creatives_ready' && all.length ? 'running' : campaign.status,
      file_logs: allowed ? fresh.map((f) => ({ event: 'ad_file_imported', entity_id: f.id, message: `${f.name}: ${f.read.rows.length} ad rows, ${f.dates[0]} to ${f.dates[f.dates.length - 1]}` })) : [],
      counts,
      files_already_imported: known,
      ignored_columns: [...new Set(fresh.flatMap((f) => f.read.ignored_columns))],
      totals: { spend: Math.round(spend * 100) / 100, budget_total: campaign.budget_total, budget_used_pct: used, impressions: sum(all, 'impressions'), link_clicks: sum(all, 'link_clicks'), post_engagement: sum(all, 'post_engagement') },
      days,
      missing_days: missingDays,
    },
  },
];
