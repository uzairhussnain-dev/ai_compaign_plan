// TEST | WF-05, part 2: D2-02 was approved and packaged, then its image went back to ready_to_render.
if ($input.first().json.count !== 1) throw new Error('the test image was not found');
return [{ json: { campaign_id: $('Use Test Campaign').first().json.campaign_id, table_prefix: 'test_', test_override: { allow_placeholder_brand: true }, action: 'prepare_package', post_ids: ['D2-02'] } }];
