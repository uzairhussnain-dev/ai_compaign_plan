// TEST | Mock Gemini Server: Gemini-shaped replies for TEST | WF-03 With Mock Gemini.
// Day 2 breaks the no-fabrication rules on purpose; day 3 always answers 429.
// SHARED_CONTENT_TEMPLATES
const body = $input.first().json.body || {};
const prompt = body.contents && body.contents[0] ? body.contents[0].parts[0].text : '';
const m = prompt.match(/^CALENDAR SLOT\n(\{.*\})$/m);
if (!m) return [{ json: { code: 400, reply: { error: { code: 400, message: 'mock: no calendar slot in the prompt', status: 'INVALID_ARGUMENT' } } } }];
const slot = JSON.parse(m[1]);
if (slot.day_number === 3) return [{ json: { code: 429, reply: { error: { code: 429, message: 'mock: quota exceeded', status: 'RESOURCE_EXHAUSTED' } } } }];
const content = buildTemplateContent(slot);
content.alt_text = `Mock AI reply for ${slot.calendar_id}`;
if (slot.day_number === 2) content.caption = 'Our clients got 40% more orders in one week. Results are guaranteed for every shop.';
return [{ json: { code: 200, reply: { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(content) }] }, finishReason: 'STOP' }] } } }];
