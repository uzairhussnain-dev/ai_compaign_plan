#!/usr/bin/env node
// Static validation of n8n workflow JSON (workflows/ and tests/workflows/):
// structure, node types and newest versions (from the n8n 3.5.6 catalogue snapshot),
// connections, expression and Code-node syntax, node references, cross-workflow
// references, project conventions, and a secret scan. Exit code 1 on any error.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { ROOT } from './lib/project.mjs';

const CATALOG = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/n8n-node-catalog.json'), 'utf8'));
const DIRS = ['workflows', 'tests/workflows'];
const TRIGGER_TYPES = new Set([
  'n8n-nodes-base.executeWorkflowTrigger',
  'n8n-nodes-base.errorTrigger',
  'n8n-nodes-base.manualTrigger',
  'n8n-nodes-base.scheduleTrigger',
  'n8n-nodes-base.formTrigger',
  'n8n-nodes-base.webhook',
]);
const DEFAULT_NAME = /^(Code|If|Switch|Set|Edit Fields|Merge|HTTP Request|Execute Workflow|Data table|Wait|Split Out|Stop and Error|When Executed by Another Workflow|Error Trigger|Read\/Write Files from Disk|Extract from File)\s*\d*$/;
const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z_-]{35}/,
  /ya29\.[0-9A-Za-z_-]{20,}/,
  /EAA[A-Za-z0-9]{30,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /gh[pousr]_[A-Za-z0-9]{30,}/,
  /sk-[A-Za-z0-9]{30,}/,
  /"(?:apiKey|api_key|accessToken|access_token|password|clientSecret)"\s*:\s*"[^"={][^"]{7,}"/,
];

export function listWorkflowFiles() {
  return DIRS.flatMap((d) => {
    const dir = join(ROOT, d);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => join(dir, f));
  });
}

// Split an n8n parameter string ("={{ a }} text {{ b }}") into its {{ }} segments.
export function expressionSegments(value) {
  const segs = [];
  let i = 0;
  while ((i = value.indexOf('{{', i)) !== -1) {
    let depth = 0;
    let j = i + 2;
    let found = -1;
    let quote = null;
    for (; j < value.length; j++) {
      const ch = value[j];
      if (quote) {
        if (ch === '\\') j++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') quote = ch;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        if (depth === 0 && value[j + 1] === '}') {
          found = j;
          break;
        }
        depth--;
      }
    }
    if (found === -1) {
      segs.push({ error: `unclosed {{ at position ${i}` });
      break;
    }
    segs.push({ code: value.slice(i + 2, found).trim() });
    i = found + 2;
  }
  return segs;
}

const nodeRefs = (code) => [...code.matchAll(/\$\(\s*(['"])((?:(?!\1).)+)\1\s*\)/g)].map((m) => m[2]);

function walkStrings(obj, path, fn) {
  if (typeof obj === 'string') return fn(obj, path);
  if (Array.isArray(obj)) return obj.forEach((v, i) => walkStrings(v, `${path}[${i}]`, fn));
  if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) walkStrings(v, path ? `${path}.${k}` : k, fn);
}

function outputCount(node) {
  // "On error: continue (using error output)" adds an extra output after the normal ones.
  const extra = node.onError === 'continueErrorOutput' ? 1 : 0;
  return baseOutputCount(node) + extra;
}

function baseOutputCount(node) {
  if (node.type === 'n8n-nodes-base.if' || node.type === 'n8n-nodes-base.splitInBatches') return 2;
  if (node.type === 'n8n-nodes-base.switch') {
    const p = node.parameters || {};
    if (p.mode === 'expression') return p.numberOutputs ?? 4;
    const n = p.rules?.values?.length ?? 0;
    return n + (p.options?.fallbackOutput === 'extra' ? 1 : 0);
  }
  return 1;
}

export function validateWorkflow(wf, file, allWorkflows) {
  const errors = [];
  const warnings = [];
  const E = (m) => errors.push(m);
  if (typeof wf.id !== 'string' || !/^[A-Za-z0-9]{16}$/.test(wf.id)) E(`id "${wf.id}" is not 16 alphanumeric characters`);
  if (typeof wf.name !== 'string' || !wf.name) E('missing name');
  if (wf.active !== false) E('workflow must be inactive (active: false)');
  if (wf.settings?.executionOrder !== 'v1') E('settings.executionOrder must be v1');
  if (!Array.isArray(wf.nodes) || wf.nodes.length === 0 || !wf.connections || typeof wf.connections !== 'object') {
    E('missing nodes or connections');
    return { errors, warnings };
  }

  const isTest = /^TEST \|/.test(wf.name);
  if (!isTest && !/^WF-\d\d \| .+/.test(wf.name)) E(`name "${wf.name}" does not follow "WF-NN | Title"`);

  const byName = new Map();
  const ids = new Set();
  for (const n of wf.nodes) {
    const where = `node "${n.name}"`;
    if (byName.has(n.name)) E(`duplicate node name "${n.name}"`);
    byName.set(n.name, n);
    if (ids.has(n.id)) E(`duplicate node id ${n.id}`);
    ids.add(n.id);
    if (DEFAULT_NAME.test(n.name)) E(`${where} keeps a default name; use verb + object`);
    const versions = CATALOG.nodes[n.type];
    if (!versions) E(`${where}: type ${n.type} is not installed in n8n ${CATALOG.n8n_version}`);
    else if (n.typeVersion !== versions[versions.length - 1]) E(`${where}: ${n.type} v${n.typeVersion} is not the newest (v${versions[versions.length - 1]})`);
    if (!Array.isArray(n.position) || n.position.length !== 2 || !n.position.every(Number.isFinite)) E(`${where}: bad position`);
    if (!n.parameters || typeof n.parameters !== 'object') E(`${where}: missing parameters`);
    if (n.credentials) {
      for (const [k, c] of Object.entries(n.credentials)) {
        const extra = Object.keys(c || {}).filter((x) => !['id', 'name'].includes(x));
        if (extra.length) E(`${where}: credential ${k} carries fields other than id/name`);
        if (!c || typeof c.name !== 'string' || !c.name) E(`${where}: credential ${k} must be referenced by name`);
        // n8n refuses to publish a workflow whose credential reference does not resolve.
        if (!c || typeof c.id !== 'string' || !c.id) E(`${where}: credential ${k} has no id; n8n will not publish this workflow (leave the credential out until it exists)`);
      }
    }
    if (n.disabled) warnings.push(`${where} is disabled`);
    if (n.type === 'n8n-nodes-base.dataTable' && wf.id !== 'Wf00DataAccess01') E(`${where}: only WF-00 may use the Data Table node`);
    if (n.type === 'n8n-nodes-base.googleSheets' && wf.id !== 'Wf00DataAccess01') E(`${where}: only WF-00 may use the Google Sheets node`);
    // n8n silently ignores an expression for the whole filter list (fixed collection):
    // the node would then match every row. Only a list of entries works.
    if (n.type === 'n8n-nodes-base.dataTable' && typeof n.parameters.filters?.conditions === 'string') {
      E(`${where}: filters.conditions is an expression; n8n ignores it and matches every row. Use a list of entries or filter in code`);
    }
    if (n.type === 'n8n-nodes-base.dataTable' && typeof n.parameters.columns?.column === 'string') {
      E(`${where}: columns.column is an expression; n8n ignores it and creates a table without columns`);
    }
    // n8n's publish check needs at least one static filter entry where conditions are required.
    if (n.type === 'n8n-nodes-base.dataTable' && n.parameters.resource !== 'table' && ['update', 'upsert', 'deleteRows'].includes(n.parameters.operation)) {
      const c = n.parameters.filters?.conditions;
      if (!Array.isArray(c) || c.length === 0) E(`${where}: ${n.parameters.operation} needs filters.conditions as a list with at least one entry (an expression for the whole list fails n8n's publish check)`);
    }
    if (n.type === 'n8n-nodes-base.webhook') {
      if (!n.webhookId) E(`${where}: webhook needs a webhookId`);
      if ((n.parameters.authentication ?? 'none') === 'none' && !n.parameters.options?.ipWhitelist) E(`${where}: webhook without authentication must restrict callers with options.ipWhitelist`);
      if (!isTest) E(`${where}: webhooks are only allowed in TEST workflows until a phase approves them`);
    }

    // Expressions
    walkStrings(n.parameters, '', (s, path) => {
      if (!s.startsWith('=')) return;
      for (const seg of expressionSegments(s)) {
        if (seg.error) {
          E(`${where} ${path}: ${seg.error}`);
          continue;
        }
        try {
          new vm.Script(`(function(){ return (${seg.code}\n); })`);
        } catch (e) {
          E(`${where} ${path}: expression syntax error: ${e.message} in {{ ${seg.code} }}`);
        }
        for (const ref of nodeRefs(seg.code)) if (!wf.nodes.some((x) => x.name === ref)) E(`${where} ${path}: references missing node "${ref}"`);
      }
    });

    // Code nodes
    if (n.type === 'n8n-nodes-base.code') {
      const code = n.parameters.jsCode;
      if (typeof code !== 'string' || !code.trim()) E(`${where}: empty jsCode`);
      else {
        try {
          new vm.Script(`(async function(){\n${code}\n})`);
        } catch (e) {
          E(`${where}: JavaScript syntax error: ${e.message}`);
        }
        for (const ref of nodeRefs(code)) if (!byName.has(ref) && !wf.nodes.some((x) => x.name === ref)) E(`${where}: code references missing node "${ref}"`);
        if (/\brequire\s*\(/.test(code)) E(`${where}: require() is not allowed in Code nodes on this instance`);
        if (/\$env\b|process\.env/.test(code)) E(`${where}: environment access is blocked on this instance`);
      }
      if (n.parameters.mode && n.parameters.mode !== 'runOnceForAllItems' && n.parameters.mode !== 'runOnceForEachItem') E(`${where}: bad Code mode`);
    }

    // Sub-workflow calls
    if (n.type === 'n8n-nodes-base.executeWorkflow') {
      const target = n.parameters.workflowId?.value;
      if (n.parameters.source !== 'database') E(`${where}: source must be database`);
      const child = allWorkflows.get(target);
      if (!child) E(`${where}: calls unknown workflow id "${target}"`);
      else {
        if (n.parameters.workflowId.cachedResultName && n.parameters.workflowId.cachedResultName !== child.name) E(`${where}: cached name "${n.parameters.workflowId.cachedResultName}" != "${child.name}"`);
        const trig = child.nodes.find((x) => x.type === 'n8n-nodes-base.executeWorkflowTrigger');
        if (!trig) E(`${where}: target "${child.name}" has no Execute Workflow Trigger`);
        else if (trig.parameters.inputSource === 'workflowInputs') {
          const declared = (trig.parameters.workflowInputs?.values || []).map((v) => v.name).sort();
          const sent = Object.keys(n.parameters.workflowInputs?.value || {}).sort();
          const schema = (n.parameters.workflowInputs?.schema || []).map((s) => s.id).sort();
          if (JSON.stringify(declared) !== JSON.stringify(sent)) E(`${where}: inputs ${JSON.stringify(sent)} != declared ${JSON.stringify(declared)}`);
          if (JSON.stringify(declared) !== JSON.stringify(schema)) E(`${where}: input schema ${JSON.stringify(schema)} != declared ${JSON.stringify(declared)}`);
        } else if (n.parameters.workflowInputs) {
          E(`${where}: target accepts all data, so workflowInputs must be omitted`);
        }
      }
    }
  }

  // Connections
  const incoming = new Map([...byName.keys()].map((k) => [k, 0]));
  for (const [from, conn] of Object.entries(wf.connections)) {
    const src = byName.get(from);
    if (!src) {
      E(`connection from missing node "${from}"`);
      continue;
    }
    const outs = conn.main || [];
    if (outs.length > outputCount(src)) E(`node "${from}" uses output ${outs.length - 1} but has ${outputCount(src)} output(s)`);
    for (const out of outs) {
      for (const c of out || []) {
        if (!byName.has(c.node)) E(`connection "${from}" -> missing node "${c.node}"`);
        else incoming.set(c.node, incoming.get(c.node) + 1);
        if (c.type !== 'main') E(`connection "${from}" -> "${c.node}" has type ${c.type}`);
      }
    }
    for (const key of Object.keys(conn)) if (key !== 'main') warnings.push(`node "${from}" has non-main connections (${key})`);
  }
  const triggers = wf.nodes.filter((n) => TRIGGER_TYPES.has(n.type));
  if (triggers.length === 0) E('no trigger node');
  for (const n of wf.nodes) {
    const isTrigger = TRIGGER_TYPES.has(n.type);
    if (isTrigger && incoming.get(n.name) > 0) E(`trigger "${n.name}" has incoming connections`);
    if (!isTrigger && incoming.get(n.name) === 0) E(`node "${n.name}" is not connected to anything upstream`);
  }
  for (const n of wf.nodes) {
    const outs = wf.connections[n.name]?.main || [];
    const hasOut = outs.some((o) => o && o.length);
    if (!hasOut && n.type !== 'n8n-nodes-base.stopAndError' && n.name !== lastNodeName(wf)) warnings.push(`node "${n.name}" has no outgoing connection`);
  }

  // Settings
  const ew = wf.settings.errorWorkflow;
  if (['Wf00DataAccess01', 'Wf99ErrorHandler'].includes(wf.id) && ew) E('WF-00 and WF-99 must not have an error workflow (prevents loops)');
  if (ew && !allWorkflows.has(ew)) E(`errorWorkflow "${ew}" is not a known workflow`);
  if (ew && allWorkflows.has(ew) && !allWorkflows.get(ew).nodes.some((x) => x.type === 'n8n-nodes-base.errorTrigger')) E(`errorWorkflow "${ew}" has no Error Trigger`);

  // Secrets
  const text = JSON.stringify(wf);
  for (const p of SECRET_PATTERNS) if (p.test(text)) E(`possible secret matching ${p}`);
  if (wf.pinData && Object.keys(wf.pinData).length) E('pinData must be empty (it can hold real data)');

  return { errors, warnings, stats: { nodes: wf.nodes.length, connections: Object.values(wf.connections).flatMap((c) => (c.main || []).flat()).length, triggers: triggers.map((t) => t.type) } };
}

function lastNodeName(wf) {
  return wf.nodes.find((n) => n.name === 'Build Response' || n.name === 'Log Error via WF-00' || n.name === 'Check Results' || n.name === 'Report Result' || n.name === 'Throw Simulated Error')?.name;
}

export function validateAllWorkflows() {
  const files = listWorkflowFiles();
  const parsed = [];
  const results = [];
  for (const f of files) {
    try {
      parsed.push({ file: f, wf: JSON.parse(readFileSync(f, 'utf8')) });
    } catch (e) {
      results.push({ file: relative(ROOT, f), errors: [`invalid JSON: ${e.message}`], warnings: [] });
    }
  }
  const all = new Map(parsed.map((p) => [p.wf.id, p.wf]));
  const seenIds = new Map();
  const seenNames = new Map();
  for (const { file, wf } of parsed) {
    const r = validateWorkflow(wf, file, all);
    if (seenIds.has(wf.id)) r.errors.push(`id ${wf.id} also used by ${seenIds.get(wf.id)}`);
    if (seenNames.has(wf.name)) r.errors.push(`name "${wf.name}" also used by ${seenNames.get(wf.name)}`);
    seenIds.set(wf.id, relative(ROOT, file));
    seenNames.set(wf.name, relative(ROOT, file));
    results.push({ file: relative(ROOT, file), id: wf.id, name: wf.name, ...r });
  }
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = validateAllWorkflows();
  let errs = 0;
  for (const r of results) {
    errs += r.errors.length;
    const status = r.errors.length ? 'FAIL' : 'OK  ';
    console.log(`${status} ${r.file}  ${r.id ?? ''}  "${r.name ?? ''}"  nodes=${r.stats?.nodes ?? '?'} connections=${r.stats?.connections ?? '?'}`);
    for (const e of r.errors) console.log(`     error: ${e}`);
    for (const w of r.warnings) console.log(`     warning: ${w}`);
  }
  console.log(`\n${results.length} workflow file(s), ${errs} error(s), node catalogue n8n ${CATALOG.n8n_version}`);
  process.exit(errs ? 1 : 0);
}
