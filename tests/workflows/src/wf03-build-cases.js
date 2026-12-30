// TEST | WF-03: requests, run in order on test_ tables.
const planned = $input.all().map((i) => i.json);
if (planned.length !== 3 || planned.some((p) => p.calendar_items !== 10)) throw new Error(`test setup failed in WF-02: ${JSON.stringify(planned).slice(0, 300)}`);
const [a, b, , d] = $('Create Campaigns').all().map((i) => i.json.campaign_id);
const off = { enabled: false };
const cases = [
  { name: 'AI off: template content for all 10 slots', campaign_id: a, ai_override: off, checks: { status: 'created', campaign_status: 'content_ready', 'counts.calendar_items': 10, 'counts.generated': 10, 'counts.template_fallback': 10, 'counts.needs_review': 0, 'counts.skipped_duplicates': 0, 'warnings.length': 0 } },
  { name: 'second run creates no duplicates', campaign_id: a, ai_override: off, checks: { status: 'already_exists', 'counts.generated': 0, 'counts.skipped_duplicates': 10 } },
  { name: 'AI on without a credential: all 10 slots fall back', campaign_id: b, ai_override: { enabled: true }, checks: { status: 'created', 'counts.generated': 10, 'counts.template_fallback': 10, 'fallbacks.length': 10, 'warnings.length': 1 } },
  { name: 'empty calendar is rejected', campaign_id: d, ai_override: off, expect_error: 'has no content calendar in test_content_calendar' },
  { name: 'missing campaign is rejected', campaign_id: 'CMP-20991215-deadbeef', expect_error: 'was not found in test_campaigns' },
  { name: 'malformed campaign_id is rejected', campaign_id: 'nope', expect_error: 'is not a valid campaign ID' },
  { name: 'unsupported ai_override is rejected', campaign_id: a, ai_override: { temperature: 2 }, expect_error: 'ai_override.temperature is not supported' },
];
return cases.map((c) => ({ json: { ai_override: null, table_prefix: 'test_', ...c } }));
