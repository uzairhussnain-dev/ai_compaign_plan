// WF-06 | Ad Performance Monitoring
// Imports Ads Manager CSV exports from assets/generated/imports/ into ad_analytics.
// Read-only towards Meta: no API call, and nothing here can change or fund an ad.
import { IDS, NAMES, codeNode, condition, executeWf00, filterValue, injectShared, OP, workflow } from './lib.mjs';

const SRC = 'workflows/src/wf-06';
const FILES = '/home/node/.n8n-files';
const RUN = "$('Prepare Import Run').first().json";
const CC = "$('Check Campaign').first().json";
const PLAN = "$('Plan Import').first().json";
const OPTS = `={{ { table_prefix: ${RUN}.table_prefix } }}`;
const LIST = `={{ { table_prefix: ${RUN}.table_prefix, limit: 1000 } }}`;
const BY_CAMPAIGN = `={{ { campaign_id: ${CC}.campaign.campaign_id } }}`;
export const IMPORT_INPUTS = [
  { name: 'campaign_id', type: 'string' },
  { name: 'table_prefix', type: 'string' },
  { name: 'test_override', type: 'any' },
];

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
  parameters: { errorType: 'errorMessage', errorMessage: `={{ ($json.table_prefix === 'test_' ? '[table_prefix:test_] ' : '') + 'WF-06 ${what}: ' + $json.errors.join('; ') }}` },
});
const read = (name, position, fileSelector, extra = {}) => ({ name, type: 'n8n-nodes-base.readWriteFile', typeVersion: 1.1, position, executeOnce: true, parameters: { operation: 'read', fileSelector, options: {} }, ...extra });
const extract = (name, position, operation, extra = {}) => ({ name, type: 'n8n-nodes-base.extractFromFile', typeVersion: 1.2, position, parameters: { operation, binaryPropertyName: 'data', destinationKey: 'data', options: {} }, ...extra });
const optional = { onError: 'continueRegularOutput' };

const nodes = [
  { name: 'Start Manually', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
  { name: 'Receive Import Request', type: 'n8n-nodes-base.executeWorkflowTrigger', typeVersion: 1.3, position: [0, 200], parameters: { inputSource: 'workflowInputs', workflowInputs: { values: IMPORT_INPUTS } } },
  read('Read Config Files', [240, 100], `${FILES}/config/settings.json`),
  extract('Parse Config JSON', [480, 100], 'fromJson'),
  codeNode('Prepare Import Run', `${SRC}/prepare-import-run.js`, [720, 100]),
  ifTrue('Is Request Valid?', '={{ $json.valid }}', [960, 100]),
  stop('Reject Invalid Request', [1200, 300], 'rejected the request'),
  executeWf00('Find Campaign', [1200, 0], { action: 'list', table: 'campaigns', filter: `={{ ${RUN}.campaign_filter }}`, options: `={{ { table_prefix: ${RUN}.table_prefix, match: 'any', limit: 1000 } }}` }),
  codeNode('Check Campaign', `${SRC}/check-campaign.js`, [1440, 0]),
  ifTrue('Is Campaign Ready?', '={{ $json.ready }}', [1680, 0]),
  stop('Reject Campaign', [1920, 200], 'cannot import results for this campaign'),
  executeWf00('Read Content', [1920, 0], { action: 'list', table: 'generated_content', filter: BY_CAMPAIGN, options: LIST }),
  executeWf00('Read Existing Results', [2160, 0], { action: 'list', table: 'ad_analytics', filter: BY_CAMPAIGN, options: LIST }),
  executeWf00('Read Import History', [2400, 0], { action: 'list', table: 'execution_log', filter: "={{ { event: 'ad_file_imported' } }}", options: LIST }),
  read('Read CSV Files', [2640, 0], `=${FILES}/generated/{{ ${RUN}.folder }}/*.csv`, optional),
  extract('Read CSV Text', [2880, 0], 'text', optional),
  injectShared(codeNode('Plan Import', `${SRC}/plan-import.js`, [3120, 0]), { SHARED_SHA256: 'workflows/src/_shared/sha256.js', SHARED_ADS_CSV: 'workflows/src/_shared/ads-csv.js' }),
  ifTrue('Is Import Allowed?', '={{ $json.allowed }}', [3360, 0]),
  stop('Block Import', [3600, 200], 'imported nothing'),
  ifTrue('Any New Files?', '={{ $json.has_files }}', [3600, 0]),
  ifTrue('Any Rows To Save?', '={{ $json.has_rows }}', [3840, -100]),
  executeWf00('Save Ad Results', [4080, -200], { action: 'upsert', table: 'ad_analytics', payload: `={{ ${PLAN}.rows }}`, options: OPTS }),
  // Written after the results, so a failed run can simply be repeated.
  executeWf00('Remember Imported Files', [4320, -100], { action: 'log', payload: `={{ ${PLAN}.file_logs.map(f => ({ ...f, workflow: $workflow.name, execution_id: String($execution.id), level: 'info' })) }}`, options: OPTS }),
  executeWf00('Update Campaign Status', [4560, -100], {
    action: 'update',
    table: 'campaigns',
    filter: BY_CAMPAIGN,
    payload: `={{ { status: ${PLAN}.new_campaign_status, updated_at: new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00') } }}`,
    options: OPTS,
  }),
  codeNode('Build Run Result', `${SRC}/build-run-result.js`, [4800, 0]),
  executeWf00('Log Import Run', [5040, 0], {
    action: 'log',
    payload: `={{ { workflow: $workflow.name, execution_id: String($execution.id), level: $json.warnings.length ? 'warn' : 'info', event: 'ad_results_' + $json.status, entity_id: $json.campaign_id, message: ($json.message + ($json.warnings.length ? '. ' + $json.warnings.join('. ') : '')).slice(0, 1000) } }}`,
    options: OPTS,
  }),
  codeNode('Return Run Result', `${SRC}/return-run-result.js`, [5280, 0]),
];
const chain = (names) => names.flatMap((n, i) => (i ? [[names[i - 1], n]] : []));

export default workflow({
  id: IDS.WF06,
  name: NAMES.WF06,
  description: 'Imports Ads Manager CSV exports exactly as reported, links ads to posts, updates later corrections, and warns about the PKR 2,000 budget. Never contacts Meta.',
  nodes,
  edges: [
    ['Receive Import Request', 'Read Config Files'],
    ...chain(['Start Manually', 'Read Config Files', 'Parse Config JSON', 'Prepare Import Run', 'Is Request Valid?', 'Find Campaign', 'Check Campaign', 'Is Campaign Ready?', 'Read Content', 'Read Existing Results', 'Read Import History', 'Read CSV Files', 'Read CSV Text', 'Plan Import', 'Is Import Allowed?', 'Any New Files?', 'Any Rows To Save?', 'Save Ad Results', 'Remember Imported Files', 'Update Campaign Status', 'Build Run Result', 'Log Import Run', 'Return Run Result']),
    ['Is Request Valid?', 'Reject Invalid Request', 1],
    ['Is Campaign Ready?', 'Reject Campaign', 1],
    ['Is Import Allowed?', 'Block Import', 1],
    ['Any New Files?', 'Build Run Result', 1],
    ['Any Rows To Save?', 'Remember Imported Files', 1],
  ],
  settings: { errorWorkflow: IDS.WF99 },
});
