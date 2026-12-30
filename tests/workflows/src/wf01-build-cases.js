// TEST | WF-01: runs in order against test_ tables (dropped before and after).
// Valid cases use a start date far in the future; invalid cases use test-only overrides.
const T = 'test_';
const START = '2099-12-15';
const cases = [
  { name: 'first run creates the campaign', start_date: START, checks: [['status', 'eq', 'created'], ['duplicate_prevented', 'eq', false], ['campaign_id', 'match', '^CMP-20991215-[0-9a-f]{8}$'], ['end_date', 'eq', '2099-12-19'], ['budget_total', 'eq', 2000], ['budget_daily', 'eq', 400], ['counts.campaigns_inserted', 'eq', 1], ['counts.tables_created', 'eq', 12], ['created_at_pkt', 'match', '\\+05:00$']] },
  { name: 'second run is blocked as a duplicate', start_date: START, checks: [['status', 'eq', 'already_initialized'], ['duplicate_prevented', 'eq', true], ['counts.campaigns_inserted', 'eq', 0], ['counts.tables_created', 'eq', 0]] },
  { name: 'budget above the PKR 2,000 cap is rejected', start_date: START, overrides: { budget_total: 2500, budget_daily: 500 }, expect_error: 'budget_total exceeds cap 2000' },
  { name: 'start date in the past is rejected', start_date: '2020-01-01', expect_error: 'is in the past' },
  { name: 'missing start date is rejected', start_date: '', overrides: { start_date: null }, expect_error: 'start_date is required' },
  { name: 'duration other than 5 days is rejected', start_date: START, overrides: { duration_days: 7, budget_daily: 285 }, expect_error: 'duration_days must be 5' },
  { name: 'objective other than awareness is rejected', start_date: START, overrides: { objective: 'sales' }, expect_error: 'objective must be "awareness_engagement"' },
  { name: 'a different campaign name gives a new campaign', start_date: START, campaign_name: 'Second automated test pilot', checks: [['status', 'eq', 'created'], ['campaign_id', 'match', '^CMP-20991215-[0-9a-f]{8}$']] },
];
return cases.map((c) => ({ json: { campaign_name: null, overrides: null, table_prefix: T, ...c } }));
