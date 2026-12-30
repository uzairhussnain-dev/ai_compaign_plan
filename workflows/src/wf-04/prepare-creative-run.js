// WF-04 | Prepare Creative Run: checks { campaign_id?, table_prefix? } and the loaded files.
const errors = [];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const docs = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const brand = docs.find((x) => isObj(x) && Array.isArray(x.services) && isObj(x.visual));
const settings = docs.find((x) => isObj(x) && isObj(x.data) && isObj(x.ai));
if (!brand) errors.push('config/brand.json could not be read');
if (!settings) errors.push('config/settings.json could not be read');
// Text extraction keeps the order of the files, not their names.
const names = $('Read Template Files').all().map((i) => i.json.fileName);
const texts = $('Parse Template Text').all().map((i) => i.json.data);
const files = Object.fromEntries(names.map((n, i) => [n, texts[i]]));
for (const f of ['manifest.json', 'base.css', 'motif.svg', 'logo.svg', 'feed-post.html', 'slide.html', 'story.html', 'reel-cover.html']) {
  if (typeof files[f] !== 'string' || !files[f]) errors.push(`template file ${f} could not be read`);
}
let run = {};
try {
  if ($('Receive Creative Request').isExecuted) run = $('Receive Creative Request').first().json || {};
} catch (e) {
  run = {};
}
const prefix = blank(run.table_prefix) ? settings && settings.data.table_prefix : run.table_prefix;
if (typeof prefix !== 'string' || !/^[a-z][a-z0-9]{0,19}_$/.test(prefix)) errors.push(`table_prefix "${prefix}" is invalid`);
const campaignId = blank(run.campaign_id) ? null : String(run.campaign_id).trim();
if (campaignId !== null && !/^CMP-\d{8}-[0-9a-f]{8}$/.test(campaignId)) errors.push(`campaign_id "${campaignId}" is not a valid campaign ID (CMP-YYYYMMDD-xxxxxxxx)`);
return [{ json: { valid: errors.length === 0, errors, table_prefix: prefix, campaign_id: campaignId, campaign_filter: campaignId ? { campaign_id: campaignId } : [{ column: 'status', value: 'content_ready' }, { column: 'status', value: 'creatives_ready' }], files } }];
