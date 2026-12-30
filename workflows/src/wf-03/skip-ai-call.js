// WF-03 | Skip AI Call: keeps one reply per slot, so replies stay aligned with slots.
return $input.all().map(() => ({ json: { error: 'skipped after an earlier permanent AI failure' } }));
