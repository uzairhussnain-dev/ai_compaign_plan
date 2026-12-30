// WF-03 | Plan Content
// Decides which calendar slots still need content. A slot that already has a
// generated_content row is never generated again; if only its status was left behind
// (an interrupted run), the status is repaired.
const { campaign, table_prefix } = $('Check Campaign').first().json;
const byDay = (a, b) => a.day_number - b.day_number || String(a.scheduled_time).localeCompare(String(b.scheduled_time)) || a.calendar_id.localeCompare(b.calendar_id);
const calendar = ($('Read Calendar').first().json.rows || []).filter((r) => r.campaign_id === campaign.campaign_id && r.status !== 'skipped').sort(byDay);
const personas = $('Read Personas').first().json.rows || [];
const existing = new Set(($('Read Existing Content').first().json.rows || []).map((r) => r.calendar_id));
const errors = [];
if (calendar.length === 0) errors.push(`campaign ${campaign.campaign_id} has no content calendar in ${table_prefix}content_calendar; run WF-02 first`);
const slots = calendar.filter((r) => !existing.has(r.calendar_id));
const repair = calendar.filter((r) => existing.has(r.calendar_id) && r.status === 'planned');
// Only "planned" slots move forward; later statuses are never set back.
const markIds = [...slots.filter((s) => s.status === 'planned'), ...repair].map((r) => r.calendar_id);
return [
  {
    json: {
      ready: errors.length === 0,
      errors,
      table_prefix,
      slots: slots.map((s) => ({ ...s, persona: personas.find((p) => p.persona_id === s.persona_id) || null })),
      has_slots: slots.length > 0,
      needs_repair: repair.length > 0,
      skipped: calendar.length - slots.length,
      calendar_total: calendar.length,
      mark_ids: markIds,
      mark_filter: (markIds.length ? markIds : ['none']).map((id) => ({ column: 'calendar_id', value: id })),
      new_campaign_status: ['initialized', 'strategy_ready'].includes(campaign.status) ? 'content_ready' : campaign.status,
    },
  },
];
