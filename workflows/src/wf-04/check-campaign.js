// WF-04 | Check Campaign: also fixes where this campaign's files live.
const run = $('Prepare Creative Run').first().json;
const rows = $input.first().json.rows || [];
const errors = [];
const campaign = run.campaign_id
  ? rows.find((r) => r.campaign_id === run.campaign_id) || null
  : [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] || null;
if (!campaign) errors.push(run.campaign_id ? `campaign ${run.campaign_id} was not found in ${run.table_prefix}campaigns; run WF-01 first` : `no campaign with content in ${run.table_prefix}campaigns; run WF-03 first`);
else if (['cancelled', 'completed'].includes(campaign.status)) errors.push(`campaign ${campaign.campaign_id} is ${campaign.status}; no creatives are generated`);
else if (!/^CMP-\d{8}-[0-9a-f]{8}$/.test(campaign.campaign_id)) errors.push(`campaign_id "${campaign.campaign_id}" cannot be used as a folder name`);
const id = campaign ? campaign.campaign_id : 'none';
const test = run.table_prefix === 'test_';
return [{ json: { ready: errors.length === 0, errors, table_prefix: run.table_prefix, campaign, dir: test ? `_test/${id}` : id, job_file: `${test ? '_test-' : ''}${id}.render-job.json` } }];
