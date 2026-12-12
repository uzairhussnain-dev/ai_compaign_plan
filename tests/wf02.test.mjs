// Offline tests for WF-02 | AI Marketing Strategist (Code nodes, strategy rules, Gemini wiring).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../scripts/lib/project.mjs';

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const WF02 = json('workflows/WF-02-ai-marketing-strategist.json');
const brand = json('config/brand.json');
const settings = json('config/settings.json');
const promptFile = read('config/prompts/strategy.v1.md');
const node = (name) => WF02.nodes.find((n) => n.name === name);
const codeOf = (name) => node(name).parameters.jsCode;
const rules = (() => { const c = {}; vm.runInNewContext(`${read('workflows/src/_shared/strategy-rules.js')}\nthis.out = { validateStrategy, contentIssues };`, c); return c.out; })();
const plain = (v) => JSON.parse(JSON.stringify(v));

async function runCode(code, { input = [], nodes = {} } = {}) {
  const wrap = (arr) => ({ all: () => arr.map((j) => ({ json: j })), first: () => ({ json: arr[0] }), isExecuted: true });
  const $ = (name) => (name in nodes ? wrap(nodes[name]) : { isExecuted: false, all: () => { throw new Error(`${name} not executed`); }, first: () => { throw new Error(`${name} not executed`); } });
  const fn = vm.runInNewContext(`(async function($input, $, $execution, $workflow){\n${code}\n})`, {});
  return plain((await fn(wrap(input), $, { id: '7' }, { name: 'WF-02 | AI Marketing Strategist' })).map((i) => i.json));
}

const campaign = { campaign_id: 'CMP-20991215-0a1b2c3d', campaign_name: 'Pilot', status: 'initialized', start_date: '2099-12-15T00:00:00.000Z', end_date: '2099-12-19T00:00:00.000Z', duration_days: 5, country: 'PK', objective: 'awareness_engagement', target_audience: '["Small businesses","Startups"]', created_at: '2026-12-12T07:00:00.000Z' };
const configDocs = [{ data: brand }, { data: settings }];
const prepared = (over = {}) => ({ valid: true, errors: [], table_prefix: 'test_', campaign_id: campaign.campaign_id, campaign_filter: { campaign_id: campaign.campaign_id }, ai: { enabled: false, model: 'gemini-3.8-flash', endpoint_template: settings.ai.endpoint_template, max_output_tokens: 8192, timeout_ms: 90000, prompt_version: 'v1', overridden: false }, ...over });
const ctx = (extra = {}) => ({ 'Parse Config JSON': configDocs, 'Parse Prompt Text': [{ data: promptFile }], 'Prepare Strategy Run': [prepared()], 'Check Campaign': [{ ready: true, campaign, table_prefix: 'test_' }], ...extra });
const templateStrategy = async () => (await runCode(codeOf('Build Template Strategy'), { input: [{ use_ai: false }] }))[0];

test('template strategy passes every strategy rule and makes no forbidden claims', async () => {
  const t = await templateStrategy();
  assert.equal(t.source, 'template_fallback');
  assert.equal(t.fallback_reason, 'ai_disabled');
  assert.deepEqual(plain(rules.validateStrategy(t.strategy, brand, 5)), []);
  const services = new Set(t.strategy.calendar.flatMap((d) => d.items.map((i) => i.service_id)));
  assert.deepEqual([...services].sort(), ['svc_ai_chatbot', 'svc_lead_mgmt', 'svc_n8n_workflows', 'svc_whatsapp'], 'all four services are covered');
  const segments = new Set(t.strategy.personas.map((p) => p.segment_id));
  assert.ok(segments.has('seg_small_business') && segments.has('seg_startup'));
});

test('strategy rules reject invented claims, unknown IDs and broken calendars', async () => {
  const base = (await templateStrategy()).strategy;
  const cases = [
    [(s) => { s.personas[0].segment_id = 'seg_banks'; }, 'segment_id "seg_banks" is not in brand.json'],
    [(s) => { s.calendar[0].items[0].service_id = 'svc_seo'; }, 'service_id "svc_seo" is not in brand.json'],
    [(s) => { s.calendar[0].items[0].topic = 'Chatbots cut support costs by 40%'; }, 'percentage'],
    [(s) => { s.key_messages[0] = 'Guaranteed more orders every week'; }, 'guarantee'],
    [(s) => { s.positioning_statement = 'Trusted by our happy clients across Lahore and Karachi for automation'; }, 'claim about clients'],
    [(s) => { s.calendar[2].items[0].topic = 'Read a real case study from a Karachi store'; }, 'case study'],
    [(s) => { s.calendar.forEach((d) => d.items.forEach((i) => { if (i.format === 'reel') i.format = 'feed_post'; })); }, 'calendar needs at least one reel'],
    [(s) => { s.calendar.pop(); }, 'calendar must have exactly days 1, 2, 3, 4, 5'],
    [(s) => { s.calendar[0].items[1].time = s.calendar[0].items[0].time; }, 'share the time'],
    [(s) => { s.calendar[0].items[0].pillar = 'Sales'; }, 'pillar "Sales" is not one of the content pillars'],
    [(s) => { s.calendar[0].items[0].persona_ref = 9; }, 'persona_ref must be 1-4 or null'],
    [(s) => { s.personas = s.personas.slice(0, 2); }, 'personas must have 3-4 entries'],
    [(s) => { s.calendar[0].items[0].time = '7pm'; }, 'time must be HH:MM'],
  ];
  for (const [mutate, want] of cases) {
    const s = structuredClone(base);
    mutate(s);
    const errs = rules.validateStrategy(s, brand, 5);
    assert.ok(errs.join(' | ').includes(want), `expected "${want}" in: ${errs.join(' | ')}`);
  }
});

test('prepare run: defaults, ai_override and input checks', async () => {
  const run = (input) => runCode(codeOf('Prepare Strategy Run'), { nodes: { 'Parse Config JSON': configDocs, 'Parse Prompt Text': [{ data: promptFile }], ...(input ? { 'Receive Strategy Request': [input] } : {}) } }).then((r) => r[0]);
  const manual = await run(null);
  assert.equal(manual.valid, true, manual.errors.join('; '));
  assert.equal(manual.table_prefix, 'mkt_');
  assert.deepEqual(manual.campaign_filter, { status: 'initialized' });
  assert.equal(manual.ai.enabled, settings.ai.enabled);
  const on = await run({ campaign_id: campaign.campaign_id, table_prefix: 'test_', ai_override: { enabled: true, model: 'gemini-3.5-flash-lite' } });
  assert.equal(on.ai.enabled, true);
  assert.equal(on.ai.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(on.campaign_filter, { campaign_id: campaign.campaign_id });
  for (const [input, want] of [
    [{ campaign_id: 'CMP-1' }, 'is not a valid campaign ID'],
    [{ table_prefix: 'X' }, 'table_prefix "X" is invalid'],
    [{ ai_override: 'on' }, 'ai_override must be an object'],
    [{ ai_override: { enabled: 'yes' } }, 'ai_override.enabled must be true or false'],
    [{ ai_override: { temperature: 1 } }, 'ai_override.temperature is not supported'],
    [{ ai_override: { model: 'gemini 3; rm -rf' } }, 'ai_override.model must be a model name'],
  ]) {
    const r = await run(input);
    assert.equal(r.valid, false);
    assert.ok(r.errors.join(' ').includes(want), `${want} / ${r.errors.join(' ')}`);
  }
});

test('check campaign: by id, newest initialized, not found, cancelled', async () => {
  const check = (rows, run = prepared()) => runCode(codeOf('Check Campaign'), { input: [{ rows }], nodes: { 'Prepare Strategy Run': [run] } }).then((r) => r[0]);
  assert.equal((await check([campaign])).campaign.campaign_id, campaign.campaign_id);
  const older = { ...campaign, campaign_id: 'CMP-20991201-00000001', created_at: '2026-12-01T00:00:00.000Z' };
  const latest = await check([older, campaign], prepared({ campaign_id: null, campaign_filter: { status: 'initialized' } }));
  assert.equal(latest.campaign.campaign_id, campaign.campaign_id);
  const missing = await check([]);
  assert.equal(missing.ready, false);
  assert.match(missing.errors[0], /was not found in test_campaigns; run WF-01 first/);
  const cancelled = await check([{ ...campaign, status: 'cancelled' }]);
  assert.match(cancelled.errors.join(' '), /is cancelled/);
});

test('Gemini request: prompt filled from files, model in URL, no key anywhere', async () => {
  const [r] = await runCode(codeOf('Build Strategy Request'), { nodes: ctx({ 'Prepare Strategy Run': [prepared({ ai: { ...prepared().ai, enabled: true } })] }) });
  assert.equal(r.use_ai, true);
  assert.equal(r.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
  const prompt = r.gemini_request.contents[0].parts[0].text;
  assert.doesNotMatch(prompt, /\{\{\w+\}\}/);
  assert.match(prompt, /seg_small_business/);
  assert.match(prompt, /svc_n8n_workflows/);
  assert.match(prompt, /Never invent statistics/);
  assert.equal(r.gemini_request.generationConfig.responseMimeType, 'application/json');
  assert.doesNotMatch(JSON.stringify(r), /AIza|x-goog-api-key|api[_-]?key/i);
});

test('Gemini node: header auth credential selected in n8n (none shipped), bounded retries, failures go to the template', () => {
  const g = node('Call Gemini API');
  assert.equal(g.type, 'n8n-nodes-base.httpRequest');
  assert.equal(g.typeVersion, 4.5);
  assert.equal(g.credentials, undefined, 'a reference to a credential that does not exist blocks publishing');
  assert.equal(settings.ai.credential_name, 'Gemini API Key');
  assert.equal(g.parameters.authentication, 'genericCredentialType');
  assert.equal(g.parameters.genericAuthType, 'httpHeaderAuth');
  assert.equal(g.retryOnFail, true);
  assert.equal(g.maxTries, 3);
  assert.equal(g.waitBetweenTries, 5000);
  assert.equal(g.onError, 'continueErrorOutput');
  assert.deepEqual(WF02.connections['Call Gemini API'].main.map((o) => o.map((c) => c.node)), [['Parse AI Strategy'], ['Build Template Strategy']]);
  assert.doesNotMatch(JSON.stringify(WF02), /AIza[0-9A-Za-z_-]{10,}/);
  assert.equal(WF02.settings.errorWorkflow, 'Wf99ErrorHandler');
  assert.equal(WF02.active, false);
});

test('parse AI strategy: valid, fenced, invalid JSON, invalid strategy, empty reply', async () => {
  const t = (await templateStrategy()).strategy;
  const reply = (text) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
  const parse = (res) => runCode(codeOf('Parse AI Strategy'), { input: [res], nodes: ctx({ 'Build Strategy Request': [{ model: 'gemini-3.8-flash' }] }) }).then((r) => r[0]);
  const ok = await parse(reply(JSON.stringify(t)));
  assert.equal(ok.ok, true);
  assert.equal(ok.source, 'ai_generated');
  assert.equal(ok.model, 'gemini-3.8-flash');
  assert.equal((await parse(reply('```json\n' + JSON.stringify(t) + '\n```'))).ok, true);
  const bad = await parse(reply('{"positioning_statement": '));
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /not valid JSON/);
  const claim = structuredClone(t);
  claim.key_messages[0] = 'Our clients saw 3x more leads, guaranteed';
  const inv = await parse(reply(JSON.stringify(claim)));
  assert.equal(inv.ok, false);
  assert.match(inv.reason, /failed validation/);
  const empty = await parse({ candidates: [{ finishReason: 'SAFETY' }] });
  assert.match(empty.reason, /no text \(finishReason SAFETY\)/);
});

test('template fallback records why it was used', async () => {
  const fb = (input) => runCode(codeOf('Build Template Strategy'), { input: [input] }).then((r) => r[0].fallback_reason);
  assert.equal(await fb({ use_ai: false }), 'ai_disabled');
  assert.match(await fb({ error: { message: 'Credentials not found' } }), /^ai_call_failed: Credentials not found/);
  assert.match(await fb({ error: '429 RESOURCE_EXHAUSTED' }), /^ai_call_failed: 429/);
  assert.match(await fb({ ok: false, reason: 'Gemini reply is not valid JSON' }), /^ai_output_invalid: /);
});

test('normalize: deterministic IDs, dates from start_date, persona links, nulls kept', async () => {
  const plan = await templateStrategy();
  const [n] = await runCode(codeOf('Normalize Strategy'), { input: [plan], nodes: ctx() });
  assert.equal(n.persona_rows.length, 4);
  assert.equal(n.calendar_rows.length, 10);
  assert.equal(n.persona_rows[0].persona_id, `PER-${campaign.campaign_id}-01`);
  assert.equal(n.persona_rows[0].model, null);
  assert.equal(n.calendar_rows[0].calendar_id, `CAL-${campaign.campaign_id}-D1-01`);
  assert.equal(n.calendar_rows[0].scheduled_time, '13:00', 'items are ordered by time within a day');
  assert.deepEqual([...new Set(n.calendar_rows.map((r) => r.scheduled_date))], ['2099-12-15', '2099-12-16', '2099-12-17', '2099-12-18', '2099-12-19']);
  const ids = new Set(n.persona_rows.map((p) => p.persona_id));
  assert.ok(n.calendar_rows.every((r) => r.persona_id === null || ids.has(r.persona_id)));
  assert.ok(n.calendar_rows.some((r) => r.persona_id === null), 'persona_ref null is kept as null');
  assert.ok(n.calendar_rows.every((r) => r.status === 'planned'));
  assert.deepEqual(n.strategy_rows.map((r) => r.setting_key.split('.').pop()), ['positioning_statement', 'key_messages', 'content_pillars', 'source']);
  assert.ok(n.strategy_rows.every((r) => r.source === 'workflow_generated'));
  assert.equal(n.new_campaign_status, 'strategy_ready');
  const ai = await runCode(codeOf('Normalize Strategy'), { input: [{ ...plan, source: 'ai_generated', model: 'gemini-3.8-flash' }], nodes: ctx() });
  assert.equal(ai[0].persona_rows[0].model, 'gemini-3.8-flash');
  assert.equal(ai[0].strategy_rows.at(-1).setting_key, `strategy.${campaign.campaign_id}.model`);
  const bad = structuredClone(plan);
  bad.strategy.calendar = [];
  await assert.rejects(runCode(codeOf('Normalize Strategy'), { input: [bad], nodes: ctx() }), /strategy is invalid/);
});

test('prompt file is versioned and keeps the honesty rules', () => {
  assert.match(promptFile, /^# strategy\.v1/m);
  for (const k of ['brand', 'campaign', 'duration_days', 'segment_ids', 'service_ids', 'output_shape']) assert.ok(promptFile.includes(`{{${k}}}`), k);
  assert.match(promptFile, /Never invent statistics, percentages, results, clients, customers, testimonials/);
  assert.equal(settings.ai.prompt_version, 'v1');
});
