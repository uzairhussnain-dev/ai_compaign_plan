// Offline tests for WF-03 | AI Content Generator (Code nodes, content rules, Gemini loop wiring).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../scripts/lib/project.mjs';

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const WF02 = json('workflows/WF-02-ai-marketing-strategist.json');
const WF03 = json('workflows/WF-03-ai-content-generator.json');
const MOCKED = json('tests/workflows/TEST-WF-03-with-mock-gemini.json');
const configDocs = [{ data: json('config/brand.json') }, { data: json('config/settings.json') }];
const promptFile = read('config/prompts/content.v1.md');
const codeOf = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const plain = (v) => JSON.parse(JSON.stringify(v));
const rules = (() => {
  const c = {};
  vm.runInNewContext(['strategy-rules', 'content-rules', 'content-templates'].map((f) => read(`workflows/src/_shared/${f}.js`)).join('\n') + '\nthis.out = { checkContent, buildTemplateContent, fitText };', c);
  return c.out;
})();

async function runCode(code, { input = [], nodes = {} } = {}) {
  const wrap = (arr) => ({ all: () => arr.map((j) => ({ json: j })), first: () => ({ json: arr[0] }), isExecuted: true });
  const $ = (name) => (name in nodes ? wrap(nodes[name]) : { isExecuted: false, all: () => { throw new Error(`${name} not executed`); }, first: () => { throw new Error(`${name} not executed`); } });
  const fn = vm.runInNewContext(`(async function($input, $, $workflow){\n${code}\n})`, {});
  return plain((await fn(wrap(input), $, { name: WF03.name })).map((i) => i.json));
}

const campaign = { campaign_id: 'CMP-20991215-0a1b2c3d', status: 'strategy_ready', start_date: '2099-12-15', duration_days: 5, created_at: '2026-12-12T12:00:00.000+05:00' };
// The real calendar and personas WF-02's template produces.
const plan02 = await (async () => {
  const [t] = await runCode(codeOf(WF02, 'Build Template Strategy'), { input: [{ use_ai: false }] });
  const [n] = await runCode(codeOf(WF02, 'Normalize Strategy'), { input: [t], nodes: { 'Check Campaign': [{ campaign }], 'Parse Config JSON': configDocs } });
  return n;
})();
const prepare = (input) => runCode(codeOf(WF03, 'Prepare Content Run'), { nodes: { 'Parse Config JSON': configDocs, 'Parse Prompt Text': [{ data: promptFile }], ...(input ? { 'Receive Content Request': [input] } : {}) } }).then((r) => r[0]);
const planContent = (calendar = plan02.calendar_rows, existing = [], camp = campaign) =>
  runCode(codeOf(WF03, 'Plan Content'), { nodes: { 'Check Campaign': [{ campaign: camp, table_prefix: 'test_' }], 'Read Calendar': [{ rows: calendar }], 'Read Personas': [{ rows: plan02.persona_rows }], 'Read Existing Content': [{ rows: existing }] } }).then((r) => r[0]);
const assemble = async (replies, plan, existing = []) => {
  const run = await prepare({ table_prefix: 'test_', ai_override: { enabled: replies !== null } });
  return (await runCode(codeOf(WF03, 'Assemble Content'), { input: replies ?? [{}], nodes: { 'Prepare Content Run': [run], 'Plan Content': [plan ?? (await planContent())], 'Check Campaign': [{ campaign }], 'Read Existing Content': [{ rows: existing }] } }))[0];
};
const reply = (content) => ({ candidates: [{ content: { parts: [{ text: typeof content === 'string' ? content : JSON.stringify(content) }] }, finishReason: 'STOP' }] });

test('template content for all 10 calendar slots passes every rule and is unique', async () => {
  const { rows, fallbacks } = await assemble(null);
  assert.equal(rows.length, 10);
  assert.deepEqual(fallbacks, []);
  assert.equal(new Set(rows.map((r) => r.content_hash)).size, 10);
  for (const r of rows) {
    assert.equal(r.status, 'validated', `${r.content_id}: ${r.quality_issues}`);
    assert.equal(r.content_id, `CNT-${r.calendar_id}-v1`);
    assert.equal(r.source, 'template_fallback');
    assert.equal(r.model, null);
    assert.match(r.created_at, /\+05:00$/);
    assert.equal(r.carousel_slides !== null, r.format === 'carousel');
    assert.equal(r.reel_script !== null, r.format === 'reel');
  }
});

test('every service, pillar and format combination has valid template content', () => {
  for (const service_id of ['svc_ai_chatbot', 'svc_whatsapp', 'svc_lead_mgmt', 'svc_n8n_workflows'])
    for (const content_pillar of ['Education', 'Practical Tips', 'Use Cases', 'Myths and FAQ', 'Something new'])
      for (const format of ['feed_post', 'carousel', 'story', 'reel'])
        for (const topic of ['A short topic', 'Recap of the week', 'x'.repeat(20) + ' long topic words '.repeat(8)]) {
          const r = rules.checkContent(rules.buildTemplateContent({ service_id, content_pillar, format, topic: topic.trim() }), format);
          assert.equal(r.hard.join('; '), '', `${service_id}/${content_pillar}/${format}`);
        }
  assert.throws(() => rules.buildTemplateContent({ service_id: 'svc_seo', topic: 'x', format: 'story' }), /no template content/);
});

test('stories: only polls ask for a reply, other questions are answered', () => {
  const story = (topic, content_pillar) => rules.buildTemplateContent({ service_id: 'svc_whatsapp', content_pillar, format: 'story', topic });
  assert.equal(story('Quick poll: which question do you answer most often?', 'Education').cta, 'Reply with your answer');
  const diff = story('Quick replies vs. automation on WhatsApp: what is the difference?', 'Myths and FAQ');
  assert.equal(diff.cta, 'Follow for practical tips');
  assert.match(diff.caption, /With quick replies you still tap send/);
});

test('content rules reject fabricated claims and broken shapes', () => {
  const base = (format) => plain(rules.buildTemplateContent({ service_id: 'svc_whatsapp', content_pillar: 'Education', format, topic: 'WhatsApp basics' }));
  const cases = [
    ['feed_post', (c) => { c.caption = 'Shops get 40% more orders'; }, 'percentage'],
    ['feed_post', (c) => { c.caption = 'Sales grew forty times, 30 percent in a week'; }, 'percentage'],
    ['feed_post', (c) => { c.caption = 'Trusted by 200 businesses in Lahore'; }, 'customer count'],
    ['feed_post', (c) => { c.hook = 'Results guaranteed'; }, 'guarantee'],
    ['feed_post', (c) => { c.caption = 'Our client doubled their orders'; }, 'clients'],
    ['feed_post', (c) => { c.caption = 'Plans start at Rs 5000 a month'; }, 'price'],
    ['feed_post', (c) => { c.cta = 'Hurry, act now'; }, 'high-pressure'],
    ['feed_post', (c) => { c.caption = 'Visit https://example.com today'; }, 'link'],
    ['feed_post', (c) => { c.caption = 'Call 0300 1234567 for details'; }, 'phone'],
    ['feed_post', (c) => { c.caption = 'BRAND_NAME_PLACEHOLDER helps you'; }, 'placeholder'],
    ['feed_post', (c) => { c.hook = 'x'.repeat(91); }, 'hook must be'],
    ['feed_post', (c) => { c.hashtags = ['#one', '#two']; }, 'hashtags must have'],
    ['feed_post', (c) => { c.hashtags[0] = '#bad-tag'; }, 'every hashtag'],
    ['feed_post', (c) => { c.hashtags[1] = c.hashtags[0].toUpperCase(); }, 'unique'],
    ['feed_post', (c) => { c.carousel_slides = []; }, 'only allowed for a carousel'],
    ['carousel', (c) => { c.carousel_slides.length = 2; }, '3-10 slides'],
    ['carousel', (c) => { c.carousel_slides[1].body = '9 out of 10 shops, or 90%, agree'; }, 'percentage'],
    ['reel', (c) => { c.reel_script.duration_seconds = 90; }, '15-60'],
    ['reel', (c) => { c.reel_script.scenes[0].seconds = 20; }, 'add up to'],
    ['reel', (c) => { delete c.reel_script.scenes[1].voiceover; }, 'scene 2 needs'],
    ['reel', (c) => { c.reel_script = null; }, 'reel_script needs'],
  ];
  for (const [format, mutate, want] of cases) {
    const c = base(format);
    assert.equal(rules.checkContent(c, format).hard.length, 0);
    mutate(c);
    const { hard } = rules.checkContent(c, format);
    assert.ok(hard.join(' | ').includes(want), `expected "${want}" in: ${hard.join(' | ')}`);
  }
});

test('prepare: defaults, input checks and pacing never below 6 s', async () => {
  const manual = await prepare(null);
  assert.equal(manual.valid, true, manual.errors.join('; '));
  assert.equal(manual.table_prefix, 'mkt_');
  assert.deepEqual(manual.campaign_filter, { status: 'strategy_ready' });
  assert.equal(manual.ai.enabled, false);
  assert.equal(manual.ai.pacing_seconds, 6);
  for (const [ms, want] of [[1000, 6], [12000, 12], [undefined, 6], [999999, 60]]) {
    const docs = structuredClone(configDocs);
    docs[1].data.ai.throttle = { min_ms_between_calls: ms };
    const [r] = await runCode(codeOf(WF03, 'Prepare Content Run'), { nodes: { 'Parse Config JSON': docs, 'Parse Prompt Text': [{ data: promptFile }] } });
    assert.equal(r.ai.pacing_seconds, want);
  }
  for (const [input, want] of [[{ campaign_id: 'x' }, 'not a valid campaign ID'], [{ table_prefix: 'BAD' }, 'is invalid'], [{ ai_override: { temperature: 1 } }, 'not supported'], [{ ai_override: 'on' }, 'must be an object']]) {
    const r = await prepare(input);
    assert.equal(r.valid, false);
    assert.ok(r.errors.join(' ').includes(want));
  }
});

test('check campaign: missing, cancelled, newest for a manual run', async () => {
  const check = async (rows, input) => (await runCode(codeOf(WF03, 'Check Campaign'), { input: [{ rows }], nodes: { 'Prepare Content Run': [await prepare(input)] } }))[0];
  const byId = { campaign_id: campaign.campaign_id, table_prefix: 'test_' };
  assert.match((await check([], byId)).errors[0], /was not found in test_campaigns/);
  assert.match((await check([{ ...campaign, status: 'cancelled' }], byId)).errors[0], /is cancelled/);
  const older = { ...campaign, campaign_id: 'CMP-20991201-00000001', created_at: '2026-12-01T12:00:00.000+05:00' };
  assert.equal((await check([older, campaign], null)).campaign.campaign_id, campaign.campaign_id);
});

test('plan: empty calendar, duplicates, skipped slots, status repair, no status moved back', async () => {
  const empty = await planContent([]);
  assert.equal(empty.ready, false);
  assert.match(empty.errors[0], /has no content calendar in test_content_calendar; run WF-02 first/);
  const cal = plan02.calendar_rows;
  const fresh = await planContent();
  assert.equal(fresh.slots.length, 10);
  assert.equal(fresh.new_campaign_status, 'content_ready');
  assert.equal(fresh.slots.filter((s) => s.persona).length, cal.filter((s) => s.persona_id).length);
  const done = await planContent(cal.map((c) => ({ ...c, status: 'content_generated' })), cal);
  assert.deepEqual([done.has_slots, done.needs_repair, done.skipped], [false, false, 10]);
  const partial = await planContent(cal, cal.slice(0, 4));
  assert.deepEqual([partial.slots.length, partial.skipped, partial.mark_ids.length], [6, 4, 10]);
  const interrupted = await planContent(cal, cal);
  assert.deepEqual([interrupted.has_slots, interrupted.needs_repair, interrupted.mark_ids.length], [false, true, 10]);
  const skipped = await planContent(cal.map((c, i) => (i < 3 ? { ...c, status: 'skipped' } : c)));
  assert.equal(skipped.slots.length, 7);
  const approved = await planContent([{ ...cal[0], status: 'approved' }], [], { ...campaign, status: 'running' });
  assert.deepEqual(approved.mark_filter, [{ column: 'calendar_id', value: 'none' }]);
  assert.equal(approved.new_campaign_status, 'running');
});

test('Gemini requests: one per slot, prompt complete, no key', async () => {
  const run = await prepare({ table_prefix: 'test_', ai_override: { enabled: true } });
  const items = await runCode(codeOf(WF03, 'Build Content Requests'), { nodes: { 'Prepare Content Run': [run], 'Plan Content': [await planContent()], 'Parse Config JSON': configDocs, 'Parse Prompt Text': [{ data: promptFile }] } });
  assert.equal(items.length, 10);
  for (const it of items) {
    const prompt = it.gemini_request.contents[0].parts[0].text;
    assert.doesNotMatch(prompt, /\{\{\w+\}\}/);
    assert.match(prompt, /Never invent statistics/);
    assert.ok(prompt.includes(it.calendar_id));
    assert.equal(it.pacing_seconds, 6);
    assert.equal(it.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    assert.doesNotMatch(JSON.stringify(it), /AIza|x-goog-api-key/i);
  }
});

test('AI replies: good ones are kept, each bad one falls back for its own slot only', async () => {
  const plan = await planContent();
  const good = plan.slots.map((s) => ({ ...plain(rules.buildTemplateContent(s)), alt_text: `AI ${s.calendar_id}` }));
  const replies = good.map(reply);
  replies[1] = reply('```json\n' + JSON.stringify(good[1]) + '\n```');
  replies[2] = { error: { message: 'too many requests' } };
  replies[3] = reply('{"hook": ');
  replies[4] = reply({ ...good[4], caption: 'Our clients saw 40% more orders' });
  replies[5] = { candidates: [{ finishReason: 'SAFETY' }] };
  const { rows, fallbacks } = await assemble(replies, plan);
  assert.deepEqual(rows.map((r) => r.source === 'ai_generated'), [true, true, false, false, false, false, true, true, true, true]);
  rows.forEach((r, i) => {
    assert.equal(r.calendar_id, plan.slots[i].calendar_id);
    assert.equal(r.model, r.source === 'ai_generated' ? 'gemini-3.8-flash' : null);
    if (r.source === 'ai_generated') assert.equal(r.alt_text, `AI ${r.calendar_id}`);
    assert.equal(r.status, 'validated');
  });
  assert.deepEqual(fallbacks.map((f) => f.reason.split(':')[0]), ['ai_call_failed', 'ai_output_invalid', 'ai_output_invalid', 'ai_output_invalid']);
  await assert.rejects(assemble(replies.slice(1), plan), /expected 10 AI replies, got 9/);
});

test('text that already exists is kept for review, not silently validated', async () => {
  const { rows } = await assemble(null);
  const again = await assemble(null, undefined, [{ content_hash: rows[0].content_hash }]);
  assert.equal(again.rows[0].status, 'needs_review');
  assert.match(again.rows[0].quality_issues, /same text as another post/);
  assert.equal(again.rows[1].status, 'validated');
});

test('Gemini loop: paced, 3 tries, stops on permanent failures, mock copy differs only in the call', () => {
  const node = (n, wf = WF03) => wf.nodes.find((x) => x.name === n);
  const to = (n) => WF03.connections[n].main.map((o) => o.map((c) => c.node));
  const g = node('Call Gemini API');
  assert.equal(g.typeVersion, 4.5);
  assert.deepEqual([g.retryOnFail, g.maxTries, g.waitBetweenTries, g.onError], [true, 3, 5000, 'continueErrorOutput']);
  assert.deepEqual([g.parameters.authentication, g.parameters.genericAuthType, g.credentials], ['genericCredentialType', 'httpHeaderAuth', undefined]);
  assert.deepEqual(to('Loop Over Slots'), [['Assemble Content'], ['AI Still Available?']]);
  assert.deepEqual(to('AI Still Available?'), [['Pace Gemini Calls'], ['Skip AI Call']]);
  assert.deepEqual(to('Pace Gemini Calls'), [['Call Gemini API']]);
  assert.deepEqual(to('Call Gemini API'), [['Loop Over Slots'], ['Should AI Calls Stop?']]);
  assert.equal(node('Pace Gemini Calls').parameters.unit, 'seconds');
  const expr = node('Should AI Calls Stop?').parameters.conditions.conditions[0].leftValue.replace(/^=\{\{|\}\}$/g, '');
  const stops = (message, run = 0) => vm.runInNewContext(`(${expr})`, { $json: { error: { message } }, $runIndex: run });
  for (const m of ['Node does not have any credentials set', 'Authorization failed - please check your credentials', 'Bad request - please check your parameters', 'The resource you are requesting could not be found']) assert.equal(stops(m), true, m);
  assert.equal(stops('The service is receiving too many requests from you'), false);
  assert.equal(stops('The service is receiving too many requests from you', 2), true, 'the third failed slot stops the calls');
  assert.equal(WF03.settings.errorWorkflow, 'Wf99ErrorHandler');
  assert.equal(WF03.active, false);
  const strip = (wf) => wf.nodes.map(({ id, ...n }) => (n.name === 'Call Gemini API' ? { ...n, parameters: { ...n.parameters, url: 0, authentication: 0, genericAuthType: 0 } } : n));
  assert.deepEqual(plain(strip(MOCKED)), plain(strip(WF03)));
  assert.deepEqual(MOCKED.connections, WF03.connections);
});
