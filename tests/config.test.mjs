import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { P, readJson } from '../scripts/lib/project.mjs';
import { validateAll, REQUIRED_TABS } from '../scripts/validate-config.mjs';

const compile = (name) => new Ajv2020({ allErrors: true, strict: false }).compile(readJson(join(P.config, 'schemas', `${name}.schema.json`)));
const clone = (o) => JSON.parse(JSON.stringify(o));

test('all config files are valid and consistent', () => {
  const { errors } = validateAll();
  assert.deepEqual(errors, []);
});

test('data model defines all nine required Google Sheets tabs', () => {
  const tabs = readJson(join(P.config, 'data-model.json')).tables.map((t) => t.sheet_tab);
  for (const t of REQUIRED_TABS) assert.ok(tabs.includes(t), t);
});

test('guardrail: settings reject auto-publish, disabled approval and auto ad launch', () => {
  const v = compile('settings');
  const base = readJson(join(P.config, 'settings.json'));
  assert.equal(v(base), true);
  for (const mutate of [
    (s) => { s.publishing.auto_publish = true; },
    (s) => { s.publishing.require_approval = false; },
    (s) => { s.ads.auto_launch = true; },
    (s) => { s.ads.budget_cap = 2500; },
    (s) => { s.ai.auth_header = 'key'; },
    (s) => { s.paths.generated_dir = '/home/node/.n8n'; },
  ]) { const s = clone(base); mutate(s); assert.equal(v(s), false, mutate.toString()); }
});

test('guardrail: campaign rejects budget over PKR 2,000 and fabricated results', () => {
  const v = compile('campaign');
  const base = readJson(join(P.config, 'campaign.json'));
  assert.equal(v(base), true);
  for (const mutate of [
    (c) => { c.budget_total = 2001; },
    (c) => { c.guardrails.fabricated_results_allowed = true; },
    (c) => { c.guardrails.ads_launch = 'automatic'; },
    (c) => { c.currency = 'USD'; },
  ]) { const c = clone(base); mutate(c); assert.equal(v(c), false, mutate.toString()); }
});

test('guardrail: brand cannot be marked finalized while using the placeholder name', () => {
  const v = compile('brand');
  const b = clone(readJson(join(P.config, 'brand.json')));
  assert.equal(v(b), true);
  b.brand_name = 'BRAND_NAME_PLACEHOLDER';
  b.status = 'finalized';
  assert.equal(v(b), false);
});
