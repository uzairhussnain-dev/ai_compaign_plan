// TEST | WF-02: responses, then the stored personas, calendar, settings, statuses and logs.
const cases = $('Build Test Cases').all().map((i) => i.json);
const results = $('Run WF-02').all().map((i) => i.json);
const a = $('Create Campaign A').first().json;
const b = $('Create Campaign B').first().json;
const rows = (name) => $(name).first().json.rows || [];
const personas = rows('Read Personas');
const calendar = rows('Read Calendar');
const campaigns = rows('Read Campaigns');
const settings = rows('Read Brand Settings');
const execLog = rows('Read Execution Log');
const errLog = rows('Read Error Log');
const get = (o, path) => path.split('.').reduce((x, k) => (x === null || x === undefined ? undefined : x[k]), o);
const report = [];
const add = (name, problems) => report.push({ case: report.length + 1, name, pass: problems.length === 0, problems });
const BANNED = [/\d+(\.\d+)?\s*%/, /\bguarantee/i, /\btestimonial/i, /\bcase stud/i, /\b(our|happy|satisfied) (clients|customers)\b/i];

cases.forEach((c, i) => {
  const r = results[i];
  const p = [];
  if (!r) p.push('no response');
  else if (c.expect_error) {
    if (!r.error) p.push(`expected an error containing "${c.expect_error}", got ${JSON.stringify(r).slice(0, 200)}`);
    else if (!String(r.error).includes(c.expect_error)) p.push(`error was "${r.error}"`);
  } else if (r.error) p.push(`unexpected error: ${r.error}`);
  else
    for (const [path, op, want] of c.checks || []) {
      const got = get(r, path);
      const ok = op === 'eq' ? JSON.stringify(got) === JSON.stringify(want) : op === 'startsWith' ? typeof got === 'string' && got.startsWith(want) : false;
      if (!ok) p.push(`${path} ${op} ${JSON.stringify(want)} (got ${JSON.stringify(got)})`);
    }
  add(c.name, p);
});

for (const camp of [a, b]) {
  const p = [];
  const per = personas.filter((x) => x.campaign_id === camp.campaign_id);
  const cal = calendar.filter((x) => x.campaign_id === camp.campaign_id);
  if (per.length !== 4) p.push(`${per.length} personas stored (expected 4)`);
  if (cal.length !== 10) p.push(`${cal.length} calendar rows stored (expected 10)`);
  per.forEach((x, i) => {
    if (x.persona_id !== `PER-${camp.campaign_id}-0${i + 1}` && !per.some((y) => y.persona_id === `PER-${camp.campaign_id}-0${i + 1}`)) p.push(`persona id ${x.persona_id}`);
    for (const f of ['pain_points', 'goals', 'relevant_services']) {
      try { if (!Array.isArray(JSON.parse(x[f]))) p.push(`${x.persona_id}.${f} is not a JSON array`); } catch (e) { p.push(`${x.persona_id}.${f} is not JSON`); }
    }
    if (x.source !== 'template_fallback') p.push(`${x.persona_id}.source ${x.source}`);
    if (x.model !== null) p.push(`${x.persona_id}.model should be null for template rows (got ${JSON.stringify(x.model)})`);
  });
  const personaIds = new Set(per.map((x) => x.persona_id));
  const days = new Set();
  cal.forEach((x) => {
    days.add(x.day_number);
    if (!new RegExp(`^CAL-${camp.campaign_id}-D[1-5]-0[1-3]$`).test(x.calendar_id)) p.push(`calendar id ${x.calendar_id}`);
    const date = String(x.scheduled_date).slice(0, 10);
    if (date < camp.start_date || date > camp.end_date) p.push(`${x.calendar_id} scheduled ${date} outside ${camp.start_date}..${camp.end_date}`);
    const expected = new Date(Date.parse(`${camp.start_date}T00:00:00Z`) + (x.day_number - 1) * 86400000).toISOString().slice(0, 10);
    if (date !== expected) p.push(`${x.calendar_id} date ${date} should be ${expected}`);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(x.scheduled_time)) p.push(`${x.calendar_id} time ${x.scheduled_time}`);
    if (x.persona_id !== null && !personaIds.has(x.persona_id)) p.push(`${x.calendar_id} points to unknown persona ${x.persona_id}`);
    if (x.status !== 'planned') p.push(`${x.calendar_id} status ${x.status}`);
    for (const re of BANNED) if (re.test(x.topic)) p.push(`${x.calendar_id} topic makes a forbidden claim: ${x.topic}`);
  });
  if (JSON.stringify([...days].sort()) !== JSON.stringify([1, 2, 3, 4, 5])) p.push(`calendar days ${JSON.stringify([...days].sort())}`);
  const formats = new Set(cal.map((x) => x.format));
  for (const f of ['carousel', 'reel', 'story']) if (!formats.has(f)) p.push(`no ${f} in the calendar`);
  const st = campaigns.find((x) => x.campaign_id === camp.campaign_id);
  if (!st || st.status !== 'strategy_ready') p.push(`campaign status ${st && st.status}`);
  const keys = settings.filter((x) => x.setting_key.startsWith(`strategy.${camp.campaign_id}.`)).map((x) => x.setting_key.split('.').pop()).sort();
  if (JSON.stringify(keys) !== JSON.stringify(['content_pillars', 'key_messages', 'positioning_statement', 'source'])) p.push(`strategy settings ${JSON.stringify(keys)}`);
  add(`stored plan for ${camp.campaign_id === a.campaign_id ? 'campaign A' : 'campaign B'}: personas, 5-day calendar, settings, status`, p);
}

const p1 = [];
const events = execLog.filter((x) => x.workflow === 'WF-02 | AI Marketing Strategist').map((x) => x.event).sort();
if (JSON.stringify(events) !== JSON.stringify(['strategy_created', 'strategy_created', 'strategy_exists'])) p1.push(`execution_log events ${JSON.stringify(events)}`);
const fb = execLog.find((x) => x.workflow === 'WF-02 | AI Marketing Strategist' && x.entity_id === b.campaign_id);
if (!fb || !String(fb.message).includes('fallback: ai_call_failed')) p1.push('the AI fallback is not recorded in the execution log');
add('execution log: one record per run, AI fallback recorded', p1);

const p2 = [];
const errs = errLog.filter((x) => x.workflow === 'WF-02 | AI Marketing Strategist');
const expected = cases.filter((c) => c.expect_error);
if (errs.length !== expected.length) p2.push(`${errs.length} error_log rows (expected ${expected.length})`);
for (const c of expected) if (!errs.some((e) => String(e.error_message).includes(c.expect_error))) p2.push(`no error_log row containing "${c.expect_error}"`);
for (const e of errs) if (!/^Reject /.test(String(e.failed_node))) p2.push(`failed_node ${e.failed_node}`);
add('rejected runs logged by WF-99 (test_error_log)', p2);

const failed = report.filter((r) => !r.pass).length;
return [{ json: { suite: 'WF-02 AI Marketing Strategist', total: report.length, passed: report.length - failed, failed, report } }];
