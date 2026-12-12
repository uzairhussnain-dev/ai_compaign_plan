// WF-02 | Parse AI Strategy
// Reads Gemini's reply, parses the JSON, and applies the same rules as the template
// strategy. Invalid output never reaches storage: { ok:false, reason } -> template fallback.
// SHARED_STRATEGY_RULES
const campaign = $('Check Campaign').first().json.campaign;
const docs = $('Parse Config JSON').all().map((i) => (i.json && i.json.data !== undefined ? i.json.data : i.json));
const brand = docs.find((x) => x && Array.isArray(x.services) && x.visual);
const req = $('Build Strategy Request').first().json;
const res = $input.first().json || {};
function parseModelJson(text) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return { ok: true, value: JSON.parse(cleaned) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
const candidate = Array.isArray(res.candidates) ? res.candidates[0] : null;
const text = candidate && candidate.content && Array.isArray(candidate.content.parts) ? candidate.content.parts.map((p) => p.text || '').join('') : '';
if (!text) {
  const why = candidate && candidate.finishReason ? `finishReason ${candidate.finishReason}` : res.promptFeedback ? `blocked: ${JSON.stringify(res.promptFeedback).slice(0, 200)}` : 'empty reply';
  return [{ json: { ok: false, reason: `Gemini returned no text (${why})` } }];
}
const parsed = parseModelJson(text);
if (!parsed.ok) return [{ json: { ok: false, reason: `Gemini reply is not valid JSON: ${parsed.error}` } }];
const problems = validateStrategy(parsed.value, brand, campaign.duration_days);
if (problems.length) return [{ json: { ok: false, reason: `Gemini strategy failed validation: ${problems.slice(0, 8).join('; ')}${problems.length > 8 ? ` (+${problems.length - 8} more)` : ''}` } }];
return [{ json: { ok: true, source: 'ai_generated', model: req.model, strategy: parsed.value, fallback_reason: null } }];
