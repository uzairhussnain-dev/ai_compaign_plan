// WF-03 | Build Run Result (one shape for new content, repaired statuses and "nothing to do")
const ran = (name) => {
  try {
    return $(name).isExecuted;
  } catch (e) {
    return false;
  }
};
const run = $('Prepare Content Run').first().json;
const plan = $('Plan Content').first().json;
const campaign = $('Check Campaign').first().json.campaign;
const made = ran('Assemble Content') ? $('Assemble Content').first().json : { rows: [], fallbacks: [] };
const inserted = ran('Insert Content') ? $('Insert Content').first().json : { count: 0, skipped_duplicates: [] };
const count = (f) => made.rows.filter(f).length;
const status = plan.has_slots ? 'created' : plan.needs_repair ? 'statuses_repaired' : 'already_exists';
const counts = {
  calendar_items: plan.calendar_total,
  generated: inserted.count,
  skipped_duplicates: plan.skipped + (inserted.skipped_duplicates || []).length,
  ai_generated: count((r) => r.source === 'ai_generated'),
  template_fallback: count((r) => r.source === 'template_fallback'),
  needs_review: count((r) => r.status === 'needs_review'),
};
const reasons = [...new Set(made.fallbacks.map((f) => f.reason))];
const warnings = [];
if (made.fallbacks.length) warnings.push(`AI was enabled but ${made.fallbacks.length} of ${made.rows.length} posts use the template (${reasons.slice(0, 3).join(' | ')})`);
const message =
  status === 'created'
    ? `Content: ${counts.generated} posts (${counts.ai_generated} AI, ${counts.template_fallback} template), ${counts.needs_review} need review${made.fallbacks.length ? `; fallback: ${reasons.slice(0, 2).join(' | ')}` : ''}`
    : status === 'statuses_repaired'
      ? `Content already existed; ${plan.mark_ids.length} calendar status(es) repaired`
      : 'Content already exists for every calendar slot; nothing was written';
return [
  {
    json: {
      ok: true,
      workflow: $workflow.name,
      status,
      campaign_id: campaign.campaign_id,
      campaign_status: status === 'already_exists' ? campaign.status : plan.new_campaign_status,
      message,
      table_prefix: run.table_prefix,
      ai_enabled: run.ai.enabled,
      ids: { campaign_id: campaign.campaign_id, content_ids: made.rows.map((r) => r.content_id) },
      counts,
      fallbacks: made.fallbacks,
      warnings,
    },
  },
];
