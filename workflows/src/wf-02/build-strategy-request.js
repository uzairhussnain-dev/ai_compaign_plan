// WF-02 | Build Strategy Request
// Fills config/prompts/strategy.v1.md and builds the Gemini generateContent body.
// The API key is never here: the HTTP node uses the n8n credential "Gemini API Key".
const run = $('Prepare Strategy Run').first().json;
const campaign = $('Check Campaign').first().json.campaign;
const docs = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const brand = docs.find((x) => x && Array.isArray(x.services) && x.visual);
const promptFile = $('Parse Prompt Text').first().json.data;
const body = promptFile.split(/^---$/m).slice(1).join('---').trim();
const brandForPrompt = {
  brand_name: brand.brand_name,
  niche: brand.niche,
  description: brand.description,
  services: brand.services,
  audience_segments: brand.audience_segments,
  voice: brand.voice,
};
const campaignForPrompt = {
  campaign_name: campaign.campaign_name,
  country: campaign.country,
  objective: campaign.objective,
  duration_days: campaign.duration_days,
  start_date: String(campaign.start_date).slice(0, 10),
  target_audience: campaign.target_audience,
};
const outputShape = {
  positioning_statement: 'string',
  key_messages: ['3-5 strings'],
  content_pillars: [{ name: 'string', purpose: 'string' }],
  personas: [{ name: 'string', segment_id: 'seg_…', description: 'string', pain_points: ['2-6 strings'], goals: ['1-5 strings'], objections: ['strings'], relevant_services: ['svc_…'] }],
  calendar: [{ day: 1, items: [{ format: 'feed_post|carousel|story|reel', pillar: 'a content_pillars name', service_id: 'svc_…', persona_ref: 1, topic: 'string', goal: 'awareness|engagement|profile_visits|follows', time: 'HH:MM' }] }],
};
const fill = {
  brand: JSON.stringify(brandForPrompt, null, 2),
  campaign: JSON.stringify(campaignForPrompt, null, 2),
  duration_days: String(campaign.duration_days),
  segment_ids: brand.audience_segments.map((s) => s.id).join(', '),
  service_ids: brand.services.map((s) => s.id).join(', '),
  output_shape: JSON.stringify(outputShape, null, 2),
};
const prompt = body.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in fill ? fill[k] : m));
const unresolved = prompt.match(/\{\{\w+\}\}/g);
if (unresolved) throw new Error(`strategy prompt has unknown placeholders: ${unresolved.join(', ')}`);
return [
  {
    json: {
      use_ai: run.ai.enabled,
      model: run.ai.model,
      url: run.ai.endpoint_template.replace('{model}', encodeURIComponent(run.ai.model)),
      timeout_ms: run.ai.timeout_ms,
      gemini_request: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: run.ai.max_output_tokens, responseMimeType: 'application/json' },
      },
    },
  },
];
