// WF-00 | Data Access: the only workflow that touches storage.
// Request:  { action, table, payload, filter, options }
// Response: { ok, action, table, backend, physical_table, rows, count, ... }
// Layers: Load config -> Validate Request (backend-independent) -> Route by Backend
//   -> Data Table adapter (built) | Google Sheets adapter (placeholder) -> Build Response.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../lib/project.mjs';
import {
  IDS, NAMES, codeNode, condition, dataTableByName, filterValue, OP, readCode, switchRules, workflow,
} from './lib.mjs';

// n8n ignores an expression for the whole column list of "Create table" (a fixed
// collection), so each table gets its own Create node with static columns from the
// data model. `npm run build:workflows -- --check` fails if they drift apart.
const MODEL = JSON.parse(readFileSync(join(ROOT, 'config/data-model.json'), 'utf8'));
const TABLE_KEYS = MODEL.tables.map((t) => t.key);

const SRC = 'workflows/src/wf-00';
// n8n ignores an expression for a whole filter list (fixed collection), so reads fetch the
// table and filter in code. The shared filter function is inserted into the nodes that need it.
const SHARED_FILTER = readCode(`${SRC}/_filter-rows.js`);
const withFilter = (node) => {
  if (!node.parameters.jsCode.includes('// SHARED_FILTER\n')) throw new Error(`${node.name}: SHARED_FILTER marker missing`);
  node.parameters.jsCode = node.parameters.jsCode.replace('// SHARED_FILTER\n', () => SHARED_FILTER);
  return node;
};
// Fetch every row of the request's table (no filter; see above).
const fetchAll = (name, position, extra = {}) =>
  dataTable(
    name,
    position,
    { resource: 'row', operation: 'get', dataTableId: dataTableByName('={{ $json.physical_table }}'), returnAll: true, orderBy: false },
    { alwaysOutputData: true, ...extra },
  );
const VR = "$('Validate Request').first().json";
const AUTO_MAP = { mappingMode: 'autoMapInputData', value: {}, matchingColumns: [], schema: [], attemptToConvertTypes: false, convertFieldsToString: false };

const ifTrue = (name, leftValue, position) => ({
  name,
  type: 'n8n-nodes-base.if',
  typeVersion: 2.4,
  position,
  parameters: {
    conditions: filterValue([condition(name.toLowerCase().replace(/[^a-z]+/g, '-'), leftValue, OP.isTrue)]),
    looseTypeValidation: false,
    options: {},
  },
});

const dataTable = (name, position, parameters, extra = {}) => ({
  name,
  type: 'n8n-nodes-base.dataTable',
  typeVersion: 1.1,
  position,
  parameters,
  ...extra,
});

const listTables = (name, position) =>
  dataTable(name, position, { resource: 'table', operation: 'list', returnAll: true, options: {} }, { alwaysOutputData: true });

const X = (col) => 1200 + col * 240;
const Y = (row) => row * 200;

const nodes = [
  {
    name: 'Receive Data Request',
    type: 'n8n-nodes-base.executeWorkflowTrigger',
    typeVersion: 1.3,
    position: [0, Y(3)],
    parameters: {
      inputSource: 'workflowInputs',
      workflowInputs: {
        values: [
          { name: 'action', type: 'string' },
          { name: 'table', type: 'string' },
          { name: 'payload', type: 'any' },
          { name: 'filter', type: 'any' },
          { name: 'options', type: 'any' },
        ],
      },
    },
  },
  {
    name: 'Read Config Files',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1.1,
    position: [240, Y(3)],
    executeOnce: true,
    parameters: { operation: 'read', fileSelector: '/home/node/.n8n-files/config/{settings,data-model}.json', options: {} },
  },
  {
    name: 'Parse Config JSON',
    type: 'n8n-nodes-base.extractFromFile',
    typeVersion: 1.2,
    position: [480, Y(3)],
    parameters: { operation: 'fromJson', binaryPropertyName: 'data', destinationKey: 'data', options: {} },
  },
  codeNode('Validate Request', `${SRC}/validate-request.js`, [720, Y(3)]),
  ifTrue('Is Request Valid?', '={{ $json.valid }}', [960, Y(3)]),
  {
    name: 'Reject Invalid Request',
    type: 'n8n-nodes-base.stopAndError',
    typeVersion: 1,
    position: [1200, Y(5)],
    parameters: {
      errorType: 'errorMessage',
      errorMessage: "={{ 'WF-00 rejected ' + ($json.action || 'request') + ($json.table ? ' on ' + $json.table : '') + ': ' + $json.errors.join('; ') }}",
    },
  },
  {
    name: 'Route by Backend',
    type: 'n8n-nodes-base.switch',
    typeVersion: 3.5,
    position: [1200, Y(2)],
    parameters: switchRules('={{ $json.backend }}', ['datatable', 'google_sheets']),
  },
  {
    name: 'Google Sheets Adapter (Not Enabled)',
    type: 'n8n-nodes-base.stopAndError',
    typeVersion: 1,
    position: [1440, Y(5)],
    parameters: {
      errorType: 'errorMessage',
      errorMessage:
        'WF-00: the google_sheets backend is planned for Phase 5 and is not built yet. Keep settings.data.backend = "datatable". To add it, connect a Google Sheets branch here that takes the same normalized request and returns the same response shape.',
    },
  },
  {
    name: 'Route Data Table Action',
    type: 'n8n-nodes-base.switch',
    typeVersion: 3.5,
    position: [1440, Y(2)],
    parameters: switchRules('={{ $json.route }}', ['bootstrap', 'list_tables', 'read', 'insert', 'upsert', 'update', 'drop_test_tables']),
  },

  // bootstrap: create missing tables from the data model
  listTables('List Existing Tables', [X(2), Y(-3)]),
  codeNode('Plan Missing Tables', `${SRC}/plan-missing-tables.js`, [X(3), Y(-3)]),
  // One chain, so Build Response runs once. "Create if not exists" returns an existing
  // table unchanged, so running every node is safe and idempotent.
  ...MODEL.tables.map((t, i) =>
    dataTable(
      `Create Table ${t.key}`,
      [X(4 + (i % 6)), Y(-4.5 + Math.floor(i / 6) * 1.2)],
      {
        resource: 'table',
        operation: 'create',
        tableName: `={{ ${VR}.table_prefix }}${t.key}`,
        columns: { column: t.columns.map((c) => ({ name: c.name, type: c.type })) },
        options: { createIfNotExists: true },
      },
      { executeOnce: true },
    ),
  ),

  // list_tables
  listTables('List Project Tables', [X(2), Y(-1.5)]),

  // get / list / exists
  fetchAll('Find Rows', [X(2), Y(0)]),
  withFilter(codeNode('Apply Filter', `${SRC}/apply-filter.js`, [X(3), Y(0)])),

  // insert / log: skip keys that already exist, then insert
  fetchAll('Find Existing Keys', [X(2), Y(1.5)], { executeOnce: true }),
  codeNode('Plan New Rows', `${SRC}/plan-new-rows.js`, [X(3), Y(1.5)]),
  ifTrue('Nothing To Insert?', '={{ $json.__no_items === true }}', [X(4), Y(1.5)]),
  dataTable('Insert Rows', [X(5), Y(2)], {
    resource: 'row',
    operation: 'insert',
    dataTableId: dataTableByName(`={{ ${VR}.physical_table }}`),
    columns: AUTO_MAP,
    options: {},
  }),

  // upsert: match on the primary key
  {
    name: 'Split Rows For Upsert',
    type: 'n8n-nodes-base.splitOut',
    typeVersion: 1.1,
    position: [X(2), Y(3)],
    parameters: { fieldToSplitOut: 'rows', include: 'noOtherFields', options: {} },
  },
  dataTable('Upsert Rows', [X(3), Y(3)], {
    resource: 'row',
    operation: 'upsert',
    dataTableId: dataTableByName(`={{ ${VR}.physical_table }}`),
    matchType: 'allConditions',
    // One static condition entry (n8n's publish check needs at least one), values from expressions.
    filters: { conditions: [{ keyName: `={{ ${VR}.pk }}`, condition: 'eq', keyValue: `={{ $json[${VR}.pk] }}` }] },
    columns: AUTO_MAP,
    options: {},
  }),

  // update: resolve the filter to rows, then update each row by its internal id
  fetchAll('Find Rows To Update', [X(2), Y(4.5)]),
  withFilter(codeNode('Prepare Row Updates', `${SRC}/prepare-row-updates.js`, [X(3), Y(4.5)])),
  ifTrue('Nothing To Update?', '={{ $json.__no_items === true }}', [X(4), Y(4.5)]),
  dataTable('Update Rows', [X(5), Y(5)], {
    resource: 'row',
    operation: 'update',
    dataTableId: dataTableByName(`={{ ${VR}.physical_table }}`),
    matchType: 'allConditions',
    filters: { conditions: [{ keyName: 'id', condition: 'eq', keyValue: '={{ $json.id }}' }] },
    columns: AUTO_MAP,
    options: {},
  }),

  // drop_test_tables: only test_<model table>
  listTables('List Test Tables', [X(2), Y(6)]),
  codeNode('Plan Test Table Drops', `${SRC}/plan-test-table-drops.js`, [X(3), Y(6)]),
  ifTrue('Nothing To Drop?', '={{ $json.__no_items === true }}', [X(4), Y(6)]),
  dataTable('Delete Test Table', [X(5), Y(6.5)], {
    resource: 'table',
    operation: 'delete',
    dataTableId: { __rl: true, mode: 'id', value: '={{ $json.id }}' },
  }),

  codeNode('Build Response', `${SRC}/build-response.js`, [X(8), Y(1.5)]),
];

const edges = [
  ['Receive Data Request', 'Read Config Files'],
  ['Read Config Files', 'Parse Config JSON'],
  ['Parse Config JSON', 'Validate Request'],
  ['Validate Request', 'Is Request Valid?'],
  ['Is Request Valid?', 'Route by Backend', 0],
  ['Is Request Valid?', 'Reject Invalid Request', 1],
  ['Route by Backend', 'Route Data Table Action', 0],
  ['Route by Backend', 'Google Sheets Adapter (Not Enabled)', 1],
  ['Route Data Table Action', 'List Existing Tables', 0],
  ['Route Data Table Action', 'List Project Tables', 1],
  ['Route Data Table Action', 'Find Rows', 2],
  ['Route Data Table Action', 'Find Existing Keys', 3],
  ['Route Data Table Action', 'Split Rows For Upsert', 4],
  ['Route Data Table Action', 'Find Rows To Update', 5],
  ['Route Data Table Action', 'List Test Tables', 6],
  ['List Existing Tables', 'Plan Missing Tables'],
  ['Plan Missing Tables', `Create Table ${TABLE_KEYS[0]}`],
  ...TABLE_KEYS.slice(1).map((k, i) => [`Create Table ${TABLE_KEYS[i]}`, `Create Table ${k}`]),
  [`Create Table ${TABLE_KEYS.at(-1)}`, 'Build Response'],
  ['List Project Tables', 'Build Response'],
  ['Find Rows', 'Apply Filter'],
  ['Apply Filter', 'Build Response'],
  ['Find Existing Keys', 'Plan New Rows'],
  ['Plan New Rows', 'Nothing To Insert?'],
  ['Nothing To Insert?', 'Build Response', 0],
  ['Nothing To Insert?', 'Insert Rows', 1],
  ['Insert Rows', 'Build Response'],
  ['Split Rows For Upsert', 'Upsert Rows'],
  ['Upsert Rows', 'Build Response'],
  ['Find Rows To Update', 'Prepare Row Updates'],
  ['Prepare Row Updates', 'Nothing To Update?'],
  ['Nothing To Update?', 'Build Response', 0],
  ['Nothing To Update?', 'Update Rows', 1],
  ['Update Rows', 'Build Response'],
  ['List Test Tables', 'Plan Test Table Drops'],
  ['Plan Test Table Drops', 'Nothing To Drop?'],
  ['Nothing To Drop?', 'Build Response', 0],
  ['Nothing To Drop?', 'Delete Test Table', 1],
  ['Delete Test Table', 'Build Response'],
];

export default workflow({
  id: IDS.WF00,
  name: NAMES.WF00,
  description:
    'Single storage interface. Input {action, table, payload, filter, options}. Validates against config/data-model.json, then routes to the Data Table adapter (Google Sheets adapter planned). Called by other workflows only.',
  nodes,
  edges,
  // No error workflow: a failure here fails the calling workflow, whose error workflow (WF-99) reports it once.
  // This also prevents a loop when WF-99 itself calls WF-00.
  settings: {},
});
