// TEST | WF-03: responses, then what was stored. Stored text is checked again with the real rules.
// SHARED_STRATEGY_RULES
// SHARED_CONTENT_RULES
const cases = $('Build Test Cases').all().map((i) => i.json);
const results = $('Run WF-03').all().map((i) => i.json);
const [a, b, c] = $('Create Campaigns').all().map((i) => i.json.campaign_id);
const mock = $('Stop Mock Run').first().json;
const rows = (n) => $(n).first().json.rows || [];
const content = rows('Read Content');
const calendar = rows('Read Calendar');
const campaigns = rows('Read Campaigns');
const execLog = rows('Read Execution Log');
const errLog = rows('Read Error Log');
const get = (o, p) => p.split('.').reduce((x, k) => (x === null || x === undefined ? undefined : x[k]), o);
const report = [];
const add = (name, problems) => report.push({ case: report.length + 1, name, pass: problems.length === 0, problems });
const compare = (o, want) => Object.entries(want).filter(([k, v]) => get(o, k) !== v).map(([k, v]) => `${k} should be ${JSON.stringify(v)} (got ${JSON.stringify(get(o, k))})`);

cases.forEach((k, i) => {
  const r = results[i] || {};
  if (k.expect_error) add(k.name, String(r.error || '').includes(k.expect_error) ? [] : [`expected error "${k.expect_error}", got ${JSON.stringify(r).slice(0, 200)}`]);
  else add(k.name, r.error ? [`unexpected error: ${r.error}`] : compare(r, k.checks));
});

const noCred = (results[2] && results[2].fallbacks) || [];
add('no credential: one attempt, then the other calls are skipped', [
  ...(noCred[0] && /credential/i.test(noCred[0].reason) ? [] : [`first reason: ${noCred[0] && noCred[0].reason}`]),
  ...(noCred.slice(1).every((f) => f.reason.includes('skipped after an earlier permanent AI failure')) ? [] : ['later calls were not skipped']),
]);

const r = mock.result || {};
const reason = (day) => ((r.fallbacks || []).find((f) => f.calendar_id.includes(`-D${day}-`)) || {}).reason || '';
add('mock Gemini: 3 AI posts, 2 slots fall back', r.error ? [String(r.error)] : compare(r, { status: 'created', 'counts.generated': 5, 'counts.ai_generated': 3, 'counts.template_fallback': 2, 'fallbacks.length': 2 }));
add('mock Gemini: fabricated claims are rejected', reason(2).startsWith('ai_output_invalid') && /percentage|guarantee|clients/.test(reason(2)) ? [] : [`day 2 reason: ${reason(2)}`]);
add('mock Gemini: 429 is retried, then falls back, and later slots still use AI', [
  ...(reason(3).startsWith('ai_call_failed') ? [] : [`day 3 reason: ${reason(3)}`]),
  ...(content.some((x) => x.calendar_id === `CAL-${c}-D4-02` && x.source === 'ai_generated') ? [] : ['day 4 did not use AI']),
]);
// 5 calls x 6 s pacing + 2 retry waits x 5 s for the 429.
add('mock Gemini: calls are paced 6 s apart and retried 5 s apart', mock.elapsed_ms >= 40000 ? [] : [`took only ${mock.elapsed_ms} ms`]);

for (const [label, id, expected] of [['A', a, 10], ['B', b, 10], ['C', c, 5]]) {
  const p = [];
  const mine = content.filter((x) => x.campaign_id === id);
  if (mine.length !== expected) p.push(`${mine.length} rows (expected ${expected})`);
  if (new Set(mine.map((x) => x.content_id)).size !== mine.length) p.push('duplicate content_id');
  if (new Set(mine.map((x) => x.content_hash)).size !== mine.length) p.push('two posts share the same text');
  for (const x of mine) {
    const w = x.content_id;
    if (w !== `CNT-${x.calendar_id}-v1` || x.version !== 1) p.push(`${w}: bad id or version`);
    const slot = calendar.find((s) => s.calendar_id === x.calendar_id);
    if (!slot || slot.format !== x.format) p.push(`${w}: format does not match the calendar`);
    if (slot && slot.status !== 'content_generated') p.push(`${w}: calendar status ${slot.status}`);
    if ((x.carousel_slides !== null) !== (x.format === 'carousel')) p.push(`${w}: carousel_slides ${x.format}`);
    if ((x.reel_script !== null) !== (x.format === 'reel')) p.push(`${w}: reel_script ${x.format}`);
    if ((x.model !== null) !== (x.source === 'ai_generated')) p.push(`${w}: model ${x.model} for ${x.source}`);
    if (x.status !== 'validated' || x.quality_score < 70) p.push(`${w}: ${x.status} score ${x.quality_score} ${x.quality_issues}`);
    if (!/\+05:00$/.test(x.created_at)) p.push(`${w}: created_at ${x.created_at}`);
    const again = checkContent({ hook: x.hook, caption: x.caption, cta: x.cta, alt_text: x.alt_text, hashtags: JSON.parse(x.hashtags), carousel_slides: x.carousel_slides && JSON.parse(x.carousel_slides), reel_script: x.reel_script && JSON.parse(x.reel_script) }, x.format);
    if (again.hard.length) p.push(`${w}: ${again.hard.join('; ')}`);
  }
  const camp = campaigns.find((x) => x.campaign_id === id);
  if (!camp || camp.status !== 'content_ready') p.push(`campaign status ${camp && camp.status}`);
  add(`stored content for campaign ${label}: complete, valid, linked to the calendar`, p);
}
add('skipped slots get no content', calendar.filter((x) => x.campaign_id === c && x.status === 'skipped').length === 5 ? [] : ['campaign C should keep 5 skipped slots']);

const ev = (wf) => execLog.filter((x) => x.workflow === wf).map((x) => `${x.event}/${x.level}`).sort().join(',');
add('execution log: one record per run', [
  ...(ev('WF-03 | AI Content Generator') === 'content_already_exists/info,content_created/info,content_created/warn' ? [] : [`WF-03 events: ${ev('WF-03 | AI Content Generator')}`]),
  ...(ev('TEST | WF-03 With Mock Gemini') === 'content_created/warn' ? [] : [`mock events: ${ev('TEST | WF-03 With Mock Gemini')}`]),
]);
const errs = errLog.filter((x) => x.workflow === 'WF-03 | AI Content Generator');
const wanted = cases.filter((k) => k.expect_error);
add('rejected runs logged by WF-99', [
  ...(errs.length === wanted.length ? [] : [`${errs.length} rows (expected ${wanted.length})`]),
  ...wanted.filter((k) => !errs.some((e) => e.error_message.includes(k.expect_error))).map((k) => `not logged: ${k.expect_error}`),
]);
const failed = report.filter((x) => !x.pass).length;
return [{ json: { suite: 'WF-03 AI Content Generator', total: report.length, passed: report.length - failed, failed, report } }];
