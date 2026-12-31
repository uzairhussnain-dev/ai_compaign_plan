// Reads an Ads Manager CSV export. Values are taken exactly as reported: an empty cell stays
// null (never 0), and anything unclear is refused instead of guessed.
const AD_COLUMNS = {
  day: ['day'],
  starts: ['reporting starts'],
  ends: ['reporting ends'],
  meta_campaign_name: ['campaign name'],
  ad_set_name: ['ad set name'],
  ad_name: ['ad name'],
  amount_spent: ['amount spent'],
  reach: ['reach'],
  impressions: ['impressions'],
  link_clicks: ['link clicks'],
  post_engagement: ['post engagements', 'post engagement'],
  profile_visits: ['instagram profile visits', 'profile visits'],
  results: ['results'],
  result_type: ['result indicator', 'result type'],
  cost_per_result_reported: ['cost per result', 'cost per results'],
};
const AD_METRICS = ['amount_spent', 'reach', 'impressions', 'profile_visits', 'link_clicks', 'post_engagement', 'results', 'cost_per_result_reported'];
const AD_WHOLE = ['reach', 'impressions', 'profile_visits', 'link_clicks', 'post_engagement'];

function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const head = src.slice(0, src.search(/\r|\n|$/));
  const sep = [',', ';', '\t'].map((s) => [s, head.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (quoted) throw new Error('a quoted value is never closed; the file may be cut off');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function adDate(value) {
  const v = value.trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const w = v.match(/^([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})$/);
    const n = w ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(w[1].toLowerCase()) + 1 : 0;
    if (!n) return null; // 01/04/2027 could be January or April, so it is not guessed
    m = [v, w[3], String(n).padStart(2, '0'), w[2].padStart(2, '0')];
  }
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

function adNumber(value) {
  const v = value.trim();
  if (v === '' || v === '-' || v === '—' || /^n\/?a$/i.test(v)) return null;
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(v)) return NaN;
  return Number(v.replace(/,/g, ''));
}

// Returns { rows, errors, skipped_totals, missing_columns, ignored_columns }.
function readAdsFile(text) {
  const out = { rows: [], errors: [], skipped_totals: 0, missing_columns: [], ignored_columns: [] };
  const fail = (m) => { out.errors.push(m); return out; };
  if (text.includes('\u0000')) return fail('the file is not plain UTF-8 text; export it as CSV, not Excel');
  let table;
  try { table = parseCsv(text); } catch (e) { return fail(e.message); }
  if (table.length === 0) return fail('the file is empty');
  const heads = table[0].map((h) => h.trim().replace(/\s+/g, ' '));
  const at = {};
  let currency = null;
  heads.forEach((h, i) => {
    const m = h.match(/^(.*?)\s*\(([A-Z]{3})\)$/);
    const base = (m ? m[1] : h).toLowerCase();
    const key = Object.keys(AD_COLUMNS).find((k) => AD_COLUMNS[k].includes(base));
    if (base === 'currency') at.currency = i;
    else if (!key) out.ignored_columns.push(h);
    else if (at[key] !== undefined) out.errors.push(`column "${h}" appears twice`);
    else {
      at[key] = i;
      if (key === 'amount_spent' && m) currency = m[2];
    }
  });
  if (at.meta_campaign_name === undefined) return fail('no "Campaign name" column; is this an Ads Manager CSV export?');
  if (at.amount_spent === undefined) out.errors.push('no "Amount spent" column');
  if (at.day === undefined && (at.starts === undefined || at.ends === undefined)) out.errors.push('no "Day" column; in Ads Manager choose Breakdown > Time > Day before exporting');
  if (at.ad_name === undefined) out.errors.push('no "Ad name" column; export from the Ads tab');
  out.missing_columns = AD_METRICS.filter((k) => at[k] === undefined);
  if (out.errors.length) return out;

  table.slice(1).forEach((cells, n) => {
    const line = `row ${n + 2}`;
    const get = (k) => (at[k] === undefined ? '' : (cells[at[k]] ?? '').trim());
    if (!get('meta_campaign_name') || !get('ad_name')) { out.skipped_totals++; return; } // totals line
    if (cells.length !== heads.length) { out.errors.push(`${line} has ${cells.length} values, but there are ${heads.length} columns`); return; }
    const code = currency || get('currency') || null;
    if (code !== 'PKR') { out.errors.push(`${line}: the currency is ${code || 'not stated'}, expected PKR; amounts are not converted`); return; }
    const raw = get('day') || (get('starts') === get('ends') ? get('starts') : '');
    if (!raw) { out.errors.push(`${line} covers ${get('starts')} to ${get('ends')}, not one day; choose Breakdown > Time > Day before exporting`); return; }
    const date = adDate(raw);
    if (!date) { out.errors.push(`${line}: the date "${raw.slice(0, 30)}" is not clear (expected 2027-01-04)`); return; }
    const r = { report_date: date, currency: 'PKR', result_type: get('result_type').slice(0, 120) || null };
    for (const k of ['meta_campaign_name', 'ad_set_name', 'ad_name']) r[k] = get(k).replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) || null;
    for (const k of AD_METRICS) {
      const v = adNumber(get(k));
      if (Number.isNaN(v)) out.errors.push(`${line}: ${k} "${get(k).slice(0, 30)}" is not a valid number`);
      else if (v !== null && AD_WHOLE.includes(k) && !Number.isInteger(v)) out.errors.push(`${line}: ${k} ${v} should be a whole number`);
      r[k] = v;
    }
    out.rows.push(r);
  });
  if (!out.errors.length && !out.rows.length) out.errors.push('the file has no ad rows');
  if (out.errors.length > 5) out.errors = [...out.errors.slice(0, 5), `and ${out.errors.length - 5} more problems`];
  return out;
}
