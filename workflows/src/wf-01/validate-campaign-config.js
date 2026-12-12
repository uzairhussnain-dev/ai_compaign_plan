// WF-01 | Validate Campaign Config
// Reads brand.json, campaign.json, settings.json (+ their JSON Schemas and the data model),
// applies the run input, validates everything, and prepares the rows to store.
// Nothing is written unless this node reports valid:true.
// SHARED_SHA256
// SHARED_JSON_SCHEMA
const EXPERIMENT = { duration_days: 5, budget_cap_pkr: 2000, objective: 'awareness_engagement', currency: 'PKR', platform: 'instagram' };
const TEST_PREFIX = 'test_';
const errors = [];
const warnings = [];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

// Asia/Karachi is UTC+5 all year.
const PKT_MS = 5 * 3600 * 1000;
const nowPk = () => new Date(Date.now() + PKT_MS).toISOString().replace('Z', '+05:00');
const todayPk = () => new Date(Date.now() + PKT_MS).toISOString().slice(0, 10);
function addDays(ymd, days) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function realDate(ymd) {
  if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

// ---------------------------------------------------------------- inputs
const parsed = $input.all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const bySchemaId = (id) => parsed.find((x) => isObj(x) && x.$id === id);
const configs = parsed.filter((x) => isObj(x) && !x.$id);
const schemas = { brand: bySchemaId('brand.schema.json'), campaign: bySchemaId('campaign.schema.json'), settings: bySchemaId('settings.schema.json') };
const model = configs.find((x) => Array.isArray(x.tables));
const settings = configs.find((x) => isObj(x.data) && isObj(x.ai));
const campaignFile = configs.find((x) => typeof x.campaign_name === 'string' && isObj(x.guardrails));
const brand = configs.find((x) => Array.isArray(x.services) && isObj(x.visual));
for (const [name, v] of Object.entries({ 'brand.json': brand, 'campaign.json': campaignFile, 'settings.json': settings, 'data-model.json': model })) {
  if (!v) errors.push(`config/${name} could not be read`);
}
for (const [name, v] of Object.entries(schemas)) if (!v) errors.push(`config/schemas/${name}.schema.json could not be read`);

let run = {};
try {
  if ($('Receive Run Request').isExecuted) run = $('Receive Run Request').first().json || {};
} catch (e) {
  run = {};
}
const fail = (prefix) => [{ json: { valid: false, errors, warnings, table_prefix: prefix ?? null } }];
if (errors.length) return fail(null);

const prefix = blank(run.table_prefix) ? settings.data.table_prefix : run.table_prefix;
if (typeof prefix !== 'string' || !/^[a-z][a-z0-9]{0,19}_$/.test(prefix)) {
  errors.push(`table_prefix "${prefix}" is invalid`);
  return fail(null);
}
let overrides = {};
if (!blank(run.overrides)) {
  if (!isObj(run.overrides)) errors.push('overrides must be an object');
  else if (prefix !== TEST_PREFIX) errors.push(`overrides are only allowed with table_prefix "${TEST_PREFIX}" (tests); campaign runs read config/campaign.json`);
  else overrides = run.overrides;
}
const campaign = { ...campaignFile, ...overrides };
if (!blank(run.start_date)) campaign.start_date = String(run.start_date).trim();
if (!blank(run.campaign_name)) campaign.campaign_name = String(run.campaign_name).trim();

// ---------------------------------------------------------------- schema rules
errors.push(...schemaErrors(schemas.brand, brand, 'brand.json'));
errors.push(...schemaErrors(schemas.campaign, campaign, 'campaign.json'));
errors.push(...schemaErrors(schemas.settings, settings, 'settings.json'));

// ---------------------------------------------------------------- campaign rules
if (blank(campaign.start_date)) {
  errors.push('start_date is required: set it in config/campaign.json or pass start_date when running WF-01');
} else if (!realDate(campaign.start_date)) {
  errors.push(`start_date "${campaign.start_date}" is not a real date (YYYY-MM-DD)`);
} else if (campaign.start_date < todayPk()) {
  errors.push(`start_date ${campaign.start_date} is in the past (today in Asia/Karachi is ${todayPk()})`);
}
const cap = Math.min(EXPERIMENT.budget_cap_pkr, Number(settings.ads && settings.ads.budget_cap), Number(campaign.guardrails && campaign.guardrails.max_total_spend));
if (typeof campaign.budget_total === 'number' && campaign.budget_total > cap) errors.push(`budget_total exceeds cap ${cap} (got ${campaign.budget_total})`);
if (campaign.duration_days !== EXPERIMENT.duration_days) errors.push(`duration_days must be ${EXPERIMENT.duration_days} for this experiment (got ${campaign.duration_days})`);
if (campaign.objective !== EXPERIMENT.objective) errors.push(`objective must be ${EXPERIMENT.objective}`);
if (campaign.currency !== EXPERIMENT.currency) errors.push(`currency must be ${EXPERIMENT.currency}`);
if (campaign.platform !== EXPERIMENT.platform) errors.push(`platform must be ${EXPERIMENT.platform}`);
if (typeof campaign.budget_total === 'number' && Number.isInteger(campaign.duration_days) && campaign.duration_days > 0) {
  const expectedDaily = Math.floor(campaign.budget_total / campaign.duration_days);
  if (campaign.budget_daily !== expectedDaily) errors.push(`budget_daily must be budget_total / duration_days rounded down = ${expectedDaily} (got ${campaign.budget_daily})`);
}
if (!campaign.guardrails || campaign.guardrails.fabricated_results_allowed !== false) errors.push('guardrails.fabricated_results_allowed must be false');
if (campaign.brand_name !== brand.brand_name) errors.push(`campaign brand_name "${campaign.brand_name}" does not match brand.json "${brand.brand_name}"`);
if (settings.publishing && settings.publishing.auto_publish !== false) errors.push('settings.publishing.auto_publish must be false');
if (settings.publishing && settings.publishing.require_approval !== true) errors.push('settings.publishing.require_approval must be true');
if (settings.ads && settings.ads.auto_launch !== false) errors.push('settings.ads.auto_launch must be false');
if (brand.brand_name === 'BRAND_NAME_PLACEHOLDER') warnings.push('brand name is still BRAND_NAME_PLACEHOLDER; choose a name before publishing anything');

// Data-model constraints for the campaign row (enums are checked again by WF-00).
const campaignTable = model.tables.find((t) => t.key === 'campaigns');
for (const col of campaignTable.columns) {
  if (col.enum && campaign[col.name] !== undefined && !col.enum.includes(campaign[col.name])) {
    errors.push(`campaign.json: ${col.name} "${campaign[col.name]}" is not allowed by the data model (${col.enum.join(', ')})`);
  }
}
if (errors.length) return fail(prefix);

// ---------------------------------------------------------------- derived values
const normName = campaign.campaign_name.trim().replace(/\s+/g, ' ').toLowerCase();
const idHash = sha256Hex([normName, campaign.start_date, campaign.platform, campaign.country].join('|')).slice(0, 8);
const campaignId = `CMP-${campaign.start_date.replace(/-/g, '')}-${idHash}`;
const endDate = addDays(campaign.start_date, campaign.duration_days - 1);
const configForHash = {
  campaign_name: campaign.campaign_name,
  brand_name: campaign.brand_name,
  niche: campaign.niche,
  platform: campaign.platform,
  country: campaign.country,
  target_audience: campaign.target_audience,
  objective: campaign.objective,
  start_date: campaign.start_date,
  duration_days: campaign.duration_days,
  budget_total: campaign.budget_total,
  budget_daily: campaign.budget_daily,
  currency: campaign.currency,
};
const configHash = sha256Hex(stableStringify(configForHash));
const now = nowPk();

const campaignRow = {
  campaign_id: campaignId,
  campaign_name: campaign.campaign_name,
  brand_name: campaign.brand_name,
  niche: campaign.niche,
  platform: campaign.platform,
  country: campaign.country,
  target_audience: JSON.stringify(campaign.target_audience),
  objective: campaign.objective,
  start_date: campaign.start_date,
  end_date: endDate,
  duration_days: campaign.duration_days,
  budget_total: campaign.budget_total,
  budget_daily: campaign.budget_daily,
  currency: campaign.currency,
  status: 'initialized',
  config_hash: configHash,
  created_at: now,
  updated_at: now,
};

// brand.json flattened to dot paths; arrays and null are stored as JSON text.
const brandRows = [];
(function flatten(obj, path) {
  for (const [k, v] of Object.entries(obj)) {
    const key = path ? `${path}.${k}` : k;
    if (isObj(v)) flatten(v, key);
    else {
      const t = v === null || Array.isArray(v) ? 'json' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : 'string';
      brandRows.push({ setting_key: key, setting_value: t === 'json' ? JSON.stringify(v) : String(v), value_type: t, source: 'config_file', updated_at: now });
    }
  }
})(brand, '');

return [
  {
    json: {
      valid: true,
      errors: [],
      warnings,
      table_prefix: prefix,
      campaign_id: campaignId,
      start_date: campaign.start_date,
      end_date: endDate,
      config_hash: configHash,
      campaign_row: campaignRow,
      brand_rows: brandRows,
      run_input: { start_date: run.start_date ?? null, campaign_name: run.campaign_name ?? null, table_prefix: run.table_prefix ?? null, overrides_used: Object.keys(overrides) },
    },
  },
];
