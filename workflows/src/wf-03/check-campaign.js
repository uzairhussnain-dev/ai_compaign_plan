// WF-03 | Check Campaign
const run = $('Prepare Content Run').first().json;
const res = $input.first().json;
const errors = [];
const rows = Array.isArray(res.rows) ? res.rows : [];
let campaign = null;
if (run.campaign_id) campaign = rows.find((r) => r.campaign_id === run.campaign_id) || null;
else campaign = [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] || null;
if (!campaign) {
  errors.push(run.campaign_id ? `campaign ${run.campaign_id} was not found in ${run.table_prefix}campaigns; run WF-01 first` : `no campaign with status "strategy_ready" in ${run.table_prefix}campaigns; run WF-02 first`);
} else if (['cancelled', 'completed'].includes(campaign.status)) {
  errors.push(`campaign ${campaign.campaign_id} is ${campaign.status}; no content is generated`);
}
return [{ json: { ready: errors.length === 0, errors, table_prefix: run.table_prefix, campaign } }];
