// TEST | WF-02: cases run in order. Campaign A and B were created by WF-01 on test_ tables.
const a = $('Create Campaign A').first().json;
const b = $('Create Campaign B').first().json;
if (!a.campaign_id || !b.campaign_id) throw new Error(`test setup failed: WF-01 did not create the campaigns (${JSON.stringify({ a, b }).slice(0, 300)})`);
const T = 'test_';
const cases = [
  { name: 'AI off: template strategy and 5-day calendar', campaign_id: a.campaign_id, ai_override: { enabled: false }, checks: [['status', 'eq', 'created'], ['source', 'eq', 'template_fallback'], ['fallback_reason', 'eq', 'ai_disabled'], ['personas', 'eq', 4], ['calendar_items', 'eq', 10], ['campaign_status', 'eq', 'strategy_ready'], ['formats', 'eq', ['carousel', 'feed_post', 'reel', 'story']], ['warnings.length', 'eq', 0]] },
  { name: 'second run does not overwrite the calendar', campaign_id: a.campaign_id, ai_override: { enabled: false }, checks: [['status', 'eq', 'already_exists'], ['counts.calendar_items', 'eq', 0]] },
  { name: 'AI on without a Gemini credential falls back to the template', campaign_id: b.campaign_id, ai_override: { enabled: true }, checks: [['status', 'eq', 'created'], ['source', 'eq', 'template_fallback'], ['fallback_reason', 'startsWith', 'ai_call_failed'], ['warnings.length', 'eq', 1], ['calendar_items', 'eq', 10]] },
  { name: 'missing campaign is rejected (logged by WF-99)', campaign_id: 'CMP-20991215-deadbeef', ai_override: { enabled: false }, expect_error: 'was not found in test_campaigns' },
  { name: 'malformed campaign_id is rejected (logged by WF-99)', campaign_id: 'not-a-campaign', expect_error: 'is not a valid campaign ID' },
  { name: 'unsupported ai_override is rejected (logged by WF-99)', campaign_id: a.campaign_id, ai_override: { temperature: 2 }, expect_error: 'ai_override.temperature is not supported' },
];
return cases.map((c) => ({ json: { ai_override: null, table_prefix: T, ...c } }));
