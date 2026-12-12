// WF-01 | Build Run Result
// One summary item: { ok, workflow, status, duplicate_prevented, ids, counts, warnings, ... }.
const vc = $('Validate Campaign Config').first().json;
const ran = (name) => {
  try {
    return $(name).isExecuted;
  } catch (e) {
    return false;
  }
};
const insert = ran('Insert Campaign') ? $('Insert Campaign').first().json : null;
const created = !!insert && insert.count === 1;
const brand = created && ran('Upsert Brand Settings') ? $('Upsert Brand Settings').first().json : null;
const bootstrap = $('Ensure Tables Exist').first().json;
const row = vc.campaign_row;
return [
  {
    json: {
      ok: true,
      workflow: $workflow.name,
      status: created ? 'created' : 'already_initialized',
      duplicate_prevented: !created,
      message: created
        ? `Campaign ${vc.campaign_id} created (${row.start_date} to ${row.end_date}, PKR ${row.budget_total}, PKR ${row.budget_daily}/day)`
        : `Campaign ${vc.campaign_id} already exists; nothing was written`,
      campaign_id: vc.campaign_id,
      campaign_name: row.campaign_name,
      start_date: row.start_date,
      end_date: row.end_date,
      duration_days: row.duration_days,
      budget_total: row.budget_total,
      budget_daily: row.budget_daily,
      currency: row.currency,
      config_hash: vc.config_hash,
      created_at_pkt: created ? row.created_at : null,
      table_prefix: vc.table_prefix,
      ids: { campaign_id: vc.campaign_id },
      counts: {
        tables_created: (bootstrap.created || []).length,
        campaigns_inserted: created ? 1 : 0,
        brand_settings_upserted: brand ? brand.count : 0,
      },
      warnings: vc.warnings,
    },
  },
];
