// TEST | WF-00: one item per request, run in order. Uses only test_ tables,
// which are dropped at the start and at the end. All values are obviously fake.
const T = { table_prefix: 'test_' };
const NOW = '2026-12-12T12:00:00+05:00';
const CMP = 'CMP-20991201-0000test';
const campaign = {
  campaign_id: CMP,
  campaign_name: 'Automated test campaign',
  brand_name: 'BRAND_NAME_PLACEHOLDER',
  niche: 'AI & Business Automation',
  platform: 'instagram',
  country: 'PK',
  target_audience: ['Small businesses', 'Startups'],
  objective: 'awareness_engagement',
  start_date: '2099-12-01',
  end_date: '2099-12-05',
  duration_days: 5,
  budget_total: 2000,
  budget_daily: 400,
  currency: 'PKR',
  status: 'initialized',
  config_hash: 'test-config-hash',
  created_at: NOW,
  updated_at: NOW,
};
const CMP2 = 'CMP-20991208-0001test';
const campaign2 = { ...campaign, campaign_id: CMP2, campaign_name: 'Second automated test campaign', start_date: '2099-12-08', end_date: '2099-12-12' };
const adRow = {
  record_id: 'ADR-2099-12-01-test0001',
  campaign_id: CMP,
  report_date: '2099-12-01',
  meta_campaign_name: 'Test campaign',
  source: 'manual_entry',
  currency: 'PKR',
  amount_spent: null, // not reported
  reach: '', // blank cell
  // impressions: omitted entirely
  link_clicks: 0, // a real measured zero
  import_batch_id: 'IMP-TEST-0001',
  imported_at: NOW,
};

const cases = [
  { name: 'clean start: drop old test tables', action: 'drop_test_tables', options: T, checks: [['ok', 'eq', true]] },
  { name: 'bootstrap creates 12 tables', action: 'bootstrap', options: T, checks: [['created.length', 'eq', 12], ['existing.length', 'eq', 0]] },
  { name: 'bootstrap again creates nothing', action: 'bootstrap', options: T, checks: [['created.length', 'eq', 0], ['existing.length', 'eq', 12], ['drift.length', 'eq', 0]] },
  { name: 'list_tables sees all 12', action: 'list_tables', options: T, checks: [['count', 'eq', 12], ['missing.length', 'eq', 0]] },
  { name: 'insert campaign', action: 'insert', table: 'campaigns', payload: campaign, options: T, checks: [['count', 'eq', 1], ['skipped_duplicates.length', 'eq', 0], ['rows.0.target_audience', 'eq', '["Small businesses","Startups"]'], ['rows.0.budget_total', 'eq', 2000]] },
  { name: 'insert same key is skipped', action: 'insert', table: 'campaigns', payload: campaign, options: T, checks: [['count', 'eq', 0], ['skipped_duplicates.0', 'eq', CMP]] },
  { name: 'upsert updates existing row', action: 'upsert', table: 'campaigns', payload: { ...campaign, status: 'strategy_ready' }, options: T, checks: [['count', 'eq', 1], ['rows.0.status', 'eq', 'strategy_ready']] },
  { name: 'upsert again stays one row', action: 'upsert', table: 'campaigns', payload: { ...campaign, status: 'strategy_ready' }, options: T, checks: [['count', 'eq', 1]] },
  { name: 'list shows exactly one campaign', action: 'list', table: 'campaigns', options: T, checks: [['count', 'eq', 1]] },
  { name: 'insert a second campaign (filters must discriminate)', action: 'insert', table: 'campaigns', payload: campaign2, options: T, checks: [['count', 'eq', 1]] },
  { name: 'get by primary key', action: 'get', table: 'campaigns', filter: { campaign_id: CMP }, options: T, checks: [['found', 'eq', true], ['count', 'eq', 1], ['row.campaign_id', 'eq', CMP], ['row.status', 'eq', 'strategy_ready'], ['row.duration_days', 'eq', 5], ['row.campaign_name', 'eq', 'Automated test campaign'], ['row.start_date', 'eq', '2099-12-01'], ['row.end_date', 'eq', '2099-12-05'], ['row.created_at', 'eq', '2026-12-12T12:00:00.000+05:00']] },
  { name: 'filter on a date-only column matches the calendar day', action: 'list', table: 'campaigns', filter: { start_date: '2099-12-01' }, options: T, checks: [['count', 'eq', 1], ['rows.0.campaign_id', 'eq', CMP]] },
  { name: 'exists true', action: 'exists', table: 'campaigns', filter: { campaign_id: CMP }, options: T, checks: [['exists', 'eq', true]] },
  { name: 'exists false', action: 'exists', table: 'campaigns', filter: { campaign_id: 'CMP-NOPE' }, options: T, checks: [['exists', 'eq', false]] },
  { name: 'insert ad row with missing metrics', action: 'insert', table: 'ad_analytics', payload: adRow, options: T, checks: [['count', 'eq', 1]] },
  { name: 'missing metrics read back as null, real zero as 0', action: 'get', table: 'ad_analytics', filter: { record_id: adRow.record_id }, options: T, checks: [['row.amount_spent', 'isNull'], ['row.reach', 'isNull'], ['row.impressions', 'isNull'], ['row.profile_visits', 'isNull'], ['row.link_clicks', 'eq', 0]] },
  { name: 'update by filter changes only the matching row', action: 'update', table: 'campaigns', filter: { campaign_id: CMP }, payload: { status: 'content_ready', updated_at: NOW }, options: T, checks: [['count', 'eq', 1], ['rows.0.campaign_id', 'eq', CMP], ['rows.0.status', 'eq', 'content_ready']] },
  { name: 'the other campaign is untouched', action: 'get', table: 'campaigns', filter: { campaign_id: CMP2 }, options: T, checks: [['found', 'eq', true], ['row.status', 'eq', 'initialized']] },
  { name: 'list with a status filter returns one of two', action: 'list', table: 'campaigns', filter: { status: 'content_ready' }, options: T, checks: [['count', 'eq', 1], ['rows.0.campaign_id', 'eq', CMP]] },
  { name: 'list with any-match on two keys returns both', action: 'list', table: 'campaigns', filter: [{ column: 'campaign_id', value: CMP }, { column: 'campaign_id', value: CMP2 }], options: { ...T, match: 'any' }, checks: [['count', 'eq', 2]] },
  { name: 'list with limit 1 returns one', action: 'list', table: 'campaigns', options: { ...T, limit: 1 }, checks: [['count', 'eq', 1]] },
  { name: 'update matching nothing changes nothing', action: 'update', table: 'campaigns', filter: { campaign_id: 'CMP-NOPE' }, payload: { status: 'running' }, options: T, checks: [['count', 'eq', 0]] },
  { name: 'log writes execution_log', action: 'log', payload: { workflow: 'TEST | WF-00 Data Access Tests', execution_id: 'test-exec-1', event: 'tests_ran', message: 'log action works' }, options: T, checks: [['table', 'eq', 'execution_log'], ['count', 'eq', 1], ['rows.0.log_id', 'startsWith', 'LOG-test-exec-1-tests_ran-'], ['rows.0.level', 'eq', 'info']] },
  { name: 'list with filter and limit', action: 'list', table: 'ad_analytics', filter: { campaign_id: CMP }, options: { ...T, limit: 10 }, checks: [['count', 'eq', 1]] },
  { name: 'reject unknown table', action: 'list', table: 'customers', options: T, expect_error: 'unknown table "customers"' },
  { name: 'reject unknown column', action: 'insert', table: 'campaigns', payload: { ...campaign, campaign_id: 'CMP-X1', colour: 'blue' }, options: T, expect_error: 'unknown column "colour"' },
  { name: 'reject invalid enum', action: 'insert', table: 'campaigns', payload: { ...campaign, campaign_id: 'CMP-X2', status: 'live' }, options: T, expect_error: '"status" value "live" is not one of' },
  { name: 'reject missing required column', action: 'insert', table: 'campaigns', payload: { ...campaign, campaign_id: 'CMP-X3', campaign_name: '' }, options: T, expect_error: 'required column "campaign_name"' },
  { name: 'reject text in a number column', action: 'insert', table: 'ad_analytics', payload: { ...adRow, record_id: 'ADR-X4', reach: 'lots' }, options: T, expect_error: '"reach" must be a number' },
  { name: 'reject object in a plain text column', action: 'insert', table: 'campaigns', payload: { ...campaign, campaign_id: 'CMP-X5', niche: { a: 1 } }, options: T, expect_error: '"niche" must be text' },
  { name: 'reject drop on campaign tables', action: 'drop_test_tables', options: { table_prefix: 'mkt_' }, expect_error: 'only works with table_prefix "test_"' },
  { name: 'reject update without filter', action: 'update', table: 'campaigns', payload: { status: 'running' }, options: T, expect_error: 'update needs a filter' },
  { name: 'reject unknown action', action: 'truncate', table: 'campaigns', options: T, expect_error: 'unknown action "truncate"' },
  { name: 'clean end: drop test tables', action: 'drop_test_tables', options: T, checks: [['count', 'eq', 12]] },
];

return cases.map((c) => ({ json: { table: null, payload: null, filter: null, ...c } }));
