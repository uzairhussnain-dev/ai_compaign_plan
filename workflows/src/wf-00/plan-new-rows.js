// WF-00 | Plan New Rows
// Insert never creates a second row with the same primary key: rows whose key
// already exists are skipped and reported back as skipped_duplicates.
const req = $('Validate Request').first().json;
const existing = new Set(
  $input
    .all()
    .map((i) => i.json[req.pk])
    .filter((v) => v !== undefined && v !== null),
);
const fresh = req.rows.filter((r) => !existing.has(r[req.pk]));
if (fresh.length === 0) return [{ json: { __no_items: true } }];
return fresh.map((r) => ({ json: r }));
