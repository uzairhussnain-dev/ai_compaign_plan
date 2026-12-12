// Test harness workflows (inactive, named "TEST | ..."), run with `n8n execute` by
// scripts/test-workflows.sh. They use test_ tables only and drop them afterwards.
import { IDS, NAMES, callWf00, codeNode, readCode, switchRules, workflow, workflowRef } from './lib.mjs';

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

// Webhook entry point for scripts/test-workflows.sh. Accepts requests from inside the
// n8n container only (IP allow-list 127.0.0.1/::1; n8n itself listens on 127.0.0.1).
// It is published only while the tests run, then unpublished again.
export const RUNNER_PATH = 'insta-tests-e2c49bf9-e88e-4328-9d2f-bb5245318d15';
export const testRunner = workflow({
  id: IDS.TEST_RUNNER,
  name: NAMES.TEST_RUNNER,
  description: 'Starts the TEST harnesses inside the n8n server. POST {"suite":"ping"|"wf00"|"wf99"}. Localhost only; published only during npm run test:workflows.',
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
      parameters: switchRules('={{ $json.body.suite }}', ['ping', 'wf00', 'wf99']),
    },
    codeNode('Answer Ping', `${SRC}/runner-answer-ping.js`, [480, -200]),
    callHarness('Run WF-00 Suite', [480, 0], IDS.TEST_WF00, NAMES.TEST_WF00),
    callHarness('Run WF-99 Suite', [480, 200], IDS.TEST_WF99, NAMES.TEST_WF99),
  ],
  edges: [
    ['Receive Test Request', 'Choose Suite'],
    ['Choose Suite', 'Answer Ping', 0],
    ['Choose Suite', 'Run WF-00 Suite', 1],
    ['Choose Suite', 'Run WF-99 Suite', 2],
  ],
});
