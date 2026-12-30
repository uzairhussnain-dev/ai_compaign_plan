// WF-05 | Review Posts
// Works out the state of every post, then applies ONE action to the named posts.
// All or nothing: if any named post cannot take the action, nothing is changed.
// SHARED_SHA256
const run = $('Prepare Review Run').first().json;
const { campaign, table_prefix, dir } = $('Check Campaign').first().json;
const mine = (n) => ($(n).first().json.rows || []).filter((r) => r.campaign_id === campaign.campaign_id);
const calendar = mine('Read Calendar').filter((s) => s.status !== 'skipped');
const assets = mine('Read Assets');
const logs = new Map(mine('Read Publishing Logs').map((r) => [r.publish_key, r]));
// SHA-256 of every PNG that really is on disk.
const onDisk = new Map($input.all().map((i) => i.json || {}).filter((f) => f.fileName && f.sha256).map((f) => [f.fileName, f.sha256]));
const now = new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00');
const PLACEMENT = { feed_post: 'feed', carousel: 'feed', story: 'story', reel: 'reel' };
const errors = [];
const warnings = [];

const latest = new Map();
for (const c of mine('Read Content')) if (!latest.has(c.calendar_id) || latest.get(c.calendar_id).version < c.version) latest.set(c.calendar_id, c);

const posts = calendar
  .filter((s) => latest.has(s.calendar_id))
  .map((slot) => {
    const c = latest.get(slot.calendar_id);
    const key = `${c.content_id}|${PLACEMENT[c.format]}`;
    const log = logs.get(key) || null;
    const own = assets.filter((a) => a.content_id === c.content_id).sort((a, b) => a.asset_id.localeCompare(b.asset_id));
    const expected = c.format === 'carousel' ? JSON.parse(c.carousel_slides || '[]').length : 1;
    const problems = [];
    if (['draft', 'needs_review'].includes(c.status)) problems.push('the text did not pass the content checks');
    const open = own.filter((a) => !['rendered', 'uploaded'].includes(a.render_status) || !a.png_path || !a.png_sha256);
    if (own.length < expected) problems.push(`${own.length} of ${expected} images exist; run WF-04`);
    else if (open.length) problems.push(`${open.length} of ${own.length} images are not rendered; run "npm run render", then WF-04`);
    else {
      const bad = own.filter((a) => onDisk.get(a.png_path.split('/').pop()) !== a.png_sha256);
      if (bad.length) problems.push(`${bad.length} image file(s) are missing or changed on disk; render again, then run WF-04`);
    }
    const fingerprint = sha256Hex([c.content_hash, c.cta, c.hashtags, c.alt_text, ...own.map((a) => `${a.asset_id}:${a.png_sha256}`)].join('\n'));
    let state = 'pending';
    if (log && ['published', 'scheduled_manually'].includes(log.publish_status)) state = 'published';
    else if (log && log.approval_status === 'rejected') state = 'rejected';
    else if (problems.length) state = 'not_ready';
    else if (log && log.approval_status === 'approved') state = log.approval_fingerprint !== fingerprint ? 'changed_after_approval' : log.publish_status === 'prepared' ? 'prepared' : 'approved';
    return { slot, c, key, log, own, problems, fingerprint, state, name: slot.calendar_id.split('-').slice(-2).join('-') };
  })
  .sort((a, b) => a.slot.day_number - b.slot.day_number || String(a.slot.scheduled_time).localeCompare(String(b.slot.scheduled_time)));
if (posts.length === 0) errors.push(`campaign ${campaign.campaign_id} has no content in ${table_prefix}generated_content; run WF-03 first`);

// Posts can be named by slot (D1-02), calendar ID or content ID.
const chosen = [];
for (const id of posts.length ? run.post_ids : []) {
  const p = posts.find((x) => [x.name, x.slot.calendar_id, x.c.content_id].includes(id));
  if (!p) errors.push(`post "${id}" does not exist in this campaign`);
  else if (!chosen.includes(p)) chosen.push(p);
}

const slotTime = (p) => `${String(p.slot.scheduled_date).slice(0, 10)}T${p.slot.scheduled_time}:00+05:00`;
const why = (p) => (p.problems.length ? ` (${p.problems.join('; ')})` : '');
const rows = [];
const changed = [];
let unchanged = 0;
function save(p, change) {
  rows.push({
    publish_key: p.key,
    content_id: p.c.content_id,
    campaign_id: campaign.campaign_id,
    placement: PLACEMENT[p.c.format],
    approval_status: 'pending',
    approved_by: null,
    approved_at: null,
    approval_notes: null,
    approval_fingerprint: null,
    publish_status: 'not_started',
    scheduled_for: null,
    published_at: null,
    ig_media_id: null,
    permalink: null,
    error_message: null,
    ...(p.log || {}),
    asset_ids: JSON.stringify(p.own.map((a) => a.asset_id)),
    method: 'manual_meta_business_suite',
    ...change,
    updated_at: now,
  });
  changed.push(p);
}

let packaged = posts.filter((p) => p.state === 'prepared');
let writePackage = false;
if (errors.length === 0 && run.action === 'approve') {
  for (const p of chosen) {
    if (p.state === 'published') errors.push(`${p.name} is already published and cannot be approved again`);
    else if (p.problems.length) errors.push(`${p.name} cannot be approved yet${why(p)}`);
    else if (['approved', 'prepared'].includes(p.state)) unchanged++;
    else save(p, { approval_status: 'approved', approved_at: now, approval_notes: run.approval_notes, approval_fingerprint: p.fingerprint, publish_status: 'not_started', scheduled_for: slotTime(p) });
  }
}
if (errors.length === 0 && run.action === 'reject') {
  for (const p of chosen) {
    if (p.state === 'published') errors.push(`${p.name} is already published and cannot be rejected`);
    else if (p.state === 'rejected') unchanged++;
    else save(p, { approval_status: 'rejected', approved_at: null, approval_notes: run.approval_notes, approval_fingerprint: null, publish_status: 'not_started', scheduled_for: null });
  }
  // A rejected post must also leave an existing package.
  writePackage = chosen.some((p) => p.log && p.log.publish_status === 'prepared');
  packaged = packaged.filter((p) => !chosen.includes(p));
}
if (errors.length === 0 && run.action === 'prepare_package') {
  if (run.brand_blocked) errors.push('the brand name is still a placeholder; set the real name in config/brand.json, then run WF-04, render and approve again');
  for (const p of chosen) {
    if (p.state === 'published') errors.push(`${p.name} is already published; publishing it again is blocked`);
    else if (p.state === 'not_ready') errors.push(`${p.name} cannot be packaged${why(p)}`);
    else if (p.state === 'changed_after_approval') errors.push(`${p.name} changed after you approved it; review and approve it again`);
    else if (!['approved', 'prepared'].includes(p.state)) errors.push(`${p.name} is not approved (${p.state})`);
  }
  const wanted = chosen.length ? chosen : posts.filter((p) => p.state === 'approved');
  if (errors.length === 0) {
    if (wanted.length === 0 && packaged.length === 0) errors.push('no approved posts to package; approve posts first');
    for (const p of wanted) {
      if (p.state === 'prepared') unchanged++;
      else {
        save(p, { publish_status: 'prepared', scheduled_for: slotTime(p) });
        packaged.push(p);
      }
    }
    if (!chosen.length) unchanged = packaged.length - changed.length;
    writePackage = true;
  }
  for (const p of posts) if (p.log && p.log.publish_status === 'prepared' && ['changed_after_approval', 'not_ready'].includes(p.state)) warnings.push(`${p.name} was taken out of the package: ${p.state === 'not_ready' ? p.problems.join('; ') : 'it changed after approval'}`);
}
if (errors.length === 0 && run.action === 'mark_published') {
  for (const p of chosen) {
    if (p.state === 'published') errors.push(`${p.name} is already marked as published`);
    else if (p.state !== 'prepared') errors.push(`${p.name} is not in the approved publishing package (${p.state})${why(p)}`);
    else save(p, { publish_status: 'published', published_at: now });
  }
  packaged = packaged.filter((p) => !chosen.includes(p));
  writePackage = true;
}

const allowed = errors.length === 0;
const parse = (v) => (v ? JSON.parse(v) : null);
const packagePosts = packaged
  .sort((a, b) => slotTime(a).localeCompare(slotTime(b)))
  .map((p) => {
    const hashtags = parse(p.c.hashtags);
    const text = `${p.c.caption}\n\n${hashtags.join(' ')}`;
    const passed = Date.parse(slotTime(p)) < Date.now();
    if (passed && allowed && writePackage) warnings.push(`${p.name}: the planned time ${slotTime(p)} has passed; choose a new time`);
    if (text.length > 2200 && allowed && writePackage) warnings.push(`${p.name}: caption with hashtags is longer than 2,200 characters`);
    const saved = rows.find((r) => r.publish_key === p.key) || p.log;
    return {
      post: p.name,
      content_id: p.c.content_id,
      calendar_id: p.slot.calendar_id,
      publish_key: p.key,
      day_number: p.slot.day_number,
      format: p.c.format,
      placement: PLACEMENT[p.c.format],
      scheduled_for: slotTime(p),
      planned_time_passed: passed,
      hook: p.c.hook,
      caption: p.c.caption,
      hashtags,
      caption_with_hashtags: text,
      cta: p.c.cta,
      alt_text: p.c.alt_text,
      reel_script: parse(p.c.reel_script),
      images: p.own.map((a, i) => ({ order: i + 1, role: p.c.format === 'reel' ? 'cover' : 'image', asset_id: a.asset_id, file: `assets/generated/${a.png_path}`, width: a.width, height: a.height, sha256: a.png_sha256 })),
      approved_at: saved.approved_at,
      approval_notes: saved.approval_notes,
    };
  });

const ids = (list) => (list.length ? list : ['none']);
const contentStatus = { approve: 'approved', reject: 'rejected' }[run.action] || null;
const slotStatus = { approve: 'approved', reject: 'creative_ready', mark_published: 'published' }[run.action] || null;
const states = {};
const after = { approve: 'approved', reject: 'rejected', prepare_package: 'prepared', mark_published: 'published' }[run.action];
for (const p of posts) {
  const s = allowed && changed.includes(p) ? after : p.state;
  p.after = s;
  states[s] = (states[s] || 0) + 1;
}
return [
  {
    json: {
      allowed,
      errors,
      warnings,
      table_prefix,
      action: run.action,
      rows: allowed ? rows : [],
      has_rows: allowed && rows.length > 0,
      write_package: allowed && writePackage,
      package_json: JSON.stringify(
        {
          schema_version: 1,
          package_type: 'meta_business_suite_manual',
          campaign_id: campaign.campaign_id,
          campaign_name: campaign.campaign_name,
          prepared_at: now,
          timezone: 'Asia/Karachi',
          how_to: 'Create each post yourself in Meta Business Suite with this text and these image files, then run WF-05 with action mark_published. Nothing is published automatically. For a Reel, make the video from reel_script and use the image as its cover.',
          posts: packagePosts,
        },
        null,
        2,
      ),
      content_status: contentStatus || 'approved',
      content_filter: ids(contentStatus ? changed.map((p) => p.c.content_id) : []).map((v) => ({ column: 'content_id', value: v })),
      slot_status: slotStatus || 'approved',
      slot_filter: ids(slotStatus ? changed.map((p) => p.slot.calendar_id) : []).map((v) => ({ column: 'calendar_id', value: v })),
      counts: { posts: posts.length, changed: changed.length, unchanged, in_package: packaged.length, states },
      changed_posts: changed.map((p) => p.name),
      posts: posts.map((p) => ({
        post: p.name,
        content_id: p.c.content_id,
        state: p.after,
        problems: p.problems,
        format: p.c.format,
        scheduled_for: slotTime(p),
        hook: p.c.hook,
        caption: p.c.caption,
        cta: p.c.cta,
        hashtags: parse(p.c.hashtags),
        alt_text: p.c.alt_text,
        reel_script: parse(p.c.reel_script),
        images: p.own.map((a) => (a.png_path ? `assets/generated/${a.png_path}` : null)),
      })),
    },
  },
];
