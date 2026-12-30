// WF-03 | Build Content Requests
// One item per calendar slot, in calendar order. The API key is never here.
const run = $('Prepare Content Run').first().json;
const plan = $('Plan Content').first().json;
const docs = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const brand = docs.find((x) => x && Array.isArray(x.services) && x.visual);
const body = $('Parse Prompt Text').first().json.data.split(/^---$/m).slice(1).join('---').trim();
const SLIDES = [{ title: 'max 60 characters', body: 'max 260 characters' }];
const SCRIPT = { duration_seconds: 26, scenes: [{ seconds: 4, on_screen_text: 'string', voiceover: 'string', visual: 'string' }] };
const RULES = {
  feed_post: 'This is a single-image feed post: carousel_slides and reel_script must be null.',
  carousel: 'This is a carousel: carousel_slides has 4 to 7 slides (cover first, call to action last); reel_script must be null.',
  story: 'This is a story: keep the caption under 300 characters; carousel_slides and reel_script must be null.',
  reel: 'This is a Reel: reel_script has 3 to 7 scenes, 15 to 60 seconds in total, and scene seconds must add up to duration_seconds. No people on screen; use text and simple graphics. carousel_slides must be null.',
};
return plan.slots.map((s) => {
  const p = s.persona;
  const fill = {
    brand: JSON.stringify({ niche: brand.niche, description: brand.description, voice: brand.voice }, null, 2),
    service: JSON.stringify(brand.services.find((x) => x.id === s.service_id) || { id: s.service_id }, null, 2),
    persona: p ? JSON.stringify({ name: p.persona_name, description: p.description, pain_points: p.pain_points, goals: p.goals }, null, 2) : 'Small-business and startup owners in general',
    slot: JSON.stringify({ calendar_id: s.calendar_id, day_number: s.day_number, format: s.format, content_pillar: s.content_pillar, service_id: s.service_id, topic: s.topic, goal: s.goal }),
    format_rules: RULES[s.format],
    output_shape: JSON.stringify({ hook: 'string', caption: 'string', cta: 'string', hashtags: ['#Tag'], carousel_slides: s.format === 'carousel' ? SLIDES : null, reel_script: s.format === 'reel' ? SCRIPT : null, alt_text: 'string' }, null, 2),
  };
  const prompt = body.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in fill ? fill[k] : m));
  return {
    json: {
      use_ai: run.ai.enabled,
      calendar_id: s.calendar_id,
      url: run.ai.endpoint_template.replace('{model}', encodeURIComponent(run.ai.model)),
      timeout_ms: run.ai.timeout_ms,
      pacing_seconds: run.ai.pacing_seconds,
      gemini_request: { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: run.ai.max_output_tokens, responseMimeType: 'application/json' } },
    },
  };
});
