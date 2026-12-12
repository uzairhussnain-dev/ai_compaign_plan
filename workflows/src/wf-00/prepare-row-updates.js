// WF-00 | Prepare Row Updates
// "Find Rows To Update" fetched the table; the caller's filter selects the rows here.
// Each item = { id, ...new values }. The Data Table node selects the row by its internal
// id and removes `id` from the values it writes.
const req = $('Validate Request').first().json;
// SHARED_FILTER
const values = req.rows[0];
const targets = $input
  .all()
  .map((i) => i.json)
  .filter((r) => r && r.id !== undefined && r.id !== null)
  .filter((r) => matchesFilter(r, req.conditions, req.match, req.column_types));
if (targets.length === 0) return [{ json: { __no_items: true } }];
return targets.map((r) => ({ json: { id: r.id, ...values } }));
