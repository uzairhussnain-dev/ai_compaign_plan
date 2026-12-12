// Shared filter logic (the build inserts this file where "// SHARED_FILTER" appears).
// Backend-independent, so a future Google Sheets adapter filters exactly the same way.
// SQL-like: an empty cell (null/undefined/"") matches only isEmpty, never a comparison.
function isEmptyValue(v) {
  return v === null || v === undefined || v === '';
}
function likeToRegExp(pattern, flags) {
  const body = String(pattern)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  return new RegExp(`^${body}$`, flags);
}
function normalizeForType(v, type) {
  if (type === 'date') return Date.parse(v);
  if (type === 'number') return Number(v);
  if (type === 'boolean') return v === true || v === 'true';
  return String(v);
}
function matchesCondition(row, c, types) {
  const v = row[c.keyName];
  if (c.condition === 'isEmpty') return isEmptyValue(v);
  if (c.condition === 'isNotEmpty') return !isEmptyValue(v);
  if (isEmptyValue(v)) return false;
  if (c.condition === 'like') return likeToRegExp(c.keyValue, '').test(String(v));
  if (c.condition === 'ilike') return likeToRegExp(c.keyValue, 'i').test(String(v));
  const type = types[c.keyName];
  const a = normalizeForType(v, type);
  const b = normalizeForType(c.keyValue, type);
  switch (c.condition) {
    case 'eq': return a === b;
    case 'neq': return a !== b;
    case 'gt': return a > b;
    case 'gte': return a >= b;
    case 'lt': return a < b;
    case 'lte': return a <= b;
    default: throw new Error(`unsupported condition ${c.condition}`);
  }
}
function matchesFilter(row, conditions, match, types) {
  if (!conditions || conditions.length === 0) return true;
  const test = (c) => matchesCondition(row, c, types);
  return match === 'anyCondition' ? conditions.some(test) : conditions.every(test);
}
