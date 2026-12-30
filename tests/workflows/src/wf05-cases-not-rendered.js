// TEST | WF-05, part 1: nothing is rendered yet, so nothing can be approved or packaged.
const made = $input.first().json;
if (made.error || !made.counts || made.counts.ready_to_render !== 18) throw new Error(`test setup failed in WF-04: ${JSON.stringify(made).slice(0, 300)}`);
const base = { campaign_id: made.campaign_id, table_prefix: 'test_', test_override: { allow_placeholder_brand: true } };
return [
  { name: 'list_pending (default action) shows 10 posts as not ready', checks: { status: 'listed', 'counts.posts': 10, 'counts.states.not_ready': 10, 'counts.changed': 0 } },
  { name: 'approving a post without rendered images is blocked', action: 'approve', post_ids: ['D1-02'], expect_error: '5 of 5 images are not rendered' },
  { name: 'packaging a post without rendered images is blocked', action: 'prepare_package', post_ids: ['D1-02'], expect_error: 'D1-02 cannot be packaged' },
  { name: 'packaging with nothing approved is blocked', action: 'prepare_package', expect_error: 'no approved posts to package' },
].map((c) => ({ json: { ...base, ...c } }));
