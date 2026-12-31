// Helpers for assembling n8n workflow JSON from readable definitions.
// The JSON in workflows/ is generated from these files by `npm run build:workflows`.
// Code-node JavaScript lives in separate files (workflows/src/, tests/workflows/src/)
// so it can be unit-tested outside n8n.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../lib/project.mjs';

// Fixed workflow IDs (16 alphanumeric characters, the n8n ID format).
// Fixed IDs let workflows reference each other (Execute Workflow, error workflow)
// and make re-imports update the same workflow instead of creating copies.
export const IDS = Object.freeze({
  WF00: 'Wf00DataAccess01',
  WF01: 'Di9njXxf9J5ODYGa', // your original WF-01 workflow, kept
  TEST_WF01: 'WfT01CampaignTst',
  WF02: 'Wf02Strategist01',
  TEST_WF02: 'WfT02StrategyTst',
  WF03: 'Wf03ContentGen01',
  TEST_WF03: 'WfT03ContentTst1',
  TEST_WF03_MOCKED: 'WfT03GeminiMock1',
  TEST_MOCK_SERVER: 'WfT03MockServer1',
  WF04: 'Wf04CreativeGen1',
  TEST_WF04_BUILD: 'WfT04BuildAssets',
  TEST_WF04_SYNC: 'WfT04SyncRenders',
  WF05: 'Wf05ApprovePost1',
  TEST_WF05_BUILD: 'WfT05BuildReview',
  TEST_WF05_REVIEW: 'WfT05ReviewPosts',
  WF06: 'Wf06AdResults001',
  TEST_WF06: 'WfT06AdResultTst',
  WF99: 'Wf99ErrorHandler',
  TEST_WF00: 'WfT00DataTests01',
  TEST_WF99: 'WfT99ErrorTest01',
  TEST_WF99_CHILD: 'WfT99FailChild01',
  TEST_RUNNER: 'WfTLiveRunner001',
});

export const NAMES = Object.freeze({
  WF00: 'WF-00 | Data Access',
  WF01: 'WF-01 | Campaign Initialization',
  TEST_WF01: 'TEST | WF-01 Campaign Initialization Tests',
  WF02: 'WF-02 | AI Marketing Strategist',
  TEST_WF02: 'TEST | WF-02 AI Marketing Strategist Tests',
  WF03: 'WF-03 | AI Content Generator',
  TEST_WF03: 'TEST | WF-03 AI Content Generator Tests',
  TEST_WF03_MOCKED: 'TEST | WF-03 With Mock Gemini',
  TEST_MOCK_SERVER: 'TEST | Mock Gemini Server',
  WF04: 'WF-04 | Creative Generator',
  TEST_WF04_BUILD: 'TEST | WF-04 Creative Generator, Part 1 (Build)',
  TEST_WF04_SYNC: 'TEST | WF-04 Creative Generator, Part 2 (Rendered)',
  WF05: 'WF-05 | Content Approval and Publishing',
  TEST_WF05_BUILD: 'TEST | WF-05 Content Approval, Part 1 (Not Rendered)',
  TEST_WF05_REVIEW: 'TEST | WF-05 Content Approval, Part 2 (Rendered)',
  WF06: 'WF-06 | Ad Performance Monitoring',
  TEST_WF06: 'TEST | WF-06 Ad Performance Monitoring Tests',
  WF99: 'WF-99 | Error Handler',
  TEST_WF00: 'TEST | WF-00 Data Access Tests',
  TEST_WF99: 'TEST | WF-99 Error Handler Test',
  TEST_WF99_CHILD: 'TEST | WF-99 Failing Child',
  TEST_RUNNER: 'TEST | Live Test Runner',
});

// Deterministic UUID derived from workflow id + node name: stable diffs on rebuild.
export function nodeId(workflowId, name) {
  const h = createHash('sha256').update(`${workflowId}:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function readCode(relPath) {
  const text = readFileSync(join(ROOT, relPath), 'utf8');
  return text.replace(/\s+$/, '') + '\n';
}

export function codeNode(name, relPath, position, extra = {}) {
  return {
    name,
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position,
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: readCode(relPath) },
    ...extra,
  };
}

// filter-type condition used by the If (2.4) and Switch (3.5) nodes (filter version 4).
export function condition(id, leftValue, operator, rightValue = '') {
  const c = { id, leftValue, rightValue, operator };
  if (operator.singleValue) c.rightValue = '';
  return c;
}

export function filterValue(conditions, combinator = 'and') {
  return {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 4 },
    conditions,
    combinator,
  };
}

export const OP = Object.freeze({
  stringEquals: { type: 'string', operation: 'equals' },
  isTrue: { type: 'boolean', operation: 'true', singleValue: true },
});

// Switch 3.5 in rules mode, one named output per value of `leftValue`.
export function switchRules(leftValue, values) {
  return {
    mode: 'rules',
    rules: {
      values: values.map((v) => ({
        conditions: filterValue([condition(`route-${v}`, leftValue, OP.stringEquals, v)]),
        renameOutput: true,
        outputKey: v,
      })),
    },
    looseTypeValidation: false,
    options: { fallbackOutput: 'none', ignoreCase: false },
  };
}

export function dataTableByName(expression) {
  return { __rl: true, mode: 'name', value: expression };
}

// Execute Workflow 1.4 input mapping for a child whose trigger declares inputs.
export function workflowInputs(fields) {
  return {
    mappingMode: 'defineBelow',
    value: Object.fromEntries(fields.map((f) => [f.name, f.value])),
    matchingColumns: [],
    schema: fields.map((f) => {
      const s = { id: f.name, displayName: f.name, required: false, defaultMatch: false, display: true, canBeUsedToMatch: true };
      if (f.type && f.type !== 'any') s.type = f.type;
      return s;
    }),
    attemptToConvertTypes: false,
    convertFieldsToString: false,
  };
}

export function workflowRef(id, name) {
  return { __rl: true, mode: 'list', value: id, cachedResultName: name, cachedResultUrl: `/workflow/${id}` };
}

// The WF-00 request contract, shared by every caller.
export const WF00_INPUTS = Object.freeze([
  { name: 'action', type: 'string' },
  { name: 'table', type: 'string' },
  { name: 'payload', type: 'any' },
  { name: 'filter', type: 'any' },
  { name: 'options', type: 'any' },
]);

export function callWf00(values) {
  return workflowInputs(WF00_INPUTS.map((f) => ({ ...f, value: values[f.name] ?? '={{ null }}' })));
}

export const BASE_SETTINGS = Object.freeze({
  executionOrder: 'v1',
  saveDataErrorExecution: 'all',
  saveDataSuccessExecution: 'all',
  saveManualExecutions: true,
  saveExecutionProgress: false,
  callerPolicy: 'workflowsFromSameOwner',
  timezone: 'Asia/Karachi',
});

// Assemble a workflow. `edges` is a list of [from, to] or [from, to, outputIndex].
export function workflow({ id, name, description, nodes, edges, settings = {} }) {
  const names = new Set();
  const fullNodes = nodes.map((n) => {
    if (names.has(n.name)) throw new Error(`${name}: duplicate node name "${n.name}"`);
    names.add(n.name);
    const { name: nodeName, type, typeVersion, position, parameters, ...rest } = n;
    return { parameters, id: nodeId(id, nodeName), name: nodeName, type, typeVersion, position, ...rest };
  });
  const connections = {};
  for (const [from, to, output = 0] of edges) {
    if (!names.has(from) || !names.has(to)) throw new Error(`${name}: edge ${from} -> ${to} names a missing node`);
    connections[from] ??= { main: [] };
    const main = connections[from].main;
    while (main.length <= output) main.push([]);
    main[output].push({ node: to, type: 'main', index: 0 });
  }
  return {
    id,
    name,
    description,
    active: false,
    isArchived: false,
    nodes: fullNodes,
    connections,
    settings: { ...BASE_SETTINGS, ...settings },
    staticData: null,
    pinData: {},
    meta: { templateCredsSetupCompleted: true, generatedBy: 'scripts/build-workflows.mjs' },
    tags: [],
  };
}

// Insert shared Code-node helpers: each "// SHARED_<NAME>" line is replaced by the file's code.
// (A function replacement, so "$&" etc. inside the inserted code stay literal.)
export function injectShared(node, markers) {
  for (const [marker, relPath] of Object.entries(markers)) {
    const line = `// ${marker}\n`;
    if (!node.parameters.jsCode.includes(line)) throw new Error(`${node.name}: marker ${marker} missing`);
    const code = readCode(relPath);
    node.parameters.jsCode = node.parameters.jsCode.replace(line, () => code);
  }
  return node;
}

// Execute Workflow node that calls WF-00 with the shared request contract.
export function executeWf00(name, position, values, extra = {}, mode = 'once') {
  return {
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
  };
}
