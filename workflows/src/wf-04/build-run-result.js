// WF-04 | Build Run Result
const plan = $('Plan Creatives').first().json;
const { campaign, dir, job_file } = $('Check Campaign').first().json;
const c = plan.counts;
const status = c.created ? 'created' : c.updated ? 'updated' : plan.pending ? 'waiting_for_render' : 'already_complete';
const message = `Creatives: ${c.assets} for ${c.posts} posts (${c.created} new, ${c.updated} updated, ${c.skipped_unchanged} unchanged); ${c.rendered} rendered, ${c.ready_to_render} ready to render, ${c.failed} failed`;
return [
  {
    json: {
      ok: true,
      workflow: $workflow.name,
      status,
      campaign_id: campaign.campaign_id,
      campaign_status: plan.new_campaign_status,
      message,
      table_prefix: plan.table_prefix,
      ids: { campaign_id: campaign.campaign_id },
      counts: c,
      render_job: plan.pending ? `assets/generated/${job_file}` : null,
      next_step: plan.pending ? `Run "npm run render -- --dir ${dir}" on the laptop, then run WF-04 again` : null,
      warnings: plan.warnings,
    },
  },
];
