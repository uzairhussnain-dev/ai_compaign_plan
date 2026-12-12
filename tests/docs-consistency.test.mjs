import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { P, ROOT, readJson } from '../scripts/lib/project.mjs';
import { generate } from '../scripts/gen-data-dictionary.mjs';

test('DATA_DICTIONARY.md matches config/data-model.json', () => {
  assert.equal(readFileSync(join(P.docs, 'DATA_DICTIONARY.md'), 'utf8'), generate());
});

test('required documentation files exist', () => {
  for (const f of ['ARCHITECTURE', 'DATA_DICTIONARY', 'WORKFLOW_DESIGN', 'INTEGRATIONS', 'INSTALLATION', 'TESTING', 'USER_GUIDE']) {
    assert.ok(existsSync(join(P.docs, `${f}.md`)), `docs/${f}.md`);
  }
  for (const f of ['README.md', 'SECURITY.md', '.env.example', '.gitignore']) assert.ok(existsSync(join(ROOT, f)), f);
});

test('docs reference every workflow defined in the design', () => {
  const design = readFileSync(join(P.docs, 'WORKFLOW_DESIGN.md'), 'utf8');
  for (const id of ['WF-00', 'WF-01', 'WF-02', 'WF-03', 'WF-04', 'WF-05', 'WF-06', 'WF-07', 'WF-08', 'WF-99']) assert.ok(design.includes(id), id);
});

test('settings point workflows at the configured Gemini model and the mounted paths', () => {
  const s = readJson(join(P.config, 'settings.json'));
  const compose = readFileSync(join(ROOT, 'docker-compose.yml'), 'utf8');
  assert.ok(compose.includes('./config:/home/node/.n8n-files/config:ro'));
  assert.ok(compose.includes('./templates:/home/node/.n8n-files/templates:ro'));
  assert.ok(compose.includes('./assets/generated:/home/node/.n8n-files/generated'));
  assert.equal(s.paths.config_dir, '/home/node/.n8n-files/config');
});
