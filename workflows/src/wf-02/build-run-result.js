// WF-02 | Build Run Result
const ran = (name) => {
  try {
    return $(name).isExecuted;
  } catch (e) {
    return false;
  }
};
const campaign = $('Check Campaign').first().json.campaign;
const run = $('Prepare Strategy Run').first().json;
if (!ran('Normalize Strategy')) {
  return [{ json: { ok: true, workflow: $workflow.name, status: 'already_exists', campaign_id: campaign.campaign_id, message: `A content calendar already exists for ${campaign.campaign_id}; nothing was written`, table_prefix: run.table_prefix, ids: { campaign_id: campaign.campaign_id }, counts: { personas: 0, calendar_items: 0 }, warnings: [] } }];
}
const n = $('Normalize Strategy').first().json;
const warnings = [];
if (n.source === 'template_fallback' && run.ai.enabled) warnings.push(`AI was enabled but the template strategy was used (${n.fallback_reason})`);
return [
  {
    json: {
      ok: true,
      workflow: $workflow.name,
      status: 'created',
      campaign_id: campaign.campaign_id,
      source: n.source,
      model: n.model,
      fallback_reason: n.fallback_reason,
      campaign_status: n.new_campaign_status,
      personas: $('Upsert Personas').first().json.count,
      calendar_items: $('Upsert Calendar').first().json.count,
      formats: [...new Set(n.calendar_rows.map((r) => r.format))].sort(),
      strategy: n.strategy,
      table_prefix: run.table_prefix,
      ids: { campaign_id: campaign.campaign_id, persona_ids: n.persona_rows.map((p) => p.persona_id), calendar_ids: n.calendar_rows.map((c) => c.calendar_id) },
      counts: { personas: $('Upsert Personas').first().json.count, calendar_items: $('Upsert Calendar').first().json.count, strategy_settings: $('Save Strategy Settings').first().json.count },
      warnings,
    },
  },
];
