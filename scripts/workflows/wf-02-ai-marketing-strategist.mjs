// WF-02 | AI Marketing Strategist
// Input { campaign_id?, table_prefix?, ai_override? }. Loads the campaign via WF-00, then
// builds a strategy + content calendar with Gemini (when settings.ai.enabled, or
// ai_override.enabled) or the deterministic template, validates it with the same rules
// either way, and stores personas, calendar, strategy settings, campaign status and a log
// record through WF-00. An existing calendar is never overwritten (status already_exists).
import { IDS, NAMES, codeNode, condition, executeWf00, filterValue, injectShared, OP, workflow } from './lib.mjs';

const SRC = 'workflows/src/wf-02';
const RULES = { SHARED_STRATEGY_RULES: 'workflows/src/_shared/strategy-rules.js' };
const RUN = "$('Prepare Strategy Run').first().json";
const CC = "$('Check Campaign').first().json";
const NS = "$('Normalize Strategy').first().json";
const OPTS = `={{ { table_prefix: ${RUN}.table_prefix } }}`;
const TEST_TAG = (expr) => `={{ (${expr}.table_prefix === 'test_' ? '[table_prefix:test_] ' : '') + `;

const ifTrue = (name, leftValue, position) => ({
  name,
  type: 'n8n-nodes-base.if',
  typeVersion: 2.4,
  position,
  parameters: { conditions: filterValue([condition(name.toLowerCase().replace(/[^a-z]+/g, '-'), leftValue, OP.isTrue)]), looseTypeValidation: false, options: {} },
});
const stop = (name, position, message) => ({ name, type: 'n8n-nodes-base.stopAndError', typeVersion: 1, position, parameters: { errorType: 'errorMessage', errorMessage: message } });
const logPayload = (event, message) =>
  `={{ { workflow: $workflow.name, execution_id: String($execution.id), level: 'info', event: '${event}', entity_id: ${CC}.campaign.campaign_id, message: ${message} } }}`;

const nodes = [
  { name: 'Start Manually', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
  {
    name: 'Receive Strategy Request',
    type: 'n8n-nodes-base.executeWorkflowTrigger',
    typeVersion: 1.3,
    position: [0, 200],
    parameters: {
      inputSource: 'workflowInputs',
      workflowInputs: { values: [{ name: 'campaign_id', type: 'string' }, { name: 'table_prefix', type: 'string' }, { name: 'ai_override', type: 'any' }] },
    },
  },
  {
    name: 'Read Config Files',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1.1,
    position: [240, 100],
    executeOnce: true,
    parameters: { operation: 'read', fileSelector: '/home/node/.n8n-files/config/{brand,settings}.json', options: {} },
  },
  {
    name: 'Parse Config JSON',
    type: 'n8n-nodes-base.extractFromFile',
    typeVersion: 1.2,
    position: [480, 100],
    parameters: { operation: 'fromJson', binaryPropertyName: 'data', destinationKey: 'data', options: {} },
  },
  {
    name: 'Read Strategy Prompt',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1.1,
    position: [720, 100],
    executeOnce: true,
    parameters: { operation: 'read', fileSelector: '/home/node/.n8n-files/config/prompts/strategy.v1.md', options: {} },
  },
  {
    name: 'Parse Prompt Text',
    type: 'n8n-nodes-base.extractFromFile',
    typeVersion: 1.2,
    position: [960, 100],
    parameters: { operation: 'text', binaryPropertyName: 'data', destinationKey: 'data', options: {} },
  },
  codeNode('Prepare Strategy Run', `${SRC}/prepare-strategy-run.js`, [1200, 100]),
  ifTrue('Is Request Valid?', '={{ $json.valid }}', [1440, 100]),
  stop('Reject Invalid Request', [1680, 300], `${TEST_TAG('$json')}'WF-02 rejected the request: ' + $json.errors.join('; ') }}`),
  executeWf00('Find Campaign', [1680, 0], { action: 'list', table: 'campaigns', filter: `={{ ${RUN}.campaign_filter }}`, options: `={{ { table_prefix: ${RUN}.table_prefix, limit: 1000 } }}` }),
  codeNode('Check Campaign', `${SRC}/check-campaign.js`, [1920, 0]),
  ifTrue('Is Campaign Ready?', '={{ $json.ready }}', [2160, 0]),
  stop('Reject Campaign', [2400, 200], `${TEST_TAG('$json')}'WF-02 cannot plan this campaign: ' + $json.errors.join('; ') }}`),
  executeWf00('Check Existing Calendar', [2400, -100], {
    action: 'exists',
    table: 'content_calendar',
    filter: `={{ { campaign_id: ${CC}.campaign.campaign_id } }}`,
    options: OPTS,
  }),
  ifTrue('Calendar Already Exists?', '={{ $json.exists === true }}', [2640, -100]),
  executeWf00('Log Strategy Exists', [2880, -300], {
    action: 'log',
    payload: logPayload('strategy_exists', "'A content calendar already exists; nothing was written'"),
    options: OPTS,
  }),
  codeNode('Build Strategy Request', `${SRC}/build-strategy-request.js`, [2880, 0]),
  ifTrue('Use Gemini?', '={{ $json.use_ai === true }}', [3120, 0]),
  {
    name: 'Call Gemini API',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.5,
    position: [3360, -150],
    // The key lives only in the n8n credential "Gemini API Key" (Header Auth, header x-goog-api-key,
    // settings.ai.credential_name). It is selected in this node once it exists: n8n refuses to
    // publish a workflow that names a credential which does not exist, so no reference is shipped.
    // Until then the call fails with "no credentials set" and the template strategy is used.
    parameters: {
      method: 'POST',
      url: '={{ $json.url }}',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json.gemini_request) }}',
      options: { timeout: '={{ $json.timeout_ms }}' },
    },
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    // Failures (no credential, 429 RESOURCE_EXHAUSTED after retries, timeouts) go to the template.
    onError: 'continueErrorOutput',
  },
  injectShared(codeNode('Parse AI Strategy', `${SRC}/parse-ai-strategy.js`, [3600, -250]), RULES),
  ifTrue('AI Strategy Valid?', '={{ $json.ok === true }}', [3840, -250]),
  codeNode('Build Template Strategy', `${SRC}/build-template-strategy.js`, [3840, 50]),
  injectShared(codeNode('Normalize Strategy', `${SRC}/normalize-strategy.js`, [4080, -100]), RULES),
  executeWf00('Upsert Personas', [4320, -100], { action: 'upsert', table: 'audience_personas', payload: `={{ ${NS}.persona_rows }}`, options: OPTS }),
  executeWf00('Upsert Calendar', [4560, -100], { action: 'upsert', table: 'content_calendar', payload: `={{ ${NS}.calendar_rows }}`, options: OPTS }),
  executeWf00('Save Strategy Settings', [4800, -100], { action: 'upsert', table: 'brand_settings', payload: `={{ ${NS}.strategy_rows }}`, options: OPTS }),
  executeWf00('Mark Strategy Ready', [5040, -100], {
    action: 'update',
    table: 'campaigns',
    filter: `={{ { campaign_id: ${CC}.campaign.campaign_id } }}`,
    payload: `={{ { status: ${NS}.new_campaign_status, updated_at: new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00') } }}`,
    options: OPTS,
  }),
  executeWf00('Log Strategy Created', [5280, -100], {
    action: 'log',
    payload: logPayload(
      'strategy_created',
      `'Strategy (' + ${NS}.source + '): ' + ${NS}.persona_rows.length + ' personas, ' + ${NS}.calendar_rows.length + ' calendar items' + (${NS}.fallback_reason && ${NS}.fallback_reason !== 'ai_disabled' ? '; fallback: ' + ${NS}.fallback_reason.slice(0, 200) : '')`,
    ),
    options: OPTS,
  }),
  codeNode('Build Run Result', `${SRC}/build-run-result.js`, [5520, -100]),
];

export default workflow({
  id: IDS.WF02,
  name: NAMES.WF02,
  description:
    'Builds the campaign strategy (positioning, key messages, pillars), 3-4 audience personas and the 5-day content calendar with Gemini or the deterministic template (same validation either way), stores them via WF-00 and marks the campaign strategy_ready.',
  nodes,
  edges: [
    ['Start Manually', 'Read Config Files'],
    ['Receive Strategy Request', 'Read Config Files'],
    ['Read Config Files', 'Parse Config JSON'],
    ['Parse Config JSON', 'Read Strategy Prompt'],
    ['Read Strategy Prompt', 'Parse Prompt Text'],
    ['Parse Prompt Text', 'Prepare Strategy Run'],
    ['Prepare Strategy Run', 'Is Request Valid?'],
    ['Is Request Valid?', 'Find Campaign', 0],
    ['Is Request Valid?', 'Reject Invalid Request', 1],
    ['Find Campaign', 'Check Campaign'],
    ['Check Campaign', 'Is Campaign Ready?'],
    ['Is Campaign Ready?', 'Check Existing Calendar', 0],
    ['Is Campaign Ready?', 'Reject Campaign', 1],
    ['Check Existing Calendar', 'Calendar Already Exists?'],
    ['Calendar Already Exists?', 'Log Strategy Exists', 0],
    ['Calendar Already Exists?', 'Build Strategy Request', 1],
    ['Log Strategy Exists', 'Build Run Result'],
    ['Build Strategy Request', 'Use Gemini?'],
    ['Use Gemini?', 'Call Gemini API', 0],
    ['Use Gemini?', 'Build Template Strategy', 1],
    ['Call Gemini API', 'Parse AI Strategy', 0],
    ['Call Gemini API', 'Build Template Strategy', 1],
    ['Parse AI Strategy', 'AI Strategy Valid?'],
    ['AI Strategy Valid?', 'Normalize Strategy', 0],
    ['AI Strategy Valid?', 'Build Template Strategy', 1],
    ['Build Template Strategy', 'Normalize Strategy'],
    ['Normalize Strategy', 'Upsert Personas'],
    ['Upsert Personas', 'Upsert Calendar'],
    ['Upsert Calendar', 'Save Strategy Settings'],
    ['Save Strategy Settings', 'Mark Strategy Ready'],
    ['Mark Strategy Ready', 'Log Strategy Created'],
    ['Log Strategy Created', 'Build Run Result'],
  ],
  settings: { errorWorkflow: IDS.WF99 },
});
