#!/usr/bin/env node
// Builds importable n8n workflow JSON from scripts/workflows/*.mjs and the Code-node
// sources. `--check` fails if any committed JSON is out of date.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './lib/project.mjs';
import wf00 from './workflows/wf-00-data-access.mjs';
import wf01 from './workflows/wf-01-campaign-initialization.mjs';
import wf02 from './workflows/wf-02-ai-marketing-strategist.mjs';
import wf03 from './workflows/wf-03-ai-content-generator.mjs';
import wf04 from './workflows/wf-04-creative-generator.mjs';
import wf05 from './workflows/wf-05-content-approval-publishing.mjs';
import wf06 from './workflows/wf-06-ad-performance.mjs';
import wf99 from './workflows/wf-99-error-handler.mjs';
import { testMockServer, testRunner, testWf00, testWf01, testWf02, testWf03, testWf03Mocked, testWf04Build, testWf04Sync, testWf05Build, testWf05Review, testWf06, testWf99, testWf99Child } from './workflows/test-harnesses.mjs';

export const OUTPUTS = [
  { file: 'workflows/WF-00-data-access.json', wf: wf00 },
  { file: 'workflows/WF-01-campaign-initialization.json', wf: wf01 },
  { file: 'workflows/WF-02-ai-marketing-strategist.json', wf: wf02 },
  { file: 'workflows/WF-03-ai-content-generator.json', wf: wf03 },
  { file: 'workflows/WF-04-creative-generator.json', wf: wf04 },
  { file: 'workflows/WF-05-content-approval-publishing.json', wf: wf05 },
  { file: 'workflows/WF-06-ad-performance.json', wf: wf06 },
  { file: 'workflows/WF-99-error-handler.json', wf: wf99 },
  { file: 'tests/workflows/TEST-WF-00-data-access-tests.json', wf: testWf00 },
  { file: 'tests/workflows/TEST-WF-99-failing-child.json', wf: testWf99Child },
  { file: 'tests/workflows/TEST-WF-99-error-handler-test.json', wf: testWf99 },
  { file: 'tests/workflows/TEST-WF-01-campaign-initialization-tests.json', wf: testWf01 },
  { file: 'tests/workflows/TEST-WF-02-ai-marketing-strategist-tests.json', wf: testWf02 },
  { file: 'tests/workflows/TEST-WF-03-ai-content-generator-tests.json', wf: testWf03 },
  { file: 'tests/workflows/TEST-WF-04-part-1-build.json', wf: testWf04Build },
  { file: 'tests/workflows/TEST-WF-04-part-2-rendered.json', wf: testWf04Sync },
  { file: 'tests/workflows/TEST-WF-05-part-1-not-rendered.json', wf: testWf05Build },
  { file: 'tests/workflows/TEST-WF-05-part-2-rendered.json', wf: testWf05Review },
  { file: 'tests/workflows/TEST-WF-06-ad-performance-tests.json', wf: testWf06 },
  { file: 'tests/workflows/TEST-WF-03-with-mock-gemini.json', wf: testWf03Mocked },
  { file: 'tests/workflows/TEST-mock-gemini-server.json', wf: testMockServer },
  { file: 'tests/workflows/TEST-live-test-runner.json', wf: testRunner },
];

export const serialize = (wf) => JSON.stringify(wf, null, 2) + '\n';

export function build({ check = false } = {}) {
  const stale = [];
  for (const { file, wf } of OUTPUTS) {
    const path = join(ROOT, file);
    const text = serialize(wf);
    const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
    if (current === text) continue;
    if (check) stale.push(file);
    else writeFileSync(path, text);
  }
  return stale;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const check = process.argv.includes('--check');
  const stale = build({ check });
  if (check && stale.length) {
    console.error(`Out of date (run npm run build:workflows): ${stale.join(', ')}`);
    process.exit(1);
  }
  console.log(check ? `Workflow JSON is up to date (${OUTPUTS.length} files)` : `Built ${OUTPUTS.length} workflow files`);
}
