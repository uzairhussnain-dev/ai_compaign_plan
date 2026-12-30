// TEST | WF-03: how long the paced run took.
return [{ json: { elapsed_ms: Date.now() - $('Start Mock Run').first().json.started_ms, result: $input.first().json } }];
