// WF-03 | AI Content Generator
// Input { campaign_id?, table_prefix?, ai_override? }. Writes one generated_content row per
// calendar slot (hook, caption, CTA, hashtags, carousel slides or Reel script, alt text).
// AI off: template content. AI on: one Gemini call per slot in a loop, at least 6 s apart,
// 3 tries each; a failed or rule-breaking reply falls back to the template for that slot.
// Slots that already have content are skipped, so re-runs never create duplicates.
import { IDS, NAMES, codeNode, condition, executeWf00, filterValue, injectShared, OP, workflow } from './lib.mjs';

const SRC = 'workflows/src/wf-03';
const RUN = "$('Prepare Content Run').first().json";
const CC = "$('Check Campaign').first().json";
const PLAN = "$('Plan Content').first().json";
const OPTS = `={{ { table_prefix: ${RUN}.table_prefix } }}`;
const LIST = `={{ { table_prefix: ${RUN}.table_prefix, limit: 1000 } }}`;
const BY_CAMPAIGN = `={{ { campaign_id: ${CC}.campaign.campaign_id } }}`;
const NOW_PK = "new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00')";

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
  parameters: { errorType: 'errorMessage', errorMessage: `={{ ($json.table_prefix === 'test_' ? '[table_prefix:test_] ' : '') + 'WF-03 ${what}: ' + $json.errors.join('; ') }}` },
});
const readFile = (name, position, fileSelector) => ({ name, type: 'n8n-nodes-base.readWriteFile', typeVersion: 1.1, position, executeOnce: true, parameters: { operation: 'read', fileSelector, options: {} } });
const extract = (name, position, operation) => ({ name, type: 'n8n-nodes-base.extractFromFile', typeVersion: 1.2, position, parameters: { operation, binaryPropertyName: 'data', destinationKey: 'data', options: {} } });

// `gemini` replaces the call's URL and auth: used only by the mock-backed TEST copy.
export function makeWf03({ id, name, description, gemini }) {
  const nodes = [
    { name: 'Start Manually', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
    {
      name: 'Receive Content Request',
      type: 'n8n-nodes-base.executeWorkflowTrigger',
      typeVersion: 1.3,
      position: [0, 200],
      parameters: { inputSource: 'workflowInputs', workflowInputs: { values: [{ name: 'campaign_id', type: 'string' }, { name: 'table_prefix', type: 'string' }, { name: 'ai_override', type: 'any' }] } },
    },
    readFile('Read Config Files', [240, 100], '/home/node/.n8n-files/config/{brand,settings}.json'),
    extract('Parse Config JSON', [480, 100], 'fromJson'),
    readFile('Read Content Prompt', [720, 100], '/home/node/.n8n-files/config/prompts/content.v1.md'),
    extract('Parse Prompt Text', [960, 100], 'text'),
    codeNode('Prepare Content Run', `${SRC}/prepare-content-run.js`, [1200, 100]),
    ifTrue('Is Request Valid?', '={{ $json.valid }}', [1440, 100]),
    stop('Reject Invalid Request', [1680, 300], 'rejected the request'),
    executeWf00('Find Campaign', [1680, 0], { action: 'list', table: 'campaigns', filter: `={{ ${RUN}.campaign_filter }}`, options: LIST }),
    codeNode('Check Campaign', `${SRC}/check-campaign.js`, [1920, 0]),
    ifTrue('Is Campaign Ready?', '={{ $json.ready }}', [2160, 0]),
    stop('Reject Campaign', [2400, 200], 'cannot write content for this campaign'),
    executeWf00('Read Calendar', [2400, 0], { action: 'list', table: 'content_calendar', filter: BY_CAMPAIGN, options: LIST }),
    executeWf00('Read Personas', [2640, 0], { action: 'list', table: 'audience_personas', filter: BY_CAMPAIGN, options: LIST }),
    executeWf00('Read Existing Content', [2880, 0], { action: 'list', table: 'generated_content', filter: BY_CAMPAIGN, options: LIST }),
    codeNode('Plan Content', `${SRC}/plan-content.js`, [3120, 0]),
    ifTrue('Is Calendar Ready?', '={{ $json.ready }}', [3360, 0]),
    stop('Reject Calendar', [3600, 200], 'has nothing to write for'),
    ifTrue('Any Slots To Write?', '={{ $json.has_slots }}', [3600, 0]),
    ifTrue('Statuses Need Repair?', '={{ $json.needs_repair }}', [3840, 200]),
    codeNode('Build Content Requests', `${SRC}/build-content-requests.js`, [3840, -100]),
    ifTrue('Use Gemini?', '={{ $json.use_ai === true }}', [4080, -100]),
    { name: 'Loop Over Slots', type: 'n8n-nodes-base.splitInBatches', typeVersion: 3, position: [4320, -300], parameters: { batchSize: 1, options: {} } },
    ifTrue('AI Still Available?', "={{ !$('Stop Calling AI').isExecuted }}", [4560, -400]),
    {
      name: 'Pace Gemini Calls',
      type: 'n8n-nodes-base.wait',
      typeVersion: 1.2,
      position: [4800, -500],
      parameters: { resume: 'timeInterval', amount: '={{ $json.pacing_seconds }}', unit: 'seconds' },
    },
    {
      name: 'Call Gemini API',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.5,
      position: [5040, -500],
      // Header Auth credential "Gemini API Key" (header x-goog-api-key) is selected here once it
      // exists; n8n will not publish a workflow that names a missing credential.
      parameters: {
        method: 'POST',
        url: '={{ $json.url }}',
        authentication: 'genericCredentialType',
        genericAuthType: 'httpHeaderAuth',
        sendBody: true,
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify($json.gemini_request) }}',
        options: { timeout: '={{ $json.timeout_ms }}' },
        ...gemini,
      },
      retryOnFail: true,
      maxTries: 3,
      waitBetweenTries: 5000,
      onError: 'continueErrorOutput',
    },
    // This If runs once per failed slot, so $runIndex counts failures: the third failed slot stops
    // the calls too (an outage or used-up quota would otherwise retry through every slot).
    ifTrue(
      'Should AI Calls Stop?',
      "={{ $runIndex >= 2 || /credential|api key|api_key|unauthori[sz]ed|authorization|forbidden|permission|bad request|could not be found|not found/i.test(JSON.stringify($json.error)) }}",
      [5280, -400],
    ),
    codeNode('Stop Calling AI', `${SRC}/stop-calling-ai.js`, [5520, -400]),
    codeNode('Skip AI Call', `${SRC}/skip-ai-call.js`, [4800, -250]),
    injectShared(codeNode('Assemble Content', `${SRC}/assemble-content.js`, [4560, -50]), {
      SHARED_SHA256: 'workflows/src/_shared/sha256.js',
      SHARED_STRATEGY_RULES: 'workflows/src/_shared/strategy-rules.js',
      SHARED_CONTENT_RULES: 'workflows/src/_shared/content-rules.js',
      SHARED_CONTENT_TEMPLATES: 'workflows/src/_shared/content-templates.js',
    }),
    executeWf00('Insert Content', [4800, -50], { action: 'insert', table: 'generated_content', payload: "={{ $('Assemble Content').first().json.rows }}", options: OPTS }),
    executeWf00('Mark Calendar Generated', [5040, 100], {
      action: 'update',
      table: 'content_calendar',
      filter: `={{ ${PLAN}.mark_filter }}`,
      payload: "={{ { status: 'content_generated' } }}",
      options: `={{ { table_prefix: ${RUN}.table_prefix, match: 'any' } }}`,
    }),
    executeWf00('Mark Content Ready', [5280, 100], {
      action: 'update',
      table: 'campaigns',
      filter: BY_CAMPAIGN,
      payload: `={{ { status: ${PLAN}.new_campaign_status, updated_at: ${NOW_PK} } }}`,
      options: OPTS,
    }),
    codeNode('Build Run Result', `${SRC}/build-run-result.js`, [5520, 200]),
    executeWf00('Log Content Run', [5760, 200], {
      action: 'log',
      payload: `={{ { workflow: $workflow.name, execution_id: String($execution.id), level: $json.warnings.length ? 'warn' : 'info', event: 'content_' + $json.status, entity_id: $json.campaign_id, message: $json.message } }}`,
      options: OPTS,
    }),
    codeNode('Return Run Result', `${SRC}/return-run-result.js`, [6000, 200]),
  ];
  return workflow({
    id,
    name,
    description,
    nodes,
    edges: [
      ['Start Manually', 'Read Config Files'],
      ['Receive Content Request', 'Read Config Files'],
      ['Read Config Files', 'Parse Config JSON'],
      ['Parse Config JSON', 'Read Content Prompt'],
      ['Read Content Prompt', 'Parse Prompt Text'],
      ['Parse Prompt Text', 'Prepare Content Run'],
      ['Prepare Content Run', 'Is Request Valid?'],
      ['Is Request Valid?', 'Find Campaign', 0],
      ['Is Request Valid?', 'Reject Invalid Request', 1],
      ['Find Campaign', 'Check Campaign'],
      ['Check Campaign', 'Is Campaign Ready?'],
      ['Is Campaign Ready?', 'Read Calendar', 0],
      ['Is Campaign Ready?', 'Reject Campaign', 1],
      ['Read Calendar', 'Read Personas'],
      ['Read Personas', 'Read Existing Content'],
      ['Read Existing Content', 'Plan Content'],
      ['Plan Content', 'Is Calendar Ready?'],
      ['Is Calendar Ready?', 'Any Slots To Write?', 0],
      ['Is Calendar Ready?', 'Reject Calendar', 1],
      ['Any Slots To Write?', 'Build Content Requests', 0],
      ['Any Slots To Write?', 'Statuses Need Repair?', 1],
      ['Statuses Need Repair?', 'Mark Calendar Generated', 0],
      ['Statuses Need Repair?', 'Build Run Result', 1],
      ['Build Content Requests', 'Use Gemini?'],
      ['Use Gemini?', 'Loop Over Slots', 0],
      ['Use Gemini?', 'Assemble Content', 1],
      ['Loop Over Slots', 'Assemble Content', 0], // done: all replies, in slot order
      ['Loop Over Slots', 'AI Still Available?', 1], // next slot
      ['AI Still Available?', 'Pace Gemini Calls', 0],
      ['AI Still Available?', 'Skip AI Call', 1],
      ['Pace Gemini Calls', 'Call Gemini API'],
      ['Call Gemini API', 'Loop Over Slots', 0],
      ['Call Gemini API', 'Should AI Calls Stop?', 1],
      ['Should AI Calls Stop?', 'Stop Calling AI', 0],
      ['Should AI Calls Stop?', 'Loop Over Slots', 1],
      ['Stop Calling AI', 'Loop Over Slots'],
      ['Skip AI Call', 'Loop Over Slots'],
      ['Assemble Content', 'Insert Content'],
      ['Insert Content', 'Mark Calendar Generated'],
      ['Mark Calendar Generated', 'Mark Content Ready'],
      ['Mark Content Ready', 'Build Run Result'],
      ['Build Run Result', 'Log Content Run'],
      ['Log Content Run', 'Return Run Result'],
    ],
    // Ten paced calls with retries can pass the 10-minute default (maximum allowed: 30 minutes).
    settings: { errorWorkflow: IDS.WF99, executionTimeout: 1500 },
  });
}

export default makeWf03({
  id: IDS.WF03,
  name: NAMES.WF03,
  description:
    'Writes hooks, captions, hashtags, carousel slides, Reel scripts and alt text for every calendar slot with Gemini (paced, retried) or the template library, checks them against the no-fabrication rules, and stores them once via WF-00.',
});
