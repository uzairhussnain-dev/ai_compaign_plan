// WF-00 | Plan Missing Tables
// Reports which data-model tables are missing (the Create chain that follows creates
// them; existing tables are left untouched) and which existing tables have columns
// that differ from config/data-model.json (reported as drift, never altered).
const req = $('Validate Request').first().json;
const existing = $input.all().map((i) => i.json).filter((t) => t && typeof t.name === 'string');
const byName = new Map(existing.map((t) => [t.name, t]));
const missing = [];
const drift = [];
for (const def of req.table_defs) {
  const found = byName.get(def.table_name);
  if (!found) {
    missing.push(def.table_name);
    continue;
  }
  if (Array.isArray(found.columns)) {
    const have = new Map(found.columns.map((c) => [c.name, c.type]));
    const absent = def.columns.filter((c) => !have.has(c.name)).map((c) => c.name);
    const wrongType = def.columns.filter((c) => have.has(c.name) && have.get(c.name) !== c.type).map((c) => `${c.name} (${have.get(c.name)} != ${c.type})`);
    if (absent.length || wrongType.length) drift.push({ table: def.table_name, missing_columns: absent, type_mismatches: wrongType });
  }
}
return [{ json: { missing, drift } }];
