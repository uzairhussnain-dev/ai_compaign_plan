// WF-05 | Build Run Result
const r = $('Review Posts').first().json;
const { campaign, package_file } = $('Check Campaign').first().json;
const s = r.counts.states;
const open = (s.pending || 0) + (s.changed_after_approval || 0);
const DONE = { list_pending: 'listed', approve: 'approved', reject: 'rejected', prepare_package: 'package_prepared', mark_published: 'marked_published' };
const status = r.action !== 'list_pending' && r.counts.changed === 0 ? 'no_change' : DONE[r.action];
const what = r.changed_posts.length ? `: ${r.changed_posts.join(', ')}` : '';
const next = {
  list_pending: open ? 'Look at each caption and image, then run WF-05 with action "approve" or "reject" and post_ids' : null,
  approve: 'Run WF-05 with action "prepare_package"',
  prepare_package: 'Post from the package in Meta Business Suite, then run WF-05 with action "mark_published" and post_ids',
}[r.action];
return [
  {
    json: {
      ok: true,
      workflow: $workflow.name,
      status,
      action: r.action,
      campaign_id: campaign.campaign_id,
      message: `${status}${what} (${open} waiting for review, ${(s.approved || 0) + (s.prepared || 0)} approved, ${s.rejected || 0} rejected, ${s.published || 0} published, ${s.not_ready || 0} not ready)`,
      table_prefix: r.table_prefix,
      counts: r.counts,
      changed_posts: r.changed_posts,
      package_file: r.write_package ? `assets/generated/${package_file}` : null,
      next_step: next || null,
      warnings: r.warnings,
      posts: r.action === 'list_pending' ? r.posts : r.posts.map((p) => ({ post: p.post, state: p.state })),
    },
  },
];
