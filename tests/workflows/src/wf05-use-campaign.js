// TEST | WF-05, part 2: the campaign part 1 left behind.
const rows = $input.first().json.rows || [];
if (rows.length !== 1) throw new Error(`expected the one test campaign from part 1, found ${rows.length}`);
return [{ json: { campaign_id: rows[0].campaign_id } }];
