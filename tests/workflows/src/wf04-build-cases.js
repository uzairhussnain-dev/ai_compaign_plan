// TEST | WF-04, part 1. 10 posts: 2 carousels (5 slides each), 1 feed post, 5 stories, 2 Reels = 18 images.
const content = $input.first().json;
if (content.error || !content.counts || content.counts.generated !== 10) throw new Error(`test setup failed in WF-03: ${JSON.stringify(content).slice(0, 300)}`);
const [a, b] = $('Create Campaigns').all().map((i) => i.json.campaign_id);
const cases = [
  { name: 'first run builds 18 creatives for 10 posts', campaign_id: a, checks: { status: 'created', 'counts.posts': 10, 'counts.assets': 18, 'counts.created': 18, 'counts.ready_to_render': 18, 'counts.rendered': 0, campaign_status: 'content_ready' } },
  { name: 'second run before rendering adds nothing', campaign_id: a, checks: { status: 'waiting_for_render', 'counts.created': 0, 'counts.updated': 0, 'counts.skipped_unchanged': 18 } },
  { name: 'campaign without content is rejected', campaign_id: b, expect_error: 'has no content in test_generated_content' },
  { name: 'missing campaign is rejected', campaign_id: 'CMP-20991215-deadbeef', expect_error: 'was not found in test_campaigns' },
  { name: 'malformed campaign_id is rejected', campaign_id: '../../etc', expect_error: 'is not a valid campaign ID' },
];
return cases.map((c) => ({ json: c }));
