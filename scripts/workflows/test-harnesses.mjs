// Test harness workflows (inactive, named "TEST | ..."), run with `n8n execute` by
// scripts/test-workflows.sh. They use test_ tables only and drop them afterwards.
import { callWf00, codeNode, IDS, injectShared, NAMES, readCode, switchRules, workflow, workflowInputs, workflowRef } from './lib.mjs';
import { makeWf03 } from './wf-03-ai-content-generator.mjs';
import { IMPORT_INPUTS } from './wf-06-ad-performance.mjs';
import { REVIEW_INPUTS } from './wf-05-content-approval-publishing.mjs';

const SRC = 'tests/workflows/src';
const FAKE = readCode(`${SRC}/wf99-fake-secrets.js`);
const withFakes = (node) => {
  node.parameters.jsCode = node.parameters.jsCode.replace('// FAKE_SECRETS_PLACEHOLDER\n', () => FAKE);
  return node;
};

const manualTrigger = (name) => ({ name, type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} });
// Lets "TEST | Live Test Runner" call the harness inside the n8n server (the CLI cannot load Data Tables).
const runnerTrigger = () => ({
  name: 'Receive Runner Call',
  type: 'n8n-nodes-base.executeWorkflowTrigger',
  typeVersion: 1.3,
  position: [0, 200],
  parameters: { inputSource: 'passthrough' },
});
const callHarness = (name, position, id, harnessName) => ({
  name,
  type: 'n8n-nodes-base.executeWorkflow',
  typeVersion: 1.4,
  position,
  parameters: { source: 'database', workflowId: workflowRef(id, harnessName), mode: 'once', options: { waitForSubWorkflow: true } },
  onError: 'continueRegularOutput',
});

const callWf00Node = (name, position, values, extra = {}, mode = 'once') => ({
  name,
  type: 'n8n-nodes-base.executeWorkflow',
  typeVersion: 1.4,
  position,
  parameters: {
    source: 'database',
    workflowId: workflowRef(IDS.WF00, NAMES.WF00),
    workflowInputs: callWf00(values),
    mode,
    options: { waitForSubWorkflow: true },
  },
  ...extra,
});

export const testWf00 = workflow({
  id: IDS.TEST_WF00,
  name: NAMES.TEST_WF00,
  description: 'Runs 33 requests against WF-00 using test_ tables only, checks every response, and drops the test tables.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    codeNode('Build Test Cases', `${SRC}/wf00-build-cases.js`, [240, 0]),
    // mode "each": one WF-00 call per test case, in order; errors become items.
    callWf00Node(
      'Run WF-00 Request',
      [480, 0],
      {
        action: '={{ $json.action }}',
        table: '={{ $json.table }}',
        payload: '={{ $json.payload }}',
        filter: '={{ $json.filter }}',
        options: '={{ $json.options }}',
      },
      { onError: 'continueRegularOutput' },
      'each',
    ),
    codeNode('Check Results', `${SRC}/wf00-check-results.js`, [720, 0]),
  ],
  edges: [
    ['Start Tests', 'Build Test Cases'],
    ['Receive Runner Call', 'Build Test Cases'],
    ['Build Test Cases', 'Run WF-00 Request'],
    ['Run WF-00 Request', 'Check Results'],
  ],
});

export const testWf99Child = workflow({
  id: IDS.TEST_WF99_CHILD,
  name: NAMES.TEST_WF99_CHILD,
  description: 'Always fails with fake secrets in its error message. Its error workflow is WF-99.',
  nodes: [
    {
      name: 'Receive Test Call',
      type: 'n8n-nodes-base.executeWorkflowTrigger',
      typeVersion: 1.3,
      position: [0, 0],
      parameters: { inputSource: 'passthrough' },
    },
    withFakes(codeNode('Throw Simulated Error', `${SRC}/wf99-throw-simulated-error.js`, [240, 0])),
  ],
  edges: [['Receive Test Call', 'Throw Simulated Error']],
  settings: { errorWorkflow: IDS.WF99 },
});

const T = "={{ { table_prefix: 'test_' } }}";

export const testWf99 = workflow({
  id: IDS.TEST_WF99,
  name: NAMES.TEST_WF99,
  description: 'Creates test_ tables, runs a child workflow that fails, waits for WF-99, checks the redacted error_log row, then drops the test tables.',
  nodes: [
    manualTrigger('Start Test'),
    runnerTrigger(),
    callWf00Node('Create Test Tables', [240, 0], { action: 'bootstrap', options: T }),
    {
      name: 'Run Failing Child',
      type: 'n8n-nodes-base.executeWorkflow',
      typeVersion: 1.4,
      position: [480, 0],
      parameters: {
        source: 'database',
        workflowId: workflowRef(IDS.TEST_WF99_CHILD, NAMES.TEST_WF99_CHILD),
        mode: 'once',
        options: { waitForSubWorkflow: true },
      },
      onError: 'continueRegularOutput',
    },
    {
      name: 'Wait For Error Handler',
      type: 'n8n-nodes-base.wait',
      typeVersion: 1.2,
      position: [720, 0],
      parameters: { resume: 'timeInterval', amount: 10, unit: 'seconds' },
    },
    callWf00Node('Read Logged Error', [960, 0], {
      action: 'list',
      table: 'error_log',
      filter: "={{ { workflow: 'TEST | WF-99 Failing Child' } }}",
      options: "={{ { table_prefix: 'test_', limit: 10 } }}",
    }, { onError: 'continueRegularOutput' }),
    withFakes(codeNode('Check Redaction', `${SRC}/wf99-check-redaction.js`, [1200, 0])),
    callWf00Node('Drop Test Tables', [1440, 0], { action: 'drop_test_tables', options: T }, { onError: 'continueRegularOutput' }),
    codeNode('Report Result', `${SRC}/wf99-report-result.js`, [1680, 0]),
  ],
  edges: [
    ['Start Test', 'Create Test Tables'],
    ['Receive Runner Call', 'Create Test Tables'],
    ['Create Test Tables', 'Run Failing Child'],
    ['Run Failing Child', 'Wait For Error Handler'],
    ['Wait For Error Handler', 'Read Logged Error'],
    ['Read Logged Error', 'Check Redaction'],
    ['Check Redaction', 'Drop Test Tables'],
    ['Drop Test Tables', 'Report Result'],
  ],
});

const T01 = "={{ { table_prefix: 'test_' } }}";
const listTest = (name, position, table, filter) =>
  callWf00Node(name, position, { action: 'list', table, filter, options: "={{ { table_prefix: 'test_', limit: 1000 } }}" }, { onError: 'continueRegularOutput' });

export const testWf01 = workflow({
  id: IDS.TEST_WF01,
  name: NAMES.TEST_WF01,
  description: 'Runs WF-01 eight times (create, duplicate, five invalid configs, a second campaign) on test_ tables, checks responses, stored rows, execution log and WF-99 error log, then drops the test tables.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    callWf00Node('Drop Old Test Tables', [240, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('Build Test Cases', `${SRC}/wf01-build-cases.js`, [480, 0]),
    {
      name: 'Run WF-01',
      type: 'n8n-nodes-base.executeWorkflow',
      typeVersion: 1.4,
      position: [720, 0],
      parameters: {
        source: 'database',
        workflowId: workflowRef(IDS.WF01, NAMES.WF01),
        workflowInputs: workflowInputs([
          { name: 'start_date', type: 'string', value: '={{ $json.start_date }}' },
          { name: 'campaign_name', type: 'string', value: '={{ $json.campaign_name }}' },
          { name: 'table_prefix', type: 'string', value: '={{ $json.table_prefix }}' },
          { name: 'overrides', type: 'any', value: '={{ $json.overrides }}' },
        ]),
        mode: 'each',
        options: { waitForSubWorkflow: true },
      },
      onError: 'continueRegularOutput',
    },
    {
      name: 'Wait For Error Handler',
      type: 'n8n-nodes-base.wait',
      typeVersion: 1.2,
      position: [960, 0],
      executeOnce: true,
      parameters: { resume: 'timeInterval', amount: 15, unit: 'seconds' },
    },
    { ...listTest('Read Campaigns', [1200, 0], 'campaigns'), executeOnce: true },
    { ...listTest('Read Brand Settings', [1440, 0], 'brand_settings'), executeOnce: true },
    { ...listTest('Read Execution Log', [1680, 0], 'execution_log', "={{ { workflow: 'WF-01 | Campaign Initialization' } }}"), executeOnce: true },
    { ...listTest('Read Error Log', [1920, 0], 'error_log', "={{ { workflow: 'WF-01 | Campaign Initialization' } }}"), executeOnce: true },
    codeNode('Check Results', `${SRC}/wf01-check-results.js`, [2160, 0]),
    callWf00Node('Drop Test Tables', [2400, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('Report Result', `${SRC}/wf01-report-result.js`, [2640, 0]),
  ],
  edges: [
    ['Start Tests', 'Drop Old Test Tables'],
    ['Receive Runner Call', 'Drop Old Test Tables'],
    ['Drop Old Test Tables', 'Build Test Cases'],
    ['Build Test Cases', 'Run WF-01'],
    ['Run WF-01', 'Wait For Error Handler'],
    ['Wait For Error Handler', 'Read Campaigns'],
    ['Read Campaigns', 'Read Brand Settings'],
    ['Read Brand Settings', 'Read Execution Log'],
    ['Read Execution Log', 'Read Error Log'],
    ['Read Error Log', 'Check Results'],
    ['Check Results', 'Drop Test Tables'],
    ['Drop Test Tables', 'Report Result'],
  ],
});

const callWf01 = (name, position, campaignName) => ({
  name,
  type: 'n8n-nodes-base.executeWorkflow',
  typeVersion: 1.4,
  position,
  executeOnce: true,
  parameters: {
    source: 'database',
    workflowId: workflowRef(IDS.WF01, NAMES.WF01),
    workflowInputs: workflowInputs([
      { name: 'start_date', type: 'string', value: '2099-12-15' },
      { name: 'campaign_name', type: 'string', value: campaignName ? campaignName : '={{ null }}' },
      { name: 'table_prefix', type: 'string', value: 'test_' },
      { name: 'overrides', type: 'any', value: '={{ null }}' },
    ]),
    mode: 'once',
    options: { waitForSubWorkflow: true },
  },
});

export const testWf02 = workflow({
  id: IDS.TEST_WF02,
  name: NAMES.TEST_WF02,
  description: 'Creates two test campaigns with WF-01, runs WF-02 six times (template strategy, re-run, AI on without credential, three rejected requests), checks responses and stored rows, then drops the test tables.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    callWf00Node('Drop Old Test Tables', [240, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    callWf01('Create Campaign A', [480, 0], null),
    callWf01('Create Campaign B', [720, 0], 'Second automated test pilot'),
    codeNode('Build Test Cases', `${SRC}/wf02-build-cases.js`, [960, 0]),
    {
      name: 'Run WF-02',
      type: 'n8n-nodes-base.executeWorkflow',
      typeVersion: 1.4,
      position: [1200, 0],
      parameters: {
        source: 'database',
        workflowId: workflowRef(IDS.WF02, NAMES.WF02),
        workflowInputs: workflowInputs([
          { name: 'campaign_id', type: 'string', value: '={{ $json.campaign_id }}' },
          { name: 'table_prefix', type: 'string', value: '={{ $json.table_prefix }}' },
          { name: 'ai_override', type: 'any', value: '={{ $json.ai_override }}' },
        ]),
        mode: 'each',
        options: { waitForSubWorkflow: true },
      },
      onError: 'continueRegularOutput',
    },
    { name: 'Wait For Error Handler', type: 'n8n-nodes-base.wait', typeVersion: 1.2, position: [1440, 0], executeOnce: true, parameters: { resume: 'timeInterval', amount: 15, unit: 'seconds' } },
    { ...listTest('Read Personas', [1680, 0], 'audience_personas'), executeOnce: true },
    { ...listTest('Read Calendar', [1920, 0], 'content_calendar'), executeOnce: true },
    { ...listTest('Read Campaigns', [2160, 0], 'campaigns'), executeOnce: true },
    { ...listTest('Read Brand Settings', [2400, 0], 'brand_settings'), executeOnce: true },
    { ...listTest('Read Execution Log', [2640, 0], 'execution_log'), executeOnce: true },
    { ...listTest('Read Error Log', [2880, 0], 'error_log'), executeOnce: true },
    codeNode('Check Results', `${SRC}/wf02-check-results.js`, [3120, 0]),
    callWf00Node('Drop Test Tables', [3360, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('Report Result', `${SRC}/wf02-report-result.js`, [3600, 0]),
  ],
  edges: [
    ['Start Tests', 'Drop Old Test Tables'],
    ['Receive Runner Call', 'Drop Old Test Tables'],
    ['Drop Old Test Tables', 'Create Campaign A'],
    ['Create Campaign A', 'Create Campaign B'],
    ['Create Campaign B', 'Build Test Cases'],
    ['Build Test Cases', 'Run WF-02'],
    ['Run WF-02', 'Wait For Error Handler'],
    ['Wait For Error Handler', 'Read Personas'],
    ['Read Personas', 'Read Calendar'],
    ['Read Calendar', 'Read Campaigns'],
    ['Read Campaigns', 'Read Brand Settings'],
    ['Read Brand Settings', 'Read Execution Log'],
    ['Read Execution Log', 'Read Error Log'],
    ['Read Error Log', 'Check Results'],
    ['Check Results', 'Drop Test Tables'],
    ['Drop Test Tables', 'Report Result'],
  ],
});

// ---- WF-03: the real workflow, plus a copy whose Gemini call goes to a mock in this n8n.
export const MOCK_PATH = 'insta-mock-gemini-7b1f4c52-3f0e-4a53-9d0c-6a1c2f7e9b34';
const LOCAL_ONLY = { ipWhitelist: '127.0.0.1,::1' };

export const testMockServer = workflow({
  id: IDS.TEST_MOCK_SERVER,
  name: NAMES.TEST_MOCK_SERVER,
  description: 'Gemini-shaped test replies (valid, rule-breaking, 429). Accepts calls from inside the n8n container only; published only while tests run.',
  nodes: [
    {
      name: 'Receive Gemini Call',
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2.3,
      position: [0, 0],
      webhookId: '7b1f4c52-3f0e-4a53-9d0c-6a1c2f7e9b34',
      parameters: { httpMethod: 'POST', path: MOCK_PATH, authentication: 'none', responseMode: 'responseNode', options: LOCAL_ONLY },
    },
    injectShared(codeNode('Build Mock Reply', `${SRC}/mock-gemini-reply.js`, [240, 0]), { SHARED_CONTENT_TEMPLATES: 'workflows/src/_shared/content-templates.js' }),
    {
      name: 'Send Mock Reply',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1.5,
      position: [480, 0],
      parameters: { respondWith: 'json', responseBody: '={{ JSON.stringify($json.reply) }}', options: { responseCode: '={{ $json.code }}' } },
    },
  ],
  edges: [
    ['Receive Gemini Call', 'Build Mock Reply'],
    ['Build Mock Reply', 'Send Mock Reply'],
  ],
});

export const testWf03Mocked = makeWf03({
  id: IDS.TEST_WF03_MOCKED,
  name: NAMES.TEST_WF03_MOCKED,
  description: 'Generated copy of WF-03; only the Gemini URL and authentication differ (mock server, no credential).',
  gemini: { url: `http://127.0.0.1:5678/webhook/${MOCK_PATH}`, authentication: 'none', genericAuthType: undefined },
});

const callChild = (name, position, key, fields, extra = {}, mode = 'each') => ({
  name,
  type: 'n8n-nodes-base.executeWorkflow',
  typeVersion: 1.4,
  position,
  parameters: { source: 'database', workflowId: workflowRef(IDS[key], NAMES[key]), workflowInputs: workflowInputs(fields), mode, options: { waitForSubWorkflow: true } },
  ...extra,
});
const contentRun = (id, ai) => [
  { name: 'campaign_id', type: 'string', value: id },
  { name: 'table_prefix', type: 'string', value: 'test_' },
  { name: 'ai_override', type: 'any', value: ai },
];

export const testWf03 = workflow({
  id: IDS.TEST_WF03,
  name: NAMES.TEST_WF03,
  description: 'Creates four campaigns (WF-01) and three plans (WF-02), runs WF-03 seven times and its mock-Gemini copy once, checks responses and stored rows, then drops the test tables.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    callWf00Node('Drop Old Test Tables', [240, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('List Campaigns', `${SRC}/wf03-campaigns.js`, [480, 0]),
    callChild('Create Campaigns', [720, 0], 'WF01', [
      { name: 'start_date', type: 'string', value: '2099-12-15' },
      { name: 'campaign_name', type: 'string', value: '={{ $json.campaign_name }}' },
      { name: 'table_prefix', type: 'string', value: 'test_' },
      { name: 'overrides', type: 'any', value: '={{ null }}' },
    ]),
    codeNode('Choose Campaigns To Plan', `${SRC}/wf03-to-plan.js`, [960, 0]),
    callChild('Plan Campaigns', [1200, 0], 'WF02', contentRun('={{ $json.campaign_id }}', '={{ { enabled: false } }}')),
    codeNode('Build Test Cases', `${SRC}/wf03-build-cases.js`, [1440, 0]),
    callChild('Run WF-03', [1680, 0], 'WF03', contentRun('={{ $json.campaign_id }}', '={{ $json.ai_override }}'), { onError: 'continueRegularOutput' }),
    {
      ...callWf00Node('Skip Slots For Mock Run', [1920, 0], {
        action: 'update',
        table: 'content_calendar',
        payload: "={{ { status: 'skipped' } }}",
        filter: "={{ ['D2-01', 'D3-01', 'D4-01', 'D5-01', 'D5-02'].map(d => ({ column: 'calendar_id', value: 'CAL-' + $('Create Campaigns').all()[2].json.campaign_id + '-' + d })) }}",
        options: "={{ { table_prefix: 'test_', match: 'any' } }}",
      }),
      executeOnce: true,
    },
    codeNode('Start Mock Run', `${SRC}/wf03-start-mock-run.js`, [2160, 0]),
    callChild('Run WF-03 With Mock Gemini', [2400, 0], 'TEST_WF03_MOCKED', contentRun('={{ $json.campaign_id }}', '={{ { enabled: true } }}'), { onError: 'continueRegularOutput' }, 'once'),
    codeNode('Stop Mock Run', `${SRC}/wf03-stop-mock-run.js`, [2640, 0]),
    listTest('Read Content', [2880, 0], 'generated_content'),
    listTest('Read Calendar', [3120, 0], 'content_calendar'),
    listTest('Read Campaigns', [3360, 0], 'campaigns'),
    listTest('Read Execution Log', [3600, 0], 'execution_log'),
    listTest('Read Error Log', [3840, 0], 'error_log'),
    injectShared(codeNode('Check Results', `${SRC}/wf03-check-results.js`, [4080, 0]), {
      SHARED_STRATEGY_RULES: 'workflows/src/_shared/strategy-rules.js',
      SHARED_CONTENT_RULES: 'workflows/src/_shared/content-rules.js',
    }),
    callWf00Node('Drop Test Tables', [4320, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('Report Result', `${SRC}/wf03-report-result.js`, [4560, 0]),
  ],
  edges: [
    ['Start Tests', 'Drop Old Test Tables'],
    ['Receive Runner Call', 'Drop Old Test Tables'],
    ...['Drop Old Test Tables', 'List Campaigns', 'Create Campaigns', 'Choose Campaigns To Plan', 'Plan Campaigns', 'Build Test Cases', 'Run WF-03', 'Skip Slots For Mock Run', 'Start Mock Run', 'Run WF-03 With Mock Gemini', 'Stop Mock Run', 'Read Content', 'Read Calendar', 'Read Campaigns', 'Read Execution Log', 'Read Error Log', 'Check Results', 'Drop Test Tables', 'Report Result'].flatMap((n, i, all) => (i ? [[all[i - 1], n]] : [])),
  ],
});

// ---- WF-04 in two parts: scripts/test-workflows.sh runs the real host renderer between them.
const creativeRun = [
  { name: 'campaign_id', type: 'string', value: '={{ $json.campaign_id }}' },
  { name: 'table_prefix', type: 'string', value: 'test_' },
];
const chain = (names) => names.flatMap((n, i) => (i ? [[names[i - 1], n]] : []));

export const testWf04Build = workflow({
  id: IDS.TEST_WF04_BUILD,
  name: NAMES.TEST_WF04_BUILD,
  description: 'Creates two test campaigns (A with content, B without), runs WF-04 five times and checks the responses and rows. Leaves the test tables for part 2.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    callWf00Node('Drop Old Test Tables', [240, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('List Campaigns', `${SRC}/wf04-campaigns.js`, [480, 0]),
    callChild('Create Campaigns', [720, 0], 'WF01', [
      { name: 'start_date', type: 'string', value: '2099-12-15' },
      { name: 'campaign_name', type: 'string', value: '={{ $json.campaign_name }}' },
      { name: 'table_prefix', type: 'string', value: 'test_' },
      { name: 'overrides', type: 'any', value: '={{ null }}' },
    ]),
    { ...callChild('Plan Campaign A', [960, 0], 'WF02', contentRun('={{ $json.campaign_id }}', '={{ { enabled: false } }}'), {}, 'once'), executeOnce: true },
    callChild('Write Content For A', [1200, 0], 'WF03', contentRun('={{ $json.campaign_id }}', '={{ { enabled: false } }}'), {}, 'once'),
    codeNode('Build Test Cases', `${SRC}/wf04-build-cases.js`, [1440, 0]),
    callChild('Run WF-04', [1680, 0], 'WF04', creativeRun, { onError: 'continueRegularOutput' }),
    { ...listTest('Read Assets', [1920, 0], 'creative_assets'), executeOnce: true },
    listTest('Read Campaigns', [2160, 0], 'campaigns'),
    codeNode('Check Results', `${SRC}/wf04-check-build.js`, [2400, 0]),
  ],
  edges: [
    ['Receive Runner Call', 'Drop Old Test Tables'],
    ...chain(['Start Tests', 'Drop Old Test Tables', 'List Campaigns', 'Create Campaigns', 'Plan Campaign A', 'Write Content For A', 'Build Test Cases', 'Run WF-04', 'Read Assets', 'Read Campaigns', 'Check Results']),
  ],
});

export const testWf04Sync = workflow({
  id: IDS.TEST_WF04_SYNC,
  name: NAMES.TEST_WF04_SYNC,
  description: 'After the host renderer made the PNGs: runs WF-04 twice (record renders, nothing left to do), checks rows, statuses and logs, and drops the test tables.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    listTest('Read Assets Before', [240, 0], 'creative_assets'),
    codeNode('Repeat Campaign A', `${SRC}/wf04-repeat-campaign.js`, [480, 0]),
    callChild('Run WF-04', [720, 0], 'WF04', creativeRun, { onError: 'continueRegularOutput' }),
    { ...listTest('Read Assets', [960, 0], 'creative_assets'), executeOnce: true },
    listTest('Read Campaigns', [1200, 0], 'campaigns'),
    listTest('Read Calendar', [1440, 0], 'content_calendar'),
    listTest('Read Execution Log', [1680, 0], 'execution_log'),
    listTest('Read Error Log', [1920, 0], 'error_log'),
    codeNode('Check Results', `${SRC}/wf04-check-rendered.js`, [2160, 0]),
    callWf00Node('Drop Test Tables', [2400, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('Report Result', `${SRC}/wf04-report-result.js`, [2640, 0]),
  ],
  edges: [
    ['Receive Runner Call', 'Read Assets Before'],
    ...chain(['Start Tests', 'Read Assets Before', 'Repeat Campaign A', 'Run WF-04', 'Read Assets', 'Read Campaigns', 'Read Calendar', 'Read Execution Log', 'Read Error Log', 'Check Results', 'Drop Test Tables', 'Report Result']),
  ],
});

// ---- WF-05 in two parts, with the real host renderer between them.
const reviewRun = REVIEW_INPUTS.map((f) => ({ ...f, value: `={{ $json.${f.name} ?? null }}` }));

export const testWf05Build = workflow({
  id: IDS.TEST_WF05_BUILD,
  name: NAMES.TEST_WF05_BUILD,
  description: 'Creates a test campaign with content and creatives that are not rendered yet, and checks that WF-05 blocks approval and packaging. Leaves the test tables for part 2.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    callWf00Node('Drop Old Test Tables', [240, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    callWf01('Create Campaign', [480, 0], 'Automated approval test'),
    callChild('Plan Campaign', [720, 0], 'WF02', contentRun('={{ $json.campaign_id }}', '={{ { enabled: false } }}'), {}, 'once'),
    callChild('Write Content', [960, 0], 'WF03', contentRun('={{ $json.campaign_id }}', '={{ { enabled: false } }}'), {}, 'once'),
    callChild('Build Creatives', [1200, 0], 'WF04', creativeRun, {}, 'once'),
    codeNode('Build Test Cases', `${SRC}/wf05-cases-not-rendered.js`, [1440, 0]),
    callChild('Run WF-05', [1680, 0], 'WF05', reviewRun, { onError: 'continueRegularOutput' }),
    { ...listTest('Read Publishing Logs', [1920, 0], 'publishing_logs'), executeOnce: true },
    codeNode('Check Results', `${SRC}/wf05-check-not-rendered.js`, [2160, 0]),
  ],
  edges: [
    ['Receive Runner Call', 'Drop Old Test Tables'],
    ...chain(['Start Tests', 'Drop Old Test Tables', 'Create Campaign', 'Plan Campaign', 'Write Content', 'Build Creatives', 'Build Test Cases', 'Run WF-05', 'Read Publishing Logs', 'Check Results']),
  ],
});

export const testWf05Review = workflow({
  id: IDS.TEST_WF05_REVIEW,
  name: NAMES.TEST_WF05_REVIEW,
  description: 'After rendering: runs every WF-05 action and every blocked case in order, checks publishing logs, statuses and error log, and drops the test tables. The package file is checked on the host.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    listTest('Find Test Campaign', [240, 0], 'campaigns'),
    codeNode('Use Test Campaign', `${SRC}/wf05-use-campaign.js`, [480, 0]),
    callChild('Record Renders', [720, 0], 'WF04', creativeRun, {}, 'once'),
    codeNode('Build Test Cases', `${SRC}/wf05-cases-rendered.js`, [960, 0]),
    callChild('Run WF-05', [1200, 0], 'WF05', reviewRun, { onError: 'continueRegularOutput' }),
    {
      ...callWf00Node('Unrender One Approved Image', [1440, 0], {
        action: 'update',
        table: 'creative_assets',
        payload: "={{ { render_status: 'ready_to_render', png_path: null, png_sha256: null } }}",
        filter: "={{ { asset_id: 'AST-CNT-CAL-' + $('Use Test Campaign').first().json.campaign_id + '-D2-02-v1-reel-01' } }}",
        options: T01,
      }),
      executeOnce: true,
    },
    codeNode('Repeat Packaging', `${SRC}/wf05-case-unrendered.js`, [1680, 0]),
    callChild('Run WF-05 With Unrendered Image', [1920, 0], 'WF05', reviewRun, { onError: 'continueRegularOutput' }, 'once'),
    listTest('Read Publishing Logs', [2160, 0], 'publishing_logs'),
    listTest('Read Content', [2400, 0], 'generated_content'),
    listTest('Read Calendar', [2640, 0], 'content_calendar'),
    listTest('Read Execution Log', [2880, 0], 'execution_log'),
    listTest('Read Error Log', [3120, 0], 'error_log'),
    codeNode('Check Results', `${SRC}/wf05-check-rendered.js`, [3360, 0]),
    callWf00Node('Drop Test Tables', [3600, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('Report Result', `${SRC}/wf05-report-result.js`, [3840, 0]),
  ],
  edges: [
    ['Receive Runner Call', 'Find Test Campaign'],
    ...chain(['Start Tests', 'Find Test Campaign', 'Use Test Campaign', 'Record Renders', 'Build Test Cases', 'Run WF-05', 'Unrender One Approved Image', 'Repeat Packaging', 'Run WF-05 With Unrendered Image', 'Read Publishing Logs', 'Read Content', 'Read Calendar', 'Read Execution Log', 'Read Error Log', 'Check Results', 'Drop Test Tables', 'Report Result']),
  ],
});

// ---- WF-06: fictional exports from tests/fixtures/ads, copied to _test-imports/ by the test script.
export const testWf06 = workflow({
  id: IDS.TEST_WF06,
  name: NAMES.TEST_WF06,
  description: 'Imports fictional Ads Manager exports into test_ tables: first import, same file again, later correction, and refused files. Drops the test tables.',
  nodes: [
    manualTrigger('Start Tests'),
    runnerTrigger(),
    callWf00Node('Drop Old Test Tables', [240, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    callWf01('Create Campaign', [480, 0], 'Automated ad results test'),
    callChild('Plan Campaign', [720, 0], 'WF02', contentRun('={{ $json.campaign_id }}', '={{ { enabled: false } }}'), {}, 'once'),
    callChild('Write Content', [960, 0], 'WF03', contentRun('={{ $json.campaign_id }}', '={{ { enabled: false } }}'), {}, 'once'),
    callWf00Node('Set Creatives Ready', [1200, 0], { action: 'update', table: 'campaigns', payload: "={{ { status: 'creatives_ready' } }}", filter: "={{ { campaign_id: $('Create Campaign').first().json.campaign_id } }}", options: T01 }),
    codeNode('Build Test Cases', `${SRC}/wf06-build-cases.js`, [1440, 0]),
    callChild('Run WF-06', [1680, 0], 'WF06', IMPORT_INPUTS.map((f) => ({ ...f, value: `={{ $json.${f.name} ?? null }}` })), { onError: 'continueRegularOutput' }),
    { ...listTest('Read Results', [1920, 0], 'ad_analytics'), executeOnce: true },
    listTest('Read Campaigns', [2160, 0], 'campaigns'),
    listTest('Read Execution Log', [2400, 0], 'execution_log'),
    listTest('Read Error Log', [2640, 0], 'error_log'),
    codeNode('Check Results', `${SRC}/wf06-check-results.js`, [2880, 0]),
    callWf00Node('Drop Test Tables', [3120, 0], { action: 'drop_test_tables', options: T01 }, { onError: 'continueRegularOutput' }),
    codeNode('Report Result', `${SRC}/wf06-report-result.js`, [3360, 0]),
  ],
  edges: [
    ['Receive Runner Call', 'Drop Old Test Tables'],
    ...chain(['Start Tests', 'Drop Old Test Tables', 'Create Campaign', 'Plan Campaign', 'Write Content', 'Set Creatives Ready', 'Build Test Cases', 'Run WF-06', 'Read Results', 'Read Campaigns', 'Read Execution Log', 'Read Error Log', 'Check Results', 'Drop Test Tables', 'Report Result']),
  ],
});

// Webhook entry point for scripts/test-workflows.sh. Accepts requests from inside the
// n8n container only (IP allow-list 127.0.0.1/::1; n8n itself listens on 127.0.0.1).
// It is published only while the tests run, then unpublished again.
export const RUNNER_PATH = 'insta-tests-e2c49bf9-e88e-4328-9d2f-bb5245318d15';
export const testRunner = workflow({
  id: IDS.TEST_RUNNER,
  name: NAMES.TEST_RUNNER,
  description: 'Starts the TEST harnesses inside the n8n server. POST {"suite":"ping"|"wf00"|"wf99"|"wf01"|"wf02"|"wf03"|"wf04-build"|"wf04-rendered"|"wf05-build"|"wf05-rendered"|"wf06"}. Localhost only; published only during npm run test:workflows.',
  nodes: [
    {
      name: 'Receive Test Request',
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2.3,
      position: [0, 0],
      webhookId: 'e2c49bf9-e88e-4328-9d2f-bb5245318d15',
      parameters: {
        httpMethod: 'POST',
        path: RUNNER_PATH,
        authentication: 'none',
        responseMode: 'lastNode',
        responseData: 'firstEntryJson',
        options: { ipWhitelist: '127.0.0.1,::1' },
      },
    },
    {
      name: 'Choose Suite',
      type: 'n8n-nodes-base.switch',
      typeVersion: 3.5,
      position: [240, 0],
      parameters: switchRules('={{ $json.body.suite }}', ['ping', 'wf00', 'wf99', 'wf01', 'wf02', 'wf03', 'wf04-build', 'wf04-rendered', 'wf05-build', 'wf05-rendered', 'wf06']),
    },
    codeNode('Answer Ping', `${SRC}/runner-answer-ping.js`, [480, -200]),
    callHarness('Run WF-00 Suite', [480, 0], IDS.TEST_WF00, NAMES.TEST_WF00),
    callHarness('Run WF-99 Suite', [480, 200], IDS.TEST_WF99, NAMES.TEST_WF99),
    callHarness('Run WF-01 Suite', [480, 400], IDS.TEST_WF01, NAMES.TEST_WF01),
    callHarness('Run WF-02 Suite', [480, 600], IDS.TEST_WF02, NAMES.TEST_WF02),
    callHarness('Run WF-03 Suite', [480, 800], IDS.TEST_WF03, NAMES.TEST_WF03),
    callHarness('Run WF-04 Suite, Part 1', [480, 1000], IDS.TEST_WF04_BUILD, NAMES.TEST_WF04_BUILD),
    callHarness('Run WF-04 Suite, Part 2', [480, 1200], IDS.TEST_WF04_SYNC, NAMES.TEST_WF04_SYNC),
    callHarness('Run WF-05 Suite, Part 1', [480, 1400], IDS.TEST_WF05_BUILD, NAMES.TEST_WF05_BUILD),
    callHarness('Run WF-05 Suite, Part 2', [480, 1600], IDS.TEST_WF05_REVIEW, NAMES.TEST_WF05_REVIEW),
    callHarness('Run WF-06 Suite', [480, 1800], IDS.TEST_WF06, NAMES.TEST_WF06),
  ],
  edges: [
    ['Receive Test Request', 'Choose Suite'],
    ['Choose Suite', 'Answer Ping', 0],
    ['Choose Suite', 'Run WF-00 Suite', 1],
    ['Choose Suite', 'Run WF-99 Suite', 2],
    ['Choose Suite', 'Run WF-01 Suite', 3],
    ['Choose Suite', 'Run WF-02 Suite', 4],
    ['Choose Suite', 'Run WF-03 Suite', 5],
    ['Choose Suite', 'Run WF-04 Suite, Part 1', 6],
    ['Choose Suite', 'Run WF-04 Suite, Part 2', 7],
    ['Choose Suite', 'Run WF-05 Suite, Part 1', 8],
    ['Choose Suite', 'Run WF-05 Suite, Part 2', 9],
    ['Choose Suite', 'Run WF-06 Suite', 10],
  ],
});
