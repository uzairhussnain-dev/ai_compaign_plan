// WF-03 | Stop Calling AI
// Reached when a failure cannot be fixed by trying again (no credential, key rejected,
// unknown model). Once this node has run, the loop skips the remaining calls.
return $input.all().map((i) => ({ json: { error: i.json.error } }));
