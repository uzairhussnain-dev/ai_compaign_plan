// TEST | WF-04, part 2: two runs for campaign A after rendering.
const rows = $input.first().json.rows || [];
const id = rows.length ? rows[0].campaign_id : 'CMP-00000000-00000000';
return [{ json: { campaign_id: id } }, { json: { campaign_id: id } }];
