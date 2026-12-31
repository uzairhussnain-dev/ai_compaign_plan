// WF-06 | Prepare Import Run: checks { campaign_id?, table_prefix?, test_override? }.
const errors = [];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const settings = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json)).find((x) => isObj(x) && isObj(x.data) && isObj(x.ads));
if (!settings) errors.push('config/settings.json could not be read');
else {
  if (settings.ads.csv_import_enabled !== true) errors.push('settings.ads.csv_import_enabled is off');
  if (settings.ads.currency !== 'PKR') errors.push('settings.ads.currency must be PKR');
}
let run = {};
try {
  if ($('Receive Import Request').isExecuted) run = $('Receive Import Request').first().json || {};
} catch (e) {
  run = {};
}
const prefix = blank(run.table_prefix) ? settings && settings.data.table_prefix : run.table_prefix;
if (typeof prefix !== 'string' || !/^[a-z][a-z0-9]{0,19}_$/.test(prefix)) errors.push(`table_prefix "${prefix}" is invalid`);
const campaignId = blank(run.campaign_id) ? null : String(run.campaign_id).trim();
if (campaignId !== null && !/^CMP-\d{8}-[0-9a-f]{8}$/.test(campaignId)) errors.push(`campaign_id "${campaignId}" is not a valid campaign ID (CMP-YYYYMMDD-xxxxxxxx)`);
// Test runs read their own folder, so test numbers can never reach the real tables.
let folder = prefix === 'test_' ? '_test-imports' : 'imports';
if (!blank(run.test_override)) {
  if (!isObj(run.test_override) || prefix !== 'test_') errors.push('test_override is only allowed with table_prefix "test_"');
  else if (Object.keys(run.test_override).join() !== 'folder' || !/^[a-z0-9-]{1,30}$/.test(run.test_override.folder)) errors.push('test_override only supports folder');
  else folder = `_test-imports/${run.test_override.folder}`;
}
return [{ json: { valid: errors.length === 0, errors, table_prefix: prefix, campaign_id: campaignId, campaign_filter: campaignId ? { campaign_id: campaignId } : ['creatives_ready', 'running', 'completed'].map((s) => ({ column: 'status', value: s })), folder } }];
