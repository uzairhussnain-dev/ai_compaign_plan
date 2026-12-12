#!/usr/bin/env node
// Saves node type -> available versions from the running n8n container, so
// validate-workflows can check node versions offline. Re-run after any n8n change.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/project.mjs';

const CONTAINER = process.env.N8N_CONTAINER || 'insta-campaign-n8n';
const sh = (cmd) => execFileSync('docker', ['exec', CONTAINER, 'sh', '-c', cmd], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const version = sh('n8n --version').trim();
const packages = [
  ['n8n-nodes-base', 'n8n-nodes-base'],
  ['@n8n/n8n-nodes-langchain', 'n8n-nodes-langchain'],
];
const nodes = {};
for (const [prefix, dir] of packages) {
  const file = sh(`find /usr/local/lib/node_modules/n8n -path "*${dir}/dist/types/nodes.json" 2>/dev/null | head -1`).trim();
  if (!file) continue;
  for (const n of JSON.parse(sh(`cat "${file}"`))) {
    const type = `${prefix}.${n.name.replace(/^.*\./, '')}`;
    const versions = [...new Set([...(nodes[type] || []), ...[].concat(n.version)])].sort((a, b) => a - b);
    nodes[type] = versions;
  }
}
const out = { n8n_version: version, generated_at: new Date().toISOString().slice(0, 10), node_count: Object.keys(nodes).length, nodes };
writeFileSync(join(ROOT, 'tests/fixtures/n8n-node-catalog.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`Saved ${out.node_count} node types for n8n ${version}`);
