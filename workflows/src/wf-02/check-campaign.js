// WF-02 | Check Campaign
// Picks the campaign (by id, or the newest "initialized" one) and checks it can get a strategy.
const run = $('Prepare Strategy Run').first().json;
const res = $input.first().json;
const errors = [];
const rows = Array.isArray(res.rows) ? res.rows : [];
let campaign = null;
if (run.campaign_id) campaign = rows.find((r) => r.campaign_id === run.campaign_id) || null;
else campaign = rows.filter((r) => r.status === 'initialized').sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] || null;
if (!campaign) {
  errors.push(run.campaign_id ? `campaign ${run.campaign_id} was not found in ${run.table_prefix}campaigns; run WF-01 first` : `no campaign with status "initialized" in ${run.table_prefix}campaigns; run WF-01 first`);
} else {
  if (['cancelled', 'completed'].includes(campaign.status)) errors.push(`campaign ${campaign.campaign_id} is ${campaign.status}; no strategy is generated`);
  if (!Number.isInteger(campaign.duration_days) || campaign.duration_days < 1) errors.push(`campaign ${campaign.campaign_id} has no valid duration_days`);
  if (!campaign.start_date) errors.push(`campaign ${campaign.campaign_id} has no start_date`);
}
return [{ json: { ready: errors.length === 0, errors, table_prefix: run.table_prefix, campaign } }];
