// WF-03 | Assemble Content
// Turns each slot into one generated_content row. With AI on, the input holds one Gemini
// reply (or error) per slot, in slot order. Any missing, failed or rule-breaking reply is
// replaced by the template content for that slot only.
// SHARED_SHA256
// SHARED_STRATEGY_RULES
// SHARED_CONTENT_RULES
// SHARED_CONTENT_TEMPLATES
const run = $('Prepare Content Run').first().json;
const plan = $('Plan Content').first().json;
const campaign = $('Check Campaign').first().json.campaign;
const replies = run.ai.enabled ? $input.all().map((i) => i.json || {}) : [];
const now = new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00');
const short = (v) => String(v).replace(/\s+/g, ' ').slice(0, 200);

function readReply(res, format) {
  if (!res) return { reason: 'ai_call_failed: no reply for this slot' };
  if (res.error) return { reason: `ai_call_failed: ${short(typeof res.error === 'string' ? res.error : res.error.message || JSON.stringify(res.error))}` };
  const cand = Array.isArray(res.candidates) ? res.candidates[0] : null;
  const text = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts.map((p) => p.text || '').join('') : '';
  if (!text) return { reason: `ai_output_invalid: no text (${short((cand && cand.finishReason) || 'empty reply')})` };
  let value;
  try {
    value = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  } catch (e) {
    return { reason: 'ai_output_invalid: not valid JSON' };
  }
  const check = checkContent(value, format);
  if (check.hard.length) return { reason: `ai_output_invalid: ${short(check.hard.join('; '))}` };
  return { value, check };
}

if (run.ai.enabled && replies.length !== plan.slots.length) throw new Error(`WF-03 expected ${plan.slots.length} AI replies, got ${replies.length}`);
const hashes = new Set(($('Read Existing Content').first().json.rows || []).map((r) => r.content_hash));
const fallbacks = [];
const rows = plan.slots.map((slot, i) => {
  let source = 'template_fallback';
  let content;
  let check;
  if (run.ai.enabled) {
    const r = readReply(replies[i], slot.format);
    if (r.value) {
      source = 'ai_generated';
      content = r.value;
      check = r.check;
    } else fallbacks.push({ calendar_id: slot.calendar_id, reason: r.reason });
  }
  if (!content) {
    content = buildTemplateContent(slot);
    check = checkContent(content, slot.format);
  }
  const slides = slot.format === 'carousel' ? JSON.stringify(content.carousel_slides) : null;
  const script = slot.format === 'reel' ? JSON.stringify(content.reel_script) : null;
  const hash = sha256Hex([content.hook, content.caption, slides || '', script || ''].join('\n'));
  const issues = [...check.hard, ...check.soft];
  let score = check.score;
  if (hashes.has(hash)) {
    issues.push('same text as another post');
    score = Math.min(score, 60);
  }
  hashes.add(hash);
  return {
    content_id: `CNT-${slot.calendar_id}-v1`,
    calendar_id: slot.calendar_id,
    campaign_id: campaign.campaign_id,
    version: 1,
    format: slot.format,
    hook: content.hook.trim(),
    caption: content.caption.trim(),
    cta: content.cta.trim(),
    hashtags: JSON.stringify(content.hashtags),
    carousel_slides: slides,
    reel_script: script,
    alt_text: content.alt_text.trim(),
    source,
    model: source === 'ai_generated' ? run.ai.model : null,
    prompt_version: run.ai.prompt_version,
    quality_score: score,
    quality_issues: JSON.stringify(issues),
    status: check.hard.length === 0 && score >= CONTENT_MIN_SCORE ? 'validated' : 'needs_review',
    content_hash: hash,
    created_at: now,
  };
});
return [{ json: { rows, fallbacks } }];
