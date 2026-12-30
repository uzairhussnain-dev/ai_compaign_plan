// TEST | WF-03: campaign C keeps 5 slots, so the paced run stays short. Notes the start time.
return [{ json: { campaign_id: $('Create Campaigns').all()[2].json.campaign_id, started_ms: Date.now(), skipped_slots: $input.first().json.count } }];
