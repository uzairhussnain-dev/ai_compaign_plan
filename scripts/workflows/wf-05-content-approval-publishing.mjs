// WF-05 | Content Approval and Publishing
// Input { campaign_id?, table_prefix?, action?, post_ids?, approval_notes?, test_override? }.
// Actions: list_pending (default, read-only), approve, reject, prepare_package, mark_published.
// You decide about named posts; approved posts go into one publishing package that you post by
// hand in Meta Business Suite. This workflow never calls Meta and never publishes anything.
import { IDS, NAMES, codeNode, condition, executeWf00, filterValue, injectShared, OP, workflow } from './lib.mjs';

const SRC = 'workflows/src/wf-05';
const FILES = '/home/node/.n8n-files';
const RUN = "$('Prepare Review Run').first().json";
const CC = "$('Check Campaign').first().json";
const REVIEW = "$('Review Posts').first().json";
const OPTS = `={{ { table_prefix: ${RUN}.table_prefix } }}`;
const LIST = `={{ { table_prefix: ${RUN}.table_prefix, limit: 1000 } }}`;
const ANY = (extra = '') => `={{ { table_prefix: ${RUN}.table_prefix, match: 'any'${extra} } }}`;
const BY_CAMPAIGN = `={{ { campaign_id: ${CC}.campaign.campaign_id } }}`;
export const REVIEW_INPUTS = ['campaign_id', 'table_prefix', 'action', 'post_ids', 'approval_notes', 'test_override'].map((name) => ({ name, type: ['post_ids', 'test_override'].includes(name) ? 'any' : 'string' }));

const ifTrue = (name, leftValue, position) => ({
  name,
  type: 'n8n-nodes-base.if',
  typeVersion: 2.4,
  position,
  parameters: { conditions: filterValue([condition(name.toLowerCase().replace(/[^a-z]+/g, '-'), leftValue, OP.isTrue)]), looseTypeValidation: false, options: {} },
});
const stop = (name, position, what) => ({
  name,
  type: 'n8n-nodes-base.stopAndError',
  typeVersion: 1,
  position,
  parameters: { errorType: 'errorMessage', errorMessage: `={{ ($json.table_prefix === 'test_' ? '[table_prefix:test_] ' : '') + 'WF-05 ${what}: ' + $json.errors.join('; ') }}` },
});
const list = (name, position, table) => executeWf00(name, position, { action: 'list', table, filter: BY_CAMPAIGN, options: LIST });

const nodes = [
  { name: 'Start Manually', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [-240, 0], parameters: {} },
  {
    // Edit this JSON in the n8n editor, then click "Execute workflow". The default only lists posts.
    name: 'Manual Run Input',
    type: 'n8n-nodes-base.set',
    typeVersion: 3.5,
    position: [0, 0],
    parameters: { mode: 'raw', jsonOutput: JSON.stringify({ campaign_id: null, action: 'list_pending', post_ids: [], approval_notes: null }, null, 2), options: {} },
  },
  {
    name: 'Receive Review Request',
    type: 'n8n-nodes-base.executeWorkflowTrigger',
    typeVersion: 1.3,
    position: [0, 200],
    parameters: { inputSource: 'workflowInputs', workflowInputs: { values: REVIEW_INPUTS } },
  },
  {
    name: 'Read Config Files',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1.1,
    position: [240, 100],
    executeOnce: true,
    parameters: { operation: 'read', fileSelector: `${FILES}/config/{brand,settings}.json`, options: {} },
  },
  { name: 'Parse Config JSON', type: 'n8n-nodes-base.extractFromFile', typeVersion: 1.2, position: [480, 100], parameters: { operation: 'fromJson', binaryPropertyName: 'data', destinationKey: 'data', options: {} } },
  codeNode('Prepare Review Run', `${SRC}/prepare-review-run.js`, [720, 100]),
  ifTrue('Is Request Valid?', '={{ $json.valid }}', [960, 100]),
  stop('Reject Invalid Request', [1200, 300], 'rejected the request'),
  executeWf00('Find Campaign', [1200, 0], { action: 'list', table: 'campaigns', filter: `={{ ${RUN}.campaign_filter }}`, options: ANY(', limit: 1000') }),
  codeNode('Check Campaign', `${SRC}/check-campaign.js`, [1440, 0]),
  ifTrue('Is Campaign Ready?', '={{ $json.ready }}', [1680, 0]),
  stop('Reject Campaign', [1920, 200], 'cannot review this campaign'),
  list('Read Content', [1920, 0], 'generated_content'),
  list('Read Calendar', [2160, 0], 'content_calendar'),
  list('Read Assets', [2400, 0], 'creative_assets'),
  list('Read Publishing Logs', [2640, 0], 'publishing_logs'),
  // The images really on disk, with their SHA-256. None yet is fine: posts are then "not ready".
  {
    name: 'Read PNG Files',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1.1,
    position: [2880, 0],
    executeOnce: true,
    onError: 'continueRegularOutput',
    parameters: { operation: 'read', fileSelector: `=${FILES}/generated/{{ ${CC}.dir }}/png/*.png`, options: {} },
  },
  {
    name: 'Fingerprint PNG Files',
    type: 'n8n-nodes-base.crypto',
    typeVersion: 2,
    position: [3120, 0],
    onError: 'continueRegularOutput',
    parameters: { action: 'hash', binaryData: true, binaryPropertyName: 'data', type: 'SHA256', dataPropertyName: 'sha256', encoding: 'hex' },
  },
  injectShared(codeNode('Review Posts', `${SRC}/review-posts.js`, [3360, 0]), { SHARED_SHA256: 'workflows/src/_shared/sha256.js' }),
  ifTrue('Is Action Allowed?', '={{ $json.allowed }}', [3600, 0]),
  stop('Block Action', [3840, 200], 'blocked the action'),
  ifTrue('Package To Write?', '={{ $json.write_package }}', [3840, 0]),
  {
    name: 'Make Package File',
    type: 'n8n-nodes-base.convertToFile',
    typeVersion: 1.2,
    position: [4080, -150],
    parameters: { operation: 'toText', sourceProperty: 'package_json', binaryPropertyName: 'data', options: { fileName: 'publishing-package.json' } },
  },
  {
    name: 'Write Publishing Package',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1.1,
    position: [4320, -150],
    parameters: { operation: 'write', fileName: `=${FILES}/generated/{{ ${CC}.package_file }}`, dataPropertyName: 'data', options: {} },
  },
  ifTrue('Decisions To Save?', `={{ ${REVIEW}.has_rows }}`, [4560, 0]),
  executeWf00('Save Publishing Logs', [4800, -100], { action: 'upsert', table: 'publishing_logs', payload: `={{ ${REVIEW}.rows }}`, options: OPTS }),
  executeWf00('Update Content Status', [5040, -100], { action: 'update', table: 'generated_content', filter: `={{ ${REVIEW}.content_filter }}`, payload: `={{ { status: ${REVIEW}.content_status } }}`, options: ANY() }),
  executeWf00('Update Calendar Status', [5280, -100], { action: 'update', table: 'content_calendar', filter: `={{ ${REVIEW}.slot_filter }}`, payload: `={{ { status: ${REVIEW}.slot_status } }}`, options: ANY() }),
  codeNode('Build Run Result', `${SRC}/build-run-result.js`, [5520, 0]),
  executeWf00('Log Review Run', [5760, 0], {
    action: 'log',
    payload: `={{ { workflow: $workflow.name, execution_id: String($execution.id), level: $json.warnings.length ? 'warn' : 'info', event: 'review_' + $json.action, entity_id: $json.campaign_id, message: $json.message } }}`,
    options: OPTS,
  }),
  codeNode('Return Run Result', `${SRC}/return-run-result.js`, [6000, 0]),
];

export default workflow({
  id: IDS.WF05,
  name: NAMES.WF05,
  description:
    'Human approval gate: lists posts for review, records approve/reject decisions for named posts, and writes a publishing package of approved posts for manual posting in Meta Business Suite. Never publishes anything itself.',
  nodes,
  edges: [
    ['Start Manually', 'Manual Run Input'],
    ['Manual Run Input', 'Read Config Files'],
    ['Receive Review Request', 'Read Config Files'],
    ['Read Config Files', 'Parse Config JSON'],
    ['Parse Config JSON', 'Prepare Review Run'],
    ['Prepare Review Run', 'Is Request Valid?'],
    ['Is Request Valid?', 'Find Campaign', 0],
    ['Is Request Valid?', 'Reject Invalid Request', 1],
    ['Find Campaign', 'Check Campaign'],
    ['Check Campaign', 'Is Campaign Ready?'],
    ['Is Campaign Ready?', 'Read Content', 0],
    ['Is Campaign Ready?', 'Reject Campaign', 1],
    ['Read Content', 'Read Calendar'],
    ['Read Calendar', 'Read Assets'],
    ['Read Assets', 'Read Publishing Logs'],
    ['Read Publishing Logs', 'Read PNG Files'],
    ['Read PNG Files', 'Fingerprint PNG Files'],
    ['Fingerprint PNG Files', 'Review Posts'],
    ['Review Posts', 'Is Action Allowed?'],
    ['Is Action Allowed?', 'Package To Write?', 0],
    ['Is Action Allowed?', 'Block Action', 1],
    ['Package To Write?', 'Make Package File', 0],
    ['Package To Write?', 'Decisions To Save?', 1],
    ['Make Package File', 'Write Publishing Package'],
    ['Write Publishing Package', 'Decisions To Save?'],
    ['Decisions To Save?', 'Save Publishing Logs', 0],
    ['Decisions To Save?', 'Build Run Result', 1],
    ['Save Publishing Logs', 'Update Content Status'],
    ['Update Content Status', 'Update Calendar Status'],
    ['Update Calendar Status', 'Build Run Result'],
    ['Build Run Result', 'Log Review Run'],
    ['Log Review Run', 'Return Run Result'],
  ],
  settings: { errorWorkflow: IDS.WF99 },
});
