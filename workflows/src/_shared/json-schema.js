// Minimal JSON Schema (2020-12) checker for the keywords used in config/schemas/:
// type, const, enum, required, properties, additionalProperties, items, minItems,
// minLength, maxLength, pattern, minimum, maximum, exclusiveMinimum, not, if/then.
// Returns readable errors like 'campaign.json: budget_total must be <= 2000'.
function schemaErrors(schema, value, label) {
  const out = [];
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const fmt = (v) => (typeof v === 'string' ? `"${v}"` : JSON.stringify(v));
  function check(s, v, path) {
    if (!s || typeof s !== 'object') return;
    const at = path || '(root)';
    if (s.type !== undefined) {
      const types = [].concat(s.type);
      const t = typeOf(v);
      const ok = types.some((x) => x === t || (x === 'integer' && Number.isInteger(v)) || (x === 'number' && t === 'number'));
      if (!ok) {
        out.push(`${label}: ${at} must be ${types.join(' or ')} (got ${t})`);
        return;
      }
    }
    if (s.const !== undefined && !same(s.const, v)) out.push(`${label}: ${at} must be ${fmt(s.const)} (got ${fmt(v)})`);
    if (s.enum && !s.enum.some((e) => same(e, v))) out.push(`${label}: ${at} must be one of ${s.enum.map(fmt).join(', ')} (got ${fmt(v)})`);
    if (typeof v === 'string') {
      if (s.minLength !== undefined && v.length < s.minLength) out.push(`${label}: ${at} must have at least ${s.minLength} characters`);
      if (s.maxLength !== undefined && v.length > s.maxLength) out.push(`${label}: ${at} must have at most ${s.maxLength} characters`);
      if (s.pattern !== undefined && !new RegExp(s.pattern, 'u').test(v)) out.push(`${label}: ${at} has an invalid format`);
    }
    if (typeof v === 'number') {
      if (s.minimum !== undefined && v < s.minimum) out.push(`${label}: ${at} must be >= ${s.minimum}`);
      if (s.maximum !== undefined && v > s.maximum) out.push(`${label}: ${at} must be <= ${s.maximum}`);
      if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) out.push(`${label}: ${at} must be > ${s.exclusiveMinimum}`);
    }
    if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems) out.push(`${label}: ${at} must have at least ${s.minItems} item(s)`);
      if (s.items) v.forEach((x, i) => check(s.items, x, `${path}[${i}]`));
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const r of s.required || []) if (!(r in v)) out.push(`${label}: ${path ? path + '.' : ''}${r} is required`);
      const props = s.properties || {};
      for (const [k, sub] of Object.entries(props)) if (k in v) check(sub, v[k], path ? `${path}.${k}` : k);
      if (s.additionalProperties !== undefined) {
        for (const k of Object.keys(v)) {
          if (k in props) continue;
          if (s.additionalProperties === false) out.push(`${label}: ${path ? path + '.' : ''}${k} is not allowed`);
          else check(s.additionalProperties, v[k], path ? `${path}.${k}` : k);
        }
      }
    }
    if (s.not) {
      const before = out.length;
      check(s.not, v, path);
      const failedInner = out.length > before;
      out.length = before;
      if (!failedInner) out.push(`${label}: ${at} has a forbidden value ${fmt(v)}`);
    }
    if (s.if) {
      const before = out.length;
      check(s.if, v, path);
      const ifFailed = out.length > before;
      out.length = before;
      if (!ifFailed && s.then) check(s.then, v, path);
    }
  }
  check(schema, value, '');
  return out;
}
