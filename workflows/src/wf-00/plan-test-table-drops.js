// WF-00 | Plan Test Table Drops
// Only tables named exactly test_<data-model table> are deleted. Nothing else,
// whatever its name, can be dropped through WF-00.
const req = $('Validate Request').first().json;
const allowed = new Set(req.table_defs.map((d) => d.table_name));
const drops = $input
  .all()
  .map((i) => i.json)
  .filter((t) => t && typeof t.name === 'string' && t.name.startsWith('test_') && allowed.has(t.name));
if (drops.length === 0) return [{ json: { __no_items: true } }];
return drops.map((t) => ({ json: { id: t.id, name: t.name } }));
