// WF-01 | Campaign Initialization (keeps your original workflow id Di9njXxf9J5ODYGa).
// Manual Trigger (config files) or Execute Workflow Trigger {start_date, campaign_name,
// table_prefix, overrides} -> read + validate config -> deterministic campaign_id ->
// WF-00 bootstrap -> WF-00 exists -> already initialized? stop : insert campaign +
// upsert brand settings -> execution log -> summary.
import { IDS, NAMES, codeNode, condition, executeWf00, filterValue, injectShared, OP, workflow } from './lib.mjs';

const SRC = 'workflows/src/wf-01';
const VC = "$('Validate Campaign Config').first().json";
const OPTS = `={{ { table_prefix: ${VC}.table_prefix } }}`;

const ifTrue = (name, leftValue, position) => ({
  name,
  type: 'n8n-nodes-base.if',
  typeVersion: 2.4,
  position,
  parameters: { conditions: filterValue([condition(name.toLowerCase().replace(/[^a-z]+/g, '-'), leftValue, OP.isTrue)]), looseTypeValidation: false, options: {} },
});

const logPayload = (level, event, message) =>
  `={{ { workflow: $workflow.name, execution_id: String($execution.id), level: '${level}', event: '${event}', entity_id: ${VC}.campaign_id, message: ${message} } }}`;

const nodes = [
  { name: 'Start Manually', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
  {
    name: 'Receive Run Request',
    type: 'n8n-nodes-base.executeWorkflowTrigger',
    typeVersion: 1.3,
    position: [0, 200],
    parameters: {
      inputSource: 'workflowInputs',
      workflowInputs: {
        values: [
          { name: 'start_date', type: 'string' },
          { name: 'campaign_name', type: 'string' },
          { name: 'table_prefix', type: 'string' },
          { name: 'overrides', type: 'any' },
        ],
      },
    },
  },
  {
    name: 'Read Config Files',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1.1,
    position: [240, 100],
    executeOnce: true,
    parameters: {
      operation: 'read',
      fileSelector: '/home/node/.n8n-files/config/{brand,campaign,settings,data-model,schemas/brand.schema,schemas/campaign.schema,schemas/settings.schema}.json',
      options: {},
    },
  },
  {
    name: 'Parse Config JSON',
    type: 'n8n-nodes-base.extractFromFile',
    typeVersion: 1.2,
    position: [480, 100],
    parameters: { operation: 'fromJson', binaryPropertyName: 'data', destinationKey: 'data', options: {} },
  },
  injectShared(codeNode('Validate Campaign Config', `${SRC}/validate-campaign-config.js`, [720, 100]), {
    SHARED_SHA256: 'workflows/src/_shared/sha256.js',
    SHARED_JSON_SCHEMA: 'workflows/src/_shared/json-schema.js',
  }),
  ifTrue('Is Config Valid?', '={{ $json.valid }}', [960, 100]),
  {
    name: 'Reject Invalid Config',
    type: 'n8n-nodes-base.stopAndError',
    typeVersion: 1,
    position: [1200, 300],
    parameters: {
      errorType: 'errorMessage',
      // The [table_prefix:test_] tag lets WF-99 log test-run errors into test_ tables.
      errorMessage: "={{ ($json.table_prefix === 'test_' ? '[table_prefix:test_] ' : '') + 'WF-01 rejected the campaign config: ' + $json.errors.join('; ') }}",
    },
  },
  executeWf00('Ensure Tables Exist', [1200, 0], { action: 'bootstrap', options: OPTS }),
  executeWf00('Check Campaign Exists', [1440, 0], {
    action: 'exists',
    table: 'campaigns',
    filter: `={{ { campaign_id: ${VC}.campaign_id } }}`,
    options: OPTS,
  }),
  ifTrue('Already Initialized?', '={{ $json.exists === true }}', [1680, 0]),
  executeWf00('Log Duplicate Prevented', [1920, -150], {
    action: 'log',
    payload: logPayload('info', 'skipped_duplicate', "'Campaign already initialized; nothing written'"),
    options: OPTS,
  }),
  executeWf00('Insert Campaign', [1920, 150], { action: 'insert', table: 'campaigns', payload: `={{ ${VC}.campaign_row }}`, options: OPTS }),
  executeWf00('Upsert Brand Settings', [2160, 150], { action: 'upsert', table: 'brand_settings', payload: `={{ ${VC}.brand_rows }}`, options: OPTS }),
  executeWf00('Log Campaign Created', [2400, 150], {
    action: 'log',
    payload: logPayload(
      'info',
      'campaign_initialized',
      `'Campaign created: ' + ${VC}.campaign_row.start_date + ' to ' + ${VC}.campaign_row.end_date + ', PKR ' + ${VC}.campaign_row.budget_total + '; ' + $('Upsert Brand Settings').first().json.count + ' brand settings saved' + (${VC}.warnings.length ? '; warnings: ' + ${VC}.warnings.join(' | ') : '')`,
    ),
    options: OPTS,
  }),
  codeNode('Build Run Result', `${SRC}/build-run-result.js`, [2640, 0]),
];

export default workflow({
  id: IDS.WF01,
  name: NAMES.WF01,
  description:
    'Validates brand/campaign/settings config, creates the deterministic campaign_id, ensures the tables exist, stores the campaign and brand settings once (a re-run is reported as already_initialized and writes nothing), and logs the run.',
  nodes,
  edges: [
    ['Start Manually', 'Read Config Files'],
    ['Receive Run Request', 'Read Config Files'],
    ['Read Config Files', 'Parse Config JSON'],
    ['Parse Config JSON', 'Validate Campaign Config'],
    ['Validate Campaign Config', 'Is Config Valid?'],
    ['Is Config Valid?', 'Ensure Tables Exist', 0],
    ['Is Config Valid?', 'Reject Invalid Config', 1],
    ['Ensure Tables Exist', 'Check Campaign Exists'],
    ['Check Campaign Exists', 'Already Initialized?'],
    ['Already Initialized?', 'Log Duplicate Prevented', 0],
    ['Already Initialized?', 'Insert Campaign', 1],
    ['Log Duplicate Prevented', 'Build Run Result'],
    ['Insert Campaign', 'Upsert Brand Settings'],
    ['Upsert Brand Settings', 'Log Campaign Created'],
    ['Log Campaign Created', 'Build Run Result'],
  ],
  settings: { errorWorkflow: IDS.WF99 },
});
