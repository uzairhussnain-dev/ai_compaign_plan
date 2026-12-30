// WF-04 | Plan Creatives
// Builds the HTML of every creative with the project's template engine and compares it with
// what is stored and what the host renderer has already made:
//   render-manifest.json lists a PNG for exactly this HTML -> rendered
//   the renderer reported an error for exactly this HTML   -> failed
//   otherwise                                              -> ready_to_render
// Only new or changed rows are saved, and asset_id is deterministic, so re-runs never
// create duplicates. A later design or brand change sends just those creatives back.
// SHARED_SHA256
// SHARED_TEMPLATE_ENGINE
// SHARED_CREATIVE_FIELDS
const run = $('Prepare Creative Run').first().json;
const { campaign, table_prefix, dir } = $('Check Campaign').first().json;
const docs = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const brand = docs.find((x) => x && Array.isArray(x.services) && x.visual);
const mine = (n) => ($(n).first().json.rows || []).filter((r) => r.campaign_id === campaign.campaign_id);
const content = mine('Read Content');
const calendar = mine('Read Calendar').filter((r) => r.status !== 'skipped');
const stored = new Map(mine('Read Existing Assets').map((r) => [r.asset_id, r]));
const manifestItem = $input.first().json || {};
const render = manifestItem.data && Array.isArray(manifestItem.data.files) ? manifestItem.data : { files: [], failed: [] };
const now = new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00');
const errors = [];
const warnings = [];

// Newest version per slot; text that still needs review gets no design.
const latest = new Map();
for (const c of content) if (!latest.has(c.calendar_id) || latest.get(c.calendar_id).version < c.version) latest.set(c.calendar_id, c);
const usable = [...latest.values()].filter((c) => ['validated', 'approved'].includes(c.status)).sort((a, b) => a.content_id.localeCompare(b.content_id));
const held = latest.size - usable.length;
if (content.length === 0) errors.push(`campaign ${campaign.campaign_id} has no content in ${table_prefix}generated_content; run WF-03 first`);
else if (usable.length === 0) errors.push(`none of the ${latest.size} posts of ${campaign.campaign_id} is validated or approved; review them first`);
if (held > 0 && usable.length > 0) warnings.push(`${held} post(s) skipped: not validated or approved`);

if (/PLACEHOLDER/.test(`${brand.brand_name} ${brand.handle}`)) warnings.push('the designs show the placeholder brand name; set the real one in config/brand.json, run WF-04 and render again before publishing');

const manifest = JSON.parse(run.files['manifest.json']);
const assets = [];
const rows = [];
const counts = { posts: usable.length, assets: 0, created: 0, updated: 0, skipped_unchanged: 0, ready_to_render: 0, rendered: 0, failed: 0 };
const finishedContent = [];
for (const c of errors.length ? [] : usable) {
  let finished = true;
  for (const spec of creativeSpecs(c, calendar.find((s) => s.calendar_id === c.calendar_id), brand)) {
    const entry = manifest.templates.find((t) => t.id === spec.template_id);
    const html = buildCreative({ entry, templateHtml: run.files[entry.file.split('/').pop()], sharedCss: run.files['base.css'], motifSvg: run.files['motif.svg'], logoSvg: run.files['logo.svg'], brand, fields: spec.fields });
    const hash = sha256Hex(html);
    const htmlPath = `${dir}/html/${spec.asset_id}.html`;
    const isThis = (f) => f.html === htmlPath && f.html_sha256 === hash;
    const png = render.files.find((f) => isThis(f) && f.width === entry.width && f.height === entry.height);
    const failed = !png && (render.failed || []).find(isThis);
    if (png && png.qa_issues && png.qa_issues.length) warnings.push(`${spec.asset_id}: ${png.qa_issues.join('; ')}`);
    if (failed) warnings.push(`${spec.asset_id}: render failed (${String(failed.error).slice(0, 120)})`);
    const old = stored.get(spec.asset_id);
    const row = {
      asset_id: spec.asset_id,
      content_id: c.content_id,
      campaign_id: campaign.campaign_id,
      asset_type: spec.asset_type,
      template_id: spec.template_id,
      width: entry.width,
      height: entry.height,
      html_path: htmlPath,
      png_path: png ? png.png : null,
      png_sha256: png ? png.sha256 : null,
      drive_file_id: null,
      render_status: png ? 'rendered' : failed ? 'failed' : 'ready_to_render',
      created_at: old ? old.created_at : now,
    };
    // An uploaded image stays "uploaded" as long as it is still the same image.
    if (old && old.render_status === 'uploaded' && old.png_sha256 === row.png_sha256) Object.assign(row, { render_status: 'uploaded', drive_file_id: old.drive_file_id });
    const same = old && Object.keys(row).every((k) => (old[k] ?? null) === row[k]);
    counts.assets++;
    counts[row.render_status === 'uploaded' ? 'rendered' : row.render_status]++;
    if (same) counts.skipped_unchanged++;
    else {
      rows.push(row);
      counts[old ? 'updated' : 'created']++;
    }
    if (!png) finished = false;
    assets.push({ asset_id: spec.asset_id, template_id: spec.template_id, width: entry.width, height: entry.height, html_path: htmlPath, png_path: `${dir}/png/${spec.asset_id}.png`, html_sha256: hash, html });
  }
  if (finished) finishedContent.push(c.calendar_id);
}
const slotIds = calendar.filter((s) => finishedContent.includes(s.calendar_id) && s.status === 'content_generated').map((s) => s.calendar_id);
const allDone = calendar.length > 0 && calendar.every((s) => finishedContent.includes(s.calendar_id));
const pending = counts.ready_to_render + counts.failed;
return [
  {
    json: {
      ready: errors.length === 0,
      errors,
      warnings,
      table_prefix,
      counts,
      pending,
      has_rows: rows.length > 0,
      needs_job: pending > 0,
      rows,
      mark_filter: (slotIds.length ? slotIds : ['none']).map((id) => ({ column: 'calendar_id', value: id })),
      new_campaign_status: allDone && campaign.status === 'content_ready' ? 'creatives_ready' : campaign.status,
      // The complete job for the host renderer; it skips creatives whose PNG is up to date.
      job_json: JSON.stringify({ schema_version: 1, campaign_id: campaign.campaign_id, dir, created_at: now, assets }),
    },
  },
];
