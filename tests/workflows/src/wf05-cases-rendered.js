// TEST | WF-05, part 2: every action and every block, in order.
const synced = $input.first().json;
if (synced.error || !synced.counts || synced.counts.rendered !== 18) throw new Error(`test setup failed: the renders were not recorded: ${JSON.stringify(synced).slice(0, 300)}`);
const base = { campaign_id: synced.campaign_id, table_prefix: 'test_', test_override: { allow_placeholder_brand: true } };
return [
  { name: 'list_pending shows 10 posts waiting for review', action: 'list_pending', checks: { status: 'listed', 'counts.states.pending': 10, 'posts.length': 10 } },
  { name: 'an unapproved post cannot be packaged', action: 'prepare_package', post_ids: ['D1-01'], expect_error: 'D1-01 is not approved (pending)' },
  { name: 'packaging before any approval is blocked', action: 'prepare_package', expect_error: 'no approved posts to package' },
  { name: 'approve three named posts', action: 'approve', post_ids: ['D1-01', 'D1-02', 'D2-02'], approval_notes: 'Checked text and images', checks: { status: 'approved', 'counts.changed': 3, 'counts.states.approved': 3, 'counts.states.pending': 7 } },
  { name: 'approving them again changes nothing', action: 'approve', post_ids: ['D1-01', 'D1-02', 'D2-02'], checks: { status: 'no_change', 'counts.changed': 0, 'counts.unchanged': 3 } },
  { name: 'reject one post', action: 'reject', post_ids: ['D3-01'], approval_notes: 'Rewrite the question', checks: { status: 'rejected', 'counts.changed': 1, 'counts.states.rejected': 1 } },
  { name: 'a mixed request is all or nothing', action: 'prepare_package', post_ids: ['D1-01', 'D3-01'], expect_error: 'D3-01 is not approved (rejected)' },
  { name: 'a placeholder brand name blocks packaging', action: 'prepare_package', test_override: null, expect_error: 'the brand name is still a placeholder' },
  { name: 'package the three approved posts', action: 'prepare_package', checks: { status: 'package_prepared', 'counts.changed': 3, 'counts.in_package': 3, 'counts.states.prepared': 3 } },
  { name: 'packaging again adds nothing', action: 'prepare_package', checks: { status: 'no_change', 'counts.changed': 0, 'counts.in_package': 3 } },
  { name: 'only a packaged post can be marked as published', action: 'mark_published', post_ids: ['D4-02'], expect_error: 'D4-02 is not in the approved publishing package' },
  { name: 'mark one post as published', action: 'mark_published', post_ids: ['D1-01'], checks: { status: 'marked_published', 'counts.changed': 1, 'counts.in_package': 2, 'counts.states.published': 1 } },
  { name: 'packaging a published post again is blocked', action: 'prepare_package', post_ids: ['D1-01'], expect_error: 'publishing it again is blocked' },
  { name: 'marking it as published twice is blocked', action: 'mark_published', post_ids: ['D1-01'], expect_error: 'is already marked as published' },
  { name: 'approve without naming posts is rejected', action: 'approve', expect_error: 'approve needs post_ids' },
  { name: 'unknown post is rejected', action: 'approve', post_ids: ['D9-09'], expect_error: 'post "D9-09" does not exist' },
  { name: 'missing campaign is rejected', campaign_id: 'CMP-20991215-deadbeef', expect_error: 'was not found in test_campaigns' },
  { name: 'unsupported action is rejected', action: 'publish_now', expect_error: 'action "publish_now" is not supported' },
].map((c) => ({ json: { ...base, ...c } }));
