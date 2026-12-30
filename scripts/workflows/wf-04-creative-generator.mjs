// WF-04 | Creative Generator
// Input { campaign_id?, table_prefix? }. Builds the HTML for every validated post from
// templates/, writes one render job for the host (assets/generated/<campaign>.render-job.json)
// and stores one creative_assets row per image. `npm run render` on the laptop makes the PNGs;
// the next WF-04 run reads its manifest and marks them rendered. n8n runs no host commands.
import { IDS, NAMES, codeNode, condition, executeWf00, filterValue, injectShared, OP, workflow } from './lib.mjs';

const SRC = 'workflows/src/wf-04';
const FILES = '/home/node/.n8n-files';
const RUN = "$('Prepare Creative Run').first().json";
const CC = "$('Check Campaign').first().json";
const PLAN = "$('Plan Creatives').first().json";
const OPTS = `={{ { table_prefix: ${RUN}.table_prefix } }}`;
const LIST = `={{ { table_prefix: ${RUN}.table_prefix, limit: 1000 } }}`;
const ANY = (extra = '') => `={{ { table_prefix: ${RUN}.table_prefix, match: 'any'${extra} } }}`;
const BY_CAMPAIGN = `={{ { campaign_id: ${CC}.campaign.campaign_id } }}`;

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
  parameters: { errorType: 'errorMessage', errorMessage: `={{ ($json.table_prefix === 'test_' ? '[table_prefix:test_] ' : '') + 'WF-04 ${what}: ' + $json.errors.join('; ') }}` },
});
const readFile = (name, position, fileSelector, extra = {}) => ({ name, type: 'n8n-nodes-base.readWriteFile', typeVersion: 1.1, position, executeOnce: true, parameters: { operation: 'read', fileSelector, options: {} }, ...extra });
const extract = (name, position, operation, extra = {}) => ({ name, type: 'n8n-nodes-base.extractFromFile', typeVersion: 1.2, position, parameters: { operation, binaryPropertyName: 'data', destinationKey: 'data', options: {} }, ...extra });
const optional = { onError: 'continueRegularOutput' };

const nodes = [
  { name: 'Start Manually', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
  {
    name: 'Receive Creative Request',
    type: 'n8n-nodes-base.executeWorkflowTrigger',
    typeVersion: 1.3,
    position: [0, 200],
    parameters: { inputSource: 'workflowInputs', workflowInputs: { values: [{ name: 'campaign_id', type: 'string' }, { name: 'table_prefix', type: 'string' }] } },
  },
  readFile('Read Config Files', [240, 100], `${FILES}/config/{brand,settings}.json`),
  extract('Parse Config JSON', [480, 100], 'fromJson'),
  readFile('Read Template Files', [720, 100], `${FILES}/templates/{manifest.json,_shared/base.css,_shared/motif.svg,_shared/logo.svg,feed-post/feed-post.html,carousel/slide.html,story/story.html,reels/reel-cover.html}`),
  extract('Parse Template Text', [960, 100], 'text'),
  codeNode('Prepare Creative Run', `${SRC}/prepare-creative-run.js`, [1200, 100]),
  ifTrue('Is Request Valid?', '={{ $json.valid }}', [1440, 100]),
  stop('Reject Invalid Request', [1680, 300], 'rejected the request'),
  executeWf00('Find Campaign', [1680, 0], { action: 'list', table: 'campaigns', filter: `={{ ${RUN}.campaign_filter }}`, options: ANY(', limit: 1000') }),
  codeNode('Check Campaign', `${SRC}/check-campaign.js`, [1920, 0]),
  ifTrue('Is Campaign Ready?', '={{ $json.ready }}', [2160, 0]),
  stop('Reject Campaign', [2400, 200], 'cannot make creatives for this campaign'),
  executeWf00('Read Content', [2400, 0], { action: 'list', table: 'generated_content', filter: BY_CAMPAIGN, options: LIST }),
  executeWf00('Read Calendar', [2640, 0], { action: 'list', table: 'content_calendar', filter: BY_CAMPAIGN, options: LIST }),
  executeWf00('Read Existing Assets', [2880, 0], { action: 'list', table: 'creative_assets', filter: BY_CAMPAIGN, options: LIST }),
  // Written by the host renderer. No manifest yet simply means nothing was rendered.
  readFile('Read Render Manifest', [3120, 0], `=${FILES}/generated/{{ ${CC}.dir }}/render-manifest.json`, optional),
  extract('Parse Render Manifest', [3360, 0], 'fromJson', optional),
  injectShared(codeNode('Plan Creatives', `${SRC}/plan-creatives.js`, [3600, 0]), {
    SHARED_SHA256: 'workflows/src/_shared/sha256.js',
    SHARED_TEMPLATE_ENGINE: 'scripts/lib/template-engine.cjs',
    SHARED_CREATIVE_FIELDS: 'workflows/src/_shared/creative-fields.js',
  }),
  ifTrue('Is Content Ready?', '={{ $json.ready }}', [3840, 0]),
  stop('Reject Content', [4080, 200], 'has nothing to design'),
  ifTrue('Anything To Render?', '={{ $json.needs_job }}', [4080, 0]),
  {
    name: 'Make Render Job File',
    type: 'n8n-nodes-base.convertToFile',
    typeVersion: 1.2,
    position: [4320, -150],
    parameters: { operation: 'toText', sourceProperty: 'job_json', binaryPropertyName: 'data', options: { fileName: 'render-job.json' } },
  },
  {
    name: 'Write Render Job',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1.1,
    position: [4560, -150],
    parameters: { operation: 'write', fileName: `=${FILES}/generated/{{ ${CC}.job_file }}`, dataPropertyName: 'data', options: {} },
  },
  ifTrue('Any Assets To Save?', `={{ ${PLAN}.has_rows }}`, [4800, 0]),
  executeWf00('Save Creative Assets', [5040, -100], { action: 'upsert', table: 'creative_assets', payload: `={{ ${PLAN}.rows }}`, options: OPTS }),
  executeWf00('Mark Creatives Ready', [5280, 0], {
    action: 'update',
    table: 'content_calendar',
    filter: `={{ ${PLAN}.mark_filter }}`,
    payload: "={{ { status: 'creative_ready' } }}",
    options: ANY(),
  }),
  executeWf00('Update Campaign Status', [5520, 0], {
    action: 'update',
    table: 'campaigns',
    filter: BY_CAMPAIGN,
    payload: `={{ { status: ${PLAN}.new_campaign_status, updated_at: new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00') } }}`,
    options: OPTS,
  }),
  codeNode('Build Run Result', `${SRC}/build-run-result.js`, [5760, 0]),
  executeWf00('Log Creative Run', [6000, 0], {
    action: 'log',
    payload: `={{ { workflow: $workflow.name, execution_id: String($execution.id), level: $json.warnings.length ? 'warn' : 'info', event: 'creatives_' + $json.status, entity_id: $json.campaign_id, message: $json.message } }}`,
    options: OPTS,
  }),
  codeNode('Return Run Result', `${SRC}/return-run-result.js`, [6240, 0]),
];

export default workflow({
  id: IDS.WF04,
  name: NAMES.WF04,
  description:
    'Turns validated posts into design HTML (feed and carousel 1080x1350, story and Reel cover 1080x1920), writes a render job for the host renderer, and tracks every image in creative_assets as ready_to_render, rendered or failed.',
  nodes,
  edges: [
    ['Start Manually', 'Read Config Files'],
    ['Receive Creative Request', 'Read Config Files'],
    ['Read Config Files', 'Parse Config JSON'],
    ['Parse Config JSON', 'Read Template Files'],
    ['Read Template Files', 'Parse Template Text'],
    ['Parse Template Text', 'Prepare Creative Run'],
    ['Prepare Creative Run', 'Is Request Valid?'],
    ['Is Request Valid?', 'Find Campaign', 0],
    ['Is Request Valid?', 'Reject Invalid Request', 1],
    ['Find Campaign', 'Check Campaign'],
    ['Check Campaign', 'Is Campaign Ready?'],
    ['Is Campaign Ready?', 'Read Content', 0],
    ['Is Campaign Ready?', 'Reject Campaign', 1],
    ['Read Content', 'Read Calendar'],
    ['Read Calendar', 'Read Existing Assets'],
    ['Read Existing Assets', 'Read Render Manifest'],
    ['Read Render Manifest', 'Parse Render Manifest'],
    ['Parse Render Manifest', 'Plan Creatives'],
    ['Plan Creatives', 'Is Content Ready?'],
    ['Is Content Ready?', 'Anything To Render?', 0],
    ['Is Content Ready?', 'Reject Content', 1],
    ['Anything To Render?', 'Make Render Job File', 0],
    ['Anything To Render?', 'Any Assets To Save?', 1],
    ['Make Render Job File', 'Write Render Job'],
    ['Write Render Job', 'Any Assets To Save?'],
    ['Any Assets To Save?', 'Save Creative Assets', 0],
    ['Any Assets To Save?', 'Mark Creatives Ready', 1],
    ['Save Creative Assets', 'Mark Creatives Ready'],
    ['Mark Creatives Ready', 'Update Campaign Status'],
    ['Update Campaign Status', 'Build Run Result'],
    ['Build Run Result', 'Log Creative Run'],
    ['Log Creative Run', 'Return Run Result'],
  ],
  settings: { errorWorkflow: IDS.WF99 },
});
