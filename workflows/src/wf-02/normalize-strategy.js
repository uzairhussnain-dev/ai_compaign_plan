// WF-02 | Normalize Strategy
// Turns the strategy (AI or template) into audience_personas, content_calendar and
// strategy settings rows with deterministic IDs. Optional values stay null.
// SHARED_STRATEGY_RULES
const plan = $input.first().json;
const campaign = $('Check Campaign').first().json.campaign;
const docs = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const brand = docs.find((x) => x && Array.isArray(x.services) && x.visual);
const problems = validateStrategy(plan.strategy, brand, campaign.duration_days);
if (problems.length) throw new Error(`WF-02 ${plan.source} strategy is invalid: ${problems.join('; ')}`);

const now = new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00');
const cid = campaign.campaign_id;
const start = String(campaign.start_date).slice(0, 10);
const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const pad = (n) => String(n).padStart(2, '0');
const s = plan.strategy;

const personaRows = s.personas.map((p, i) => ({
  persona_id: `PER-${cid}-${pad(i + 1)}`,
  campaign_id: cid,
  persona_name: p.name.trim(),
  segment_id: p.segment_id,
  description: p.description.trim(),
  pain_points: JSON.stringify(p.pain_points),
  goals: JSON.stringify(p.goals),
  objections: Array.isArray(p.objections) && p.objections.length ? JSON.stringify(p.objections) : null,
  relevant_services: JSON.stringify(p.relevant_services),
  source: plan.source,
  model: plan.source === 'ai_generated' ? plan.model : null,
  created_at: now,
}));

const calendarRows = [];
for (const day of [...s.calendar].sort((a, b) => a.day - b.day)) {
  [...day.items]
    .sort((a, b) => a.time.localeCompare(b.time))
    .forEach((it, j) => {
      calendarRows.push({
        calendar_id: `CAL-${cid}-D${day.day}-${pad(j + 1)}`,
        campaign_id: cid,
        day_number: day.day,
        scheduled_date: addDays(start, day.day - 1),
        scheduled_time: it.time,
        format: it.format,
        content_pillar: it.pillar,
        service_id: it.service_id,
        persona_id: it.persona_ref ? personaRows[it.persona_ref - 1].persona_id : null,
        topic: it.topic.trim(),
        goal: it.goal,
        status: 'planned',
        created_at: now,
      });
    });
}

const key = (k) => `strategy.${cid}.${k}`;
const setting = (k, v, type) => ({ setting_key: key(k), setting_value: type === 'json' ? JSON.stringify(v) : String(v), value_type: type, source: 'workflow_generated', updated_at: now });
const strategyRows = [
  setting('positioning_statement', s.positioning_statement, 'string'),
  setting('key_messages', s.key_messages, 'json'),
  setting('content_pillars', s.content_pillars, 'json'),
  setting('source', plan.source, 'string'),
];
if (plan.model) strategyRows.push(setting('model', plan.model, 'string'));

return [
  {
    json: {
      source: plan.source,
      model: plan.model || null,
      fallback_reason: plan.fallback_reason || null,
      persona_rows: personaRows,
      calendar_rows: calendarRows,
      strategy_rows: strategyRows,
      new_campaign_status: campaign.status === 'initialized' ? 'strategy_ready' : campaign.status,
      strategy: { positioning_statement: s.positioning_statement, key_messages: s.key_messages, content_pillars: s.content_pillars },
    },
  },
];
