// WF-99 | Error Handler: called by n8n when a workflow that names it as its
// error workflow fails (automatic runs only; n8n skips error workflows for manual runs).
// Error Trigger -> Extract and Redact Error -> WF-00 insert into error_log.
import { IDS, NAMES, callWf00, codeNode, workflow, workflowRef } from './lib.mjs';

const nodes = [
  {
    name: 'On Workflow Error',
    type: 'n8n-nodes-base.errorTrigger',
    typeVersion: 1,
    position: [0, 0],
    parameters: {},
  },
  codeNode('Extract and Redact Error', 'workflows/src/wf-99/extract-and-redact-error.js', [240, 0]),
  {
    name: 'Log Error via WF-00',
    type: 'n8n-nodes-base.executeWorkflow',
    typeVersion: 1.4,
    position: [480, 0],
    parameters: {
      source: 'database',
      workflowId: workflowRef(IDS.WF00, NAMES.WF00),
      workflowInputs: callWf00({
        action: 'insert',
        table: 'error_log',
        payload: '={{ $json.row }}',
        options: '={{ $json.options }}',
      }),
      mode: 'once',
      options: { waitForSubWorkflow: true },
    },
  },
];

export default workflow({
  id: IDS.WF99,
  name: NAMES.WF99,
  description:
    'Central error handler. Redacts secrets, tokens, credentials and contact details from the error, truncates it to 1,000 characters and logs it to error_log through WF-00 (key ERR-<execution id>, so a repeat is skipped).',
  nodes,
  edges: [
    ['On Workflow Error', 'Extract and Redact Error'],
    ['Extract and Redact Error', 'Log Error via WF-00'],
  ],
  // No error workflow of its own, so WF-99 can never trigger itself.
  settings: {},
});
