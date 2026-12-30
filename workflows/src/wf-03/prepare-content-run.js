// WF-03 | Prepare Content Run
// Resolves { campaign_id?, table_prefix?, ai_override? } against settings.json.
const MIN_PACING_MS = 6000;
const errors = [];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const docs = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const brand = docs.find((x) => isObj(x) && Array.isArray(x.services) && isObj(x.visual));
const settings = docs.find((x) => isObj(x) && isObj(x.data) && isObj(x.ai));
const prompt = $('Parse Prompt Text').first().json.data;
if (!brand) errors.push('config/brand.json could not be read');
if (!settings) errors.push('config/settings.json could not be read');
if (typeof prompt !== 'string' || !prompt.includes('{{output_shape}}')) errors.push('config/prompts/content.v1.md could not be read');

let run = {};
try {
  if ($('Receive Content Request').isExecuted) run = $('Receive Content Request').first().json || {};
} catch (e) {
  run = {};
}
const prefix = blank(run.table_prefix) ? settings && settings.data.table_prefix : run.table_prefix;
if (typeof prefix !== 'string' || !/^[a-z][a-z0-9]{0,19}_$/.test(prefix)) errors.push(`table_prefix "${prefix}" is invalid`);
const campaignId = blank(run.campaign_id) ? null : String(run.campaign_id).trim();
if (campaignId !== null && !/^CMP-\d{8}-[0-9a-f]{8}$/.test(campaignId)) errors.push(`campaign_id "${campaignId}" is not a valid campaign ID (CMP-YYYYMMDD-xxxxxxxx)`);

const ai = settings ? { ...settings.ai } : {};
if (!blank(run.ai_override)) {
  if (!isObj(run.ai_override)) errors.push('ai_override must be an object like {"enabled": false}');
  else {
    const o = run.ai_override;
    for (const k of Object.keys(o)) if (!['enabled', 'model'].includes(k)) errors.push(`ai_override.${k} is not supported (use enabled, model)`);
    if (o.enabled !== undefined && typeof o.enabled !== 'boolean') errors.push('ai_override.enabled must be true or false');
    if (o.model !== undefined && (typeof o.model !== 'string' || !/^[a-z0-9][a-z0-9.\-]{2,60}$/.test(o.model))) errors.push('ai_override.model must be a model name like gemini-3.8-flash');
    if (typeof o.enabled === 'boolean') ai.enabled = o.enabled;
    if (typeof o.model === 'string') ai.model = o.model;
  }
}
// Settings can slow the calls down, never below 6 s (free-tier rate limits).
const configured = Number(ai.throttle && ai.throttle.min_ms_between_calls);
const pacingMs = Math.min(60000, Math.max(MIN_PACING_MS, Number.isFinite(configured) ? configured : 0));
return [
  {
    json: {
      valid: errors.length === 0,
      errors,
      table_prefix: prefix,
      campaign_id: campaignId,
      // Without a campaign_id (manual run) the newest "strategy_ready" campaign is used.
      campaign_filter: campaignId ? { campaign_id: campaignId } : { status: 'strategy_ready' },
      ai: { enabled: ai.enabled === true, model: ai.model, endpoint_template: ai.endpoint_template, max_output_tokens: ai.max_output_tokens, timeout_ms: ai.timeout_ms, prompt_version: ai.prompt_version, pacing_seconds: pacingMs / 1000 },
    },
  },
];
