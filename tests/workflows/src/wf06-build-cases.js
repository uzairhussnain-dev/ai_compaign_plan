// TEST | WF-06: runs in order. All numbers are fictional (tests/fixtures/ads).
const id = $('Create Campaign').first().json.campaign_id;
if (!id || $input.first().json.count !== 1) throw new Error(`test setup failed: ${JSON.stringify($input.first().json).slice(0, 200)}`);
return [
  { name: 'empty folder is refused', folder: 'empty', expect_error: 'no CSV file in assets/generated/_test-imports/empty/' },
  { name: 'first export: one day imported, totals line skipped', folder: 'day1', checks: { status: 'imported', 'counts.files_new': 1, 'counts.rows_new': 1, 'totals.spend': 310.25, 'totals.budget_used_pct': 15.5, campaign_status: 'running' } },
  { name: 'same file again changes nothing', folder: 'day1', checks: { status: 'no_new_files', 'counts.files_already_imported': 1, 'counts.rows_new': 0, 'counts.rows_updated': 0, 'totals.spend': 310.25 } },
  { name: 'later export: day 1 corrected, day 2 added, other dates left out', folder: 'day2', checks: { status: 'imported', 'counts.files_new': 1, 'counts.files_already_imported': 1, 'counts.rows_new': 1, 'counts.rows_updated': 1, 'counts.rows_outside_dates': 1, 'totals.spend': 1650.75, 'totals.budget_used_pct': 82.5 }, warns: ['BUDGET: 82.5%', 'outside 2099-12-15 to 2099-12-19'] },
  { name: 'the older file in the folder never overwrites newer numbers', folder: 'day1', checks: { status: 'no_new_files', 'totals.spend': 1650.75 } },
  { name: 'another currency is refused', folder: 'usd', expect_error: 'the currency is USD, expected PKR' },
  { name: 'an export without a daily breakdown is refused', folder: 'no-day', expect_error: 'not one day' },
  { name: 'text instead of a number is refused', folder: 'bad-number', expect_error: '"about 300" is not a valid number' },
  { name: 'missing campaign is refused', folder: 'day1', campaign_id: 'CMP-20991215-deadbeef', expect_error: 'was not found in test_campaigns' },
  { name: 'malformed campaign_id is refused', folder: 'day1', campaign_id: 'x', expect_error: 'is not a valid campaign ID' },
].map(({ folder, ...c }) => ({ json: { campaign_id: id, table_prefix: 'test_', test_override: { folder }, ...c } }));
