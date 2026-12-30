// WF-05 | Prepare Review Run
// Checks { campaign_id?, table_prefix?, action?, post_ids?, approval_notes?, test_override? }.
const ACTIONS = ['list_pending', 'approve', 'reject', 'prepare_package', 'mark_published'];
const errors = [];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const docs = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const brand = docs.find((x) => isObj(x) && Array.isArray(x.services) && isObj(x.visual));
const settings = docs.find((x) => isObj(x) && isObj(x.data) && isObj(x.publishing));
if (!brand) errors.push('config/brand.json could not be read');
if (!settings) errors.push('config/settings.json could not be read');
let run = {};
for (const name of ['Receive Review Request', 'Manual Run Input']) {
  try {
    if ($(name).isExecuted) run = $(name).first().json || {};
  } catch (e) {
    // this trigger was not used
  }
}
// Publishing stays manual: refuse to run at all if a setting says otherwise.
const pub = settings ? settings.publishing : {};
if (settings && (pub.mode !== 'manual_meta_business_suite' || pub.auto_publish !== false || pub.require_approval !== true || (pub.instagram_graph_api && pub.instagram_graph_api.enabled))) {
  errors.push('settings.publishing must keep manual_meta_business_suite, require_approval true, auto_publish false and the Instagram API disabled');
}
const prefix = blank(run.table_prefix) ? settings && settings.data.table_prefix : run.table_prefix;
if (typeof prefix !== 'string' || !/^[a-z][a-z0-9]{0,19}_$/.test(prefix)) errors.push(`table_prefix "${prefix}" is invalid`);
const campaignId = blank(run.campaign_id) ? null : String(run.campaign_id).trim();
if (campaignId !== null && !/^CMP-\d{8}-[0-9a-f]{8}$/.test(campaignId)) errors.push(`campaign_id "${campaignId}" is not a valid campaign ID (CMP-YYYYMMDD-xxxxxxxx)`);
const action = blank(run.action) ? 'list_pending' : String(run.action).trim();
if (!ACTIONS.includes(action)) errors.push(`action "${action}" is not supported (use ${ACTIONS.join(', ')})`);

const rawIds = blank(run.post_ids) ? [] : Array.isArray(run.post_ids) ? run.post_ids : typeof run.post_ids === 'string' ? run.post_ids.split(',') : null;
if (rawIds === null || !rawIds.every((x) => typeof x === 'string' && /^[A-Za-z0-9-]{1,120}$/.test(x.trim()))) errors.push('post_ids must be a list such as ["D1-01", "D1-02"] or full content IDs');
const postIds = rawIds === null ? [] : [...new Set(rawIds.map((x) => String(x).trim()))];
// Decisions always name their posts; there is no "approve everything".
if (['approve', 'reject', 'mark_published'].includes(action) && postIds.length === 0) errors.push(`${action} needs post_ids: name each post you decided on`);
const notes = blank(run.approval_notes) ? null : String(run.approval_notes).trim();
if (notes && notes.length > 500) errors.push('approval_notes can have at most 500 characters');

let allowPlaceholder = false;
if (!blank(run.test_override)) {
  if (!isObj(run.test_override)) errors.push('test_override must be an object');
  else if (prefix !== 'test_') errors.push('test_override is only allowed with table_prefix "test_"');
  else {
    for (const k of Object.keys(run.test_override)) if (k !== 'allow_placeholder_brand') errors.push(`test_override.${k} is not supported`);
    allowPlaceholder = run.test_override.allow_placeholder_brand === true;
  }
}
return [
  {
    json: {
      valid: errors.length === 0,
      errors,
      table_prefix: prefix,
      campaign_id: campaignId,
      campaign_filter: campaignId ? { campaign_id: campaignId } : ['content_ready', 'creatives_ready', 'running'].map((s) => ({ column: 'status', value: s })),
      action,
      post_ids: postIds,
      approval_notes: notes,
      brand_blocked: /PLACEHOLDER/.test(`${brand && brand.brand_name} ${brand && brand.handle}`) && !allowPlaceholder,
    },
  },
];
