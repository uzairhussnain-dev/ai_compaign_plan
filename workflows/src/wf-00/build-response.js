// WF-00 | Build Response
// One response shape for every action and every backend:
// { ok, action, table, backend, physical_table, rows, count, ... }.
// Rows contain exactly the data-model columns; a value the store does not
// have comes back as null (never 0, never invented).
const req = $('Validate Request').first().json;
const isMarker = (j) => !j || Object.keys(j).length === 0 || j.__no_items === true;
const input = $input.all().map((i) => i.json).filter((j) => !isMarker(j));
const ran = (name) => {
  try {
    return $(name).isExecuted;
  } catch (e) {
    return false;
  }
};

// Dates come back readable and independent of the server's timezone:
// *_date columns as YYYY-MM-DD, timestamps as ISO 8601 in Asia/Karachi (+05:00).
const types = req.column_types || {};
function formatValue(c, v) {
  if (v === undefined || v === null) return null;
  if (types[c] !== 'date') return v;
  const ms = Date.parse(v);
  if (Number.isNaN(ms)) return v;
  if (/_date$/.test(c)) return new Date(ms).toISOString().slice(0, 10);
  return new Date(ms + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00');
}
function cleanRow(r) {
  const out = {};
  for (const c of req.columns) out[c] = formatValue(c, r[c]);
  return out;
}

const res = {
  ok: true,
  action: req.action,
  table: req.table,
  backend: req.backend,
  table_prefix: req.table_prefix,
  physical_table: req.physical_table ?? null,
  rows: [],
  count: 0,
  warnings: req.warnings ?? [],
};

switch (req.route) {
  case 'bootstrap': {
    const plan = $('Plan Missing Tables').first().json;
    const made = new Set(
      req.table_defs
        .filter((d) => ran(`Create Table ${d.table}`))
        .flatMap((d) => $(`Create Table ${d.table}`).all().map((i) => i.json.name)),
    );
    const all = req.table_defs.map((d) => d.table_name);
    const notCreated = plan.missing.filter((n) => !made.has(n));
    if (notCreated.length) throw new Error(`WF-00 bootstrap: tables not created: ${notCreated.join(', ')}`);
    res.created = plan.missing;
    res.existing = all.filter((n) => !plan.missing.includes(n));
    res.drift = plan.drift;
    res.count = all.length;
    if (res.drift.length) res.warnings = [...res.warnings, `${res.drift.length} existing table(s) differ from the data model; see drift`];
    break;
  }
  case 'list_tables': {
    const tables = input.filter((t) => typeof t.name === 'string' && t.name.startsWith(req.table_prefix));
    res.tables = tables.map((t) => ({ name: t.name, id: t.id, columns: Array.isArray(t.columns) ? t.columns.length : null }));
    const expected = req.table_defs.map((d) => d.table_name);
    res.missing = expected.filter((n) => !tables.some((t) => t.name === n));
    res.count = tables.length;
    break;
  }
  case 'drop_test_tables': {
    res.dropped = ran('Delete Test Table') ? $('Plan Test Table Drops').all().map((i) => i.json.name).filter(Boolean) : [];
    res.count = res.dropped.length;
    break;
  }
  case 'read': {
    res.rows = input.map(cleanRow);
    res.count = res.rows.length;
    if (req.action === 'get') {
      if (res.rows.length > 1) res.warnings = [...res.warnings, `${res.rows.length} rows share ${req.pk}; returning the first`];
      res.row = res.rows[0] ?? null;
      res.found = res.rows.length > 0;
    }
    if (req.action === 'exists') res.exists = res.rows.length > 0;
    break;
  }
  case 'insert': {
    const written = ran('Insert Rows') ? $('Insert Rows').all().map((i) => i.json).filter((j) => !isMarker(j)) : [];
    res.rows = written.map(cleanRow);
    res.count = res.rows.length;
    const writtenKeys = new Set(res.rows.map((r) => r[req.pk]));
    res.skipped_duplicates = req.requested_keys.filter((k) => !writtenKeys.has(k));
    break;
  }
  case 'upsert': {
    res.rows = input.map(cleanRow);
    res.count = res.rows.length;
    break;
  }
  case 'update': {
    const updated = ran('Update Rows') ? $('Update Rows').all().map((i) => i.json).filter((j) => !isMarker(j)) : [];
    res.rows = updated.map(cleanRow);
    res.count = res.rows.length;
    if (res.count === 0) res.warnings = [...res.warnings, 'no row matched the filter; nothing was updated'];
    break;
  }
  default:
    throw new Error(`WF-00 Build Response: unexpected route ${req.route}`);
}

return [{ json: res }];
