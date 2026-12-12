// WF-00 | Validate Request
// Backend-independent. Checks one request against config/data-model.json and
// normalizes it, so nothing reaches a storage node unless it is valid.
// Missing values stay null (a missing metric is never turned into 0).
const ROUTES = {
  bootstrap: 'bootstrap',
  list_tables: 'list_tables',
  drop_test_tables: 'drop_test_tables',
  get: 'read',
  list: 'read',
  exists: 'read',
  insert: 'insert',
  log: 'insert',
  upsert: 'upsert',
  update: 'update',
};
const BACKENDS = ['datatable', 'google_sheets'];
const CONDITIONS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'isEmpty', 'isNotEmpty'];
const RESERVED = ['id', 'createdAt', 'updatedAt'];
const KNOWN_OPTIONS = ['table_prefix', 'limit', 'match'];
const TEST_PREFIX = 'test_';
const MAX_ROWS = 500;
const MAX_LIMIT = 1000;
const DEFAULT_LIMIT = 50;

const errors = [];
const warnings = [];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

// Asia/Karachi is UTC+5 all year (no daylight saving).
function nowPk() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00');
}

// FNV-1a 32-bit, hex. Code nodes cannot load node:crypto; this is only for short, non-security IDs.
function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

const requests = $('Receive Data Request').all().map((i) => i.json);
const parsed = $input.all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const settings = parsed.find((c) => isObj(c) && isObj(c.data) && typeof c.data.backend === 'string');
const model = parsed.find((c) => isObj(c) && Array.isArray(c.tables));
const req = isObj(requests[0]) ? requests[0] : {};
const action = typeof req.action === 'string' ? req.action.trim().toLowerCase() : '';
const route = ROUTES[action];

function reject() {
  return [{ json: { valid: false, errors, warnings, action: action || null, table: req.table ?? null } }];
}

if (!settings) errors.push('config/settings.json could not be read or has no data.backend');
if (!model) errors.push('config/data-model.json could not be read or has no tables');
if (requests.length !== 1) errors.push(`send exactly one request per call (received ${requests.length}); put several rows in payload instead`);
if (!route) errors.push(`unknown action "${req.action ?? ''}"; allowed: ${Object.keys(ROUTES).join(', ')}`);
if (errors.length) return reject();

const backend = settings.data.backend;
if (!BACKENDS.includes(backend)) errors.push(`settings.data.backend "${backend}" is not one of ${BACKENDS.join(', ')}`);

const options = req.options === null || req.options === undefined ? {} : req.options;
if (!isObj(options)) errors.push('options must be an object');
const opts = isObj(options) ? options : {};
for (const k of Object.keys(opts)) if (!KNOWN_OPTIONS.includes(k)) warnings.push(`option "${k}" is ignored`);

const prefix = opts.table_prefix ?? settings.data.table_prefix;
if (typeof prefix !== 'string' || !/^[a-z][a-z0-9]{0,19}_$/.test(prefix)) {
  errors.push(`table_prefix "${prefix}" is invalid (lowercase letters/digits ending in "_", e.g. mkt_ or test_)`);
}
if (errors.length) return reject();

// ---------------------------------------------------------------- value rules
const PKT_MS = 5 * 3600 * 1000;
// Convention from the data model: date columns named *_date are calendar days, other date columns are timestamps.
const isDateOnly = (col) => col.type === 'date' && /_date$/.test(col.name);
function coerce(col, value, where) {
  if (value === undefined || value === null) return { value: null };
  let v = value;
  if (col.type === 'string') {
    if (typeof v === 'object') {
      if (!col.json) return { error: `${where}: "${col.name}" must be text, not ${Array.isArray(v) ? 'an array' : 'an object'}` };
      v = JSON.stringify(v);
    } else if (typeof v !== 'string') {
      v = String(v);
    }
    if (col.enum && v.trim() === '') return { value: null };
  } else if (col.type === 'number') {
    if (typeof v === 'string') {
      const t = v.trim();
      if (t === '') return { value: null };
      if (!/^-?\d+(\.\d+)?$/.test(t)) return { error: `${where}: "${col.name}" must be a number, got "${v}"` };
      v = Number(t);
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) return { error: `${where}: "${col.name}" must be a number, got ${JSON.stringify(value)}` };
  } else if (col.type === 'boolean') {
    if (typeof v === 'string') {
      const t = v.trim().toLowerCase();
      if (t === '') return { value: null };
      if (t !== 'true' && t !== 'false') return { error: `${where}: "${col.name}" must be true or false, got "${v}"` };
      v = t === 'true';
    }
    if (typeof v !== 'boolean') return { error: `${where}: "${col.name}" must be true or false, got ${JSON.stringify(value)}` };
  } else if (col.type === 'date') {
    if (typeof v === 'string' && v.trim() === '') return { value: null };
    const t = typeof v === 'string' ? v.trim().replace(' ', 'T') : '';
    const dateOnlyInput = /^\d{4}-\d{2}-\d{2}$/.test(t);
    const m = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(t);
    if (!dateOnlyInput && !m) return { error: `${where}: "${col.name}" must be an ISO date (YYYY-MM-DD or ISO 8601 date-time), got ${JSON.stringify(value)}` };
    // Never leave the meaning to the server's timezone: everything is stored as an explicit UTC instant.
    // Date-only columns (*_date) hold the calendar day as UTC midnight; timestamps without an offset are Asia/Karachi.
    const ms = dateOnlyInput ? Date.parse(isDateOnly(col) ? `${t}T00:00:00Z` : `${t}T00:00:00+05:00`) : Date.parse(m[3] ? t : `${t}+05:00`);
    if (Number.isNaN(ms) || (dateOnlyInput && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) !== t)) {
      return { error: `${where}: "${col.name}" is not a real date: ${JSON.stringify(value)}` };
    }
    v = isDateOnly(col) ? `${new Date(dateOnlyInput ? ms : ms + PKT_MS).toISOString().slice(0, 10)}T00:00:00.000Z` : new Date(ms).toISOString();
  }
  if (col.enum && v !== null && !col.enum.includes(v)) {
    return { error: `${where}: "${col.name}" value "${v}" is not one of: ${col.enum.join(', ')}` };
  }
  return { value: v };
}

// ------------------------------------------------------------- table routes
const base = { valid: true, errors: [], warnings, backend, action, route, table_prefix: prefix };

if (route === 'bootstrap' || route === 'list_tables' || route === 'drop_test_tables') {
  if (!isBlank(req.table)) warnings.push(`table "${req.table}" is ignored for action ${action}`);
  if (route === 'drop_test_tables' && prefix !== TEST_PREFIX) {
    errors.push(`drop_test_tables only works with table_prefix "${TEST_PREFIX}" (got "${prefix}")`);
  }
  const tableDefs = model.tables.map((t) => ({
    table: t.key,
    table_name: prefix + t.key,
    sheet_tab: t.sheet_tab,
    columns: t.columns.map((c) => ({ name: c.name, type: c.type })),
  }));
  for (const t of tableDefs) {
    for (const c of t.columns) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(c.name) || RESERVED.includes(c.name)) errors.push(`model column ${t.table}.${c.name} is not a valid Data Table column name`);
    }
  }
  if (errors.length) return reject();
  return [{ json: { ...base, table: null, table_defs: tableDefs } }];
}

// --------------------------------------------------------------- row routes
let tableKey = typeof req.table === 'string' ? req.table.trim() : '';
if (action === 'log') {
  if (tableKey && tableKey !== 'execution_log') errors.push(`action log always writes to execution_log (got table "${tableKey}")`);
  tableKey = 'execution_log';
}
const table = model.tables.find((t) => t.key === tableKey);
if (!table) {
  errors.push(`unknown table "${req.table ?? ''}"; allowed: ${model.tables.map((t) => t.key).join(', ')}`);
  return reject();
}
const colMap = Object.fromEntries(table.columns.map((c) => [c.name, c]));
const pkCols = table.columns.filter((c) => c.pk);
if (pkCols.length !== 1) {
  errors.push(`table ${tableKey} must have exactly one primary key column in the data model`);
  return reject();
}
const pk = pkCols[0].name;

function normalizeFilter(f) {
  if (f === undefined || f === null || f === '') return [];
  let list;
  if (Array.isArray(f)) list = f;
  else if (isObj(f)) {
    list = Object.entries(f).map(([column, value]) => (value === null ? { column, condition: 'isEmpty' } : { column, condition: 'eq', value }));
  } else {
    errors.push('filter must be an object {column: value} or an array of {column, condition, value}');
    return [];
  }
  const out = [];
  list.forEach((c, i) => {
    const where = `filter ${i + 1}`;
    if (!isObj(c)) return errors.push(`${where}: must be an object`);
    const column = c.column ?? c.keyName;
    const cond = c.condition ?? 'eq';
    const col = colMap[column];
    if (!col) return errors.push(`${where}: unknown column "${column}" for table ${tableKey}`);
    if (!CONDITIONS.includes(cond)) return errors.push(`${where}: condition "${cond}" is not one of ${CONDITIONS.join(', ')}`);
    if (cond === 'isEmpty' || cond === 'isNotEmpty') return out.push({ keyName: column, condition: cond });
    const raw = c.value !== undefined ? c.value : c.keyValue;
    if (raw === undefined || raw === null || raw === '') {
      return errors.push(`${where}: "${column}" needs a value (use condition isEmpty to match empty cells)`);
    }
    if (cond === 'like' || cond === 'ilike') {
      if (col.type !== 'string' || typeof raw !== 'string') return errors.push(`${where}: ${cond} works only on text columns with a text value`);
      return out.push({ keyName: column, condition: cond, keyValue: raw });
    }
    const r = coerce({ ...col, enum: null }, raw, where);
    if (r.error) return errors.push(r.error);
    out.push({ keyName: column, condition: cond, keyValue: r.value });
  });
  return out;
}

function normalizeRow(raw, i, mode) {
  const where = `row ${i + 1}`;
  if (!isObj(raw)) {
    errors.push(`${where}: must be an object`);
    return null;
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (RESERVED.includes(k)) {
      errors.push(`${where}: "${k}" is a reserved column name`);
      continue;
    }
    const col = colMap[k];
    if (!col) {
      errors.push(`${where}: unknown column "${k}" for table ${tableKey}`);
      continue;
    }
    if (v === undefined) continue;
    const r = coerce(col, v, where);
    if (r.error) errors.push(r.error);
    else out[k] = r.value;
  }
  for (const col of table.columns) {
    if (!col.required) continue;
    const present = Object.prototype.hasOwnProperty.call(out, col.name);
    if (mode === 'full' ? isBlank(out[col.name]) : present && isBlank(out[col.name])) {
      errors.push(`${where}: required column "${col.name}" is missing or empty`);
    }
  }
  return out;
}

const conditions = normalizeFilter(req.filter);
const match = opts.match === 'any' ? 'anyCondition' : 'allConditions';
if (opts.match !== undefined && opts.match !== 'any' && opts.match !== 'all') errors.push('options.match must be "all" or "any"');
const tableInfo = {
  table: tableKey,
  sheet_tab: table.sheet_tab,
  physical_table: prefix + tableKey,
  pk,
  columns: table.columns.map((c) => c.name),
  column_types: Object.fromEntries(table.columns.map((c) => [c.name, c.type])),
};

if (route === 'read') {
  let limit = DEFAULT_LIMIT;
  if (opts.limit !== undefined) {
    if (!Number.isInteger(opts.limit) || opts.limit < 1 || opts.limit > MAX_LIMIT) errors.push(`options.limit must be an integer from 1 to ${MAX_LIMIT}`);
    else limit = opts.limit;
  }
  if (action === 'get') {
    if (!conditions.some((c) => c.keyName === pk && c.condition === 'eq')) errors.push(`get needs filter {"${pk}": "<value>"} (the primary key)`);
    limit = 2;
  }
  if (action === 'exists') {
    if (conditions.length === 0) errors.push('exists needs a filter');
    limit = 1;
  }
  if (!isBlank(req.payload)) warnings.push(`payload is ignored for action ${action}`);
  if (errors.length) return reject();
  return [{ json: { ...base, ...tableInfo, conditions, match, limit, rows: [] } }];
}

// insert / log / upsert / update
let payloadRows = Array.isArray(req.payload) ? req.payload : req.payload === null || req.payload === undefined ? [] : [req.payload];
if (payloadRows.length === 0) errors.push(`${action} needs a payload (one row object or an array of rows)`);
if (payloadRows.length > MAX_ROWS) errors.push(`payload has ${payloadRows.length} rows; the limit is ${MAX_ROWS} per call`);
if (errors.length) return reject();

if (action === 'log') {
  payloadRows = payloadRows.map((r) => {
    if (!isObj(r)) return r;
    const row = { level: 'info', ...r };
    if (isBlank(row.logged_at)) row.logged_at = nowPk();
    if (isBlank(row.log_id)) {
      row.log_id = `LOG-${row.execution_id ?? 'na'}-${row.event ?? 'event'}-${fnv1a(`${row.workflow}|${row.entity_id ?? ''}|${row.message ?? ''}`)}`;
    }
    return row;
  });
}

if (route === 'update') {
  if (payloadRows.length !== 1) errors.push('update takes exactly one payload object (the new values)');
  if (conditions.length === 0) errors.push('update needs a filter, so it cannot change every row by accident');
  const row = normalizeRow(payloadRows[0], 0, 'partial');
  if (row && Object.prototype.hasOwnProperty.call(row, pk)) errors.push(`update cannot change the primary key "${pk}"; select the row with filter instead`);
  if (row && Object.keys(row).length === 0) errors.push('update payload has no columns to change');
  if (errors.length) return reject();
  return [{ json: { ...base, ...tableInfo, conditions, match, rows: [row] } }];
}

const rows = payloadRows.map((r, i) => normalizeRow(r, i, 'full'));
const seen = new Set();
rows.forEach((r, i) => {
  if (!r || isBlank(r[pk])) return;
  if (seen.has(r[pk])) errors.push(`row ${i + 1}: duplicate ${pk} "${r[pk]}" in the same request`);
  seen.add(r[pk]);
});
if (!isBlank(req.filter)) warnings.push(`filter is ignored for action ${action}; rows are matched on ${pk}`);
if (errors.length) return reject();

return [{ json: { ...base, ...tableInfo, conditions: [], match: 'anyCondition', rows, requested_keys: rows.map((r) => r[pk]) } }];
