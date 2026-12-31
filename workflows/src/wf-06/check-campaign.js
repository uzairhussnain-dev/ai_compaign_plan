// WF-06 | Check Campaign
const run = $('Prepare Import Run').first().json;
const rows = $input.first().json.rows || [];
const errors = [];
const campaign = run.campaign_id
  ? rows.find((r) => r.campaign_id === run.campaign_id) || null
  : [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] || null;
if (!campaign) errors.push(run.campaign_id ? `campaign ${run.campaign_id} was not found in ${run.table_prefix}campaigns` : `no campaign with finished creatives in ${run.table_prefix}campaigns`);
else if (campaign.status === 'cancelled') errors.push(`campaign ${campaign.campaign_id} is cancelled; no results are imported`);
return [{ json: { ready: errors.length === 0, errors, table_prefix: run.table_prefix, campaign } }];
