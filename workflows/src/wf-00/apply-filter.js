// WF-00 | Apply Filter
// Data Table reads fetch the table; the caller's filter and limit are applied here.
const req = $('Validate Request').first().json;
// SHARED_FILTER
const rows = $input
  .all()
  .map((i) => i.json)
  .filter((r) => r && r.id !== undefined);
const matched = rows.filter((r) => matchesFilter(r, req.conditions, req.match, req.column_types)).slice(0, req.limit);
if (matched.length === 0) return [{ json: { __no_items: true } }];
return matched.map((r) => ({ json: r }));
