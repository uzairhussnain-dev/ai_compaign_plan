// WF-06 | Build Run Result
const p = $('Plan Import').first().json;
const { campaign } = $('Check Campaign').first().json;
const c = p.counts;
const status = !p.has_files ? 'no_new_files' : p.has_rows ? 'imported' : 'no_change';
return [
  {
    json: {
      ok: true,
      workflow: $workflow.name,
      status,
      campaign_id: campaign.campaign_id,
      campaign_status: p.has_files ? p.new_campaign_status : campaign.status,
      message: `Ad results: ${c.files_new} new file(s), ${c.rows_new} new and ${c.rows_updated} updated rows; PKR ${p.totals.spend} spent (${p.totals.budget_used_pct ?? '?'}% of the budget)`,
      table_prefix: p.table_prefix,
      counts: c,
      totals: p.totals,
      days: p.days,
      missing_days: p.missing_days,
      files_already_imported: p.files_already_imported,
      ignored_columns: p.ignored_columns,
      warnings: p.warnings,
    },
  },
];
