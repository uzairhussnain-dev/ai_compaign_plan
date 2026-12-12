#!/usr/bin/env node
// Generate docs/DATA_DICTIONARY.md from config/data-model.json (single source of truth).
//   npm run docs:data            write the file
//   node scripts/gen-data-dictionary.mjs --check   exit 1 if the file is out of date
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { P, readJson } from './lib/project.mjs';

const esc = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function generate() {
  const m = readJson(join(P.config, 'data-model.json'));
  const L = [];
  L.push('# Data Dictionary', '');
  L.push('> **Generated file** — edit `config/data-model.json`, then run `npm run docs:data`. Tests fail if this file is out of date.', '');
  L.push('Backend: n8n Data Tables during development (table name = `settings.data.table_prefix` + key, e.g. `mkt_campaigns`). The same columns map 1:1 to Google Sheets tabs when `settings.data.backend` is `google_sheets`. All reads/writes go through **WF-00 | Data Access**.', '');
  L.push('## Conventions', '');
  for (const [k, v] of Object.entries(m.conventions)) L.push(`- **${k.replace(/_/g, ' ')}**: ${v}`);
  L.push('');
  L.push('## Tables', '');
  L.push('| # | Sheet tab | Data Table key | Primary key | Purpose |', '|---|---|---|---|---|');
  m.tables.forEach((t, i) => L.push(`| ${i + 1} | ${t.sheet_tab}${t.system ? ' *(supporting)*' : ''} | \`${t.key}\` | \`${t.columns.find((c) => c.pk).name}\` | ${esc(t.description)} |`));
  L.push('');
  L.push('## Relationships', '', '```mermaid', 'erDiagram');
  const rels = [];
  for (const t of m.tables) for (const c of t.columns) if (c.fk) { const [ft] = c.fk.split('.'); rels.push(`  ${ft} ||--o{ ${t.key} : "${c.name}"`); }
  L.push(...[...new Set(rels)], '```', '');
  L.push('| From column | References | Cardinality |', '|---|---|---|');
  for (const t of m.tables) for (const c of t.columns) if (c.fk) L.push(`| \`${t.key}.${c.name}\` | \`${c.fk}\` | many-to-one${c.required ? '' : ' (optional)'} |`);
  L.push('');
  for (const t of m.tables) {
    L.push(`## ${t.sheet_tab} (\`${t.key}\`)${t.system ? ' — supporting table' : ''}`, '', t.description, '');
    L.push('| Column | Type | Req. | Key | Validation / rule | Example |', '|---|---|---|---|---|---|');
    for (const c of t.columns) {
      const key = c.pk ? 'PK' : c.fk ? `FK → \`${c.fk}\`` : '';
      const rule = [c.enum ? `one of: ${c.enum.map((e) => `\`${e}\``).join(', ')}` : '', c.rule || '', c.json ? '(JSON string)' : ''].filter(Boolean).join('; ');
      const ex = c.example === null ? '*(empty)*' : c.example === '' ? '' : `\`${esc(typeof c.example === 'string' ? c.example : JSON.stringify(c.example))}\``;
      L.push(`| \`${c.name}\` | ${c.type} | ${c.required ? 'yes' : ''} | ${key} | ${esc(rule)} | ${ex} |`);
    }
    L.push('');
    const example = Object.fromEntries(t.columns.map((c) => [c.name, c.example ?? null]));
    L.push('<details><summary>Example record</summary>', '', '```json', JSON.stringify(example, null, 2), '```', '', '</details>', '');
  }
  L.push('## KPI formulas (used by WF-07)', '');
  L.push('All formulas return **empty (unavailable)** when an input is missing or a denominator is 0. They never substitute 0 or an estimate.', '');
  L.push('| KPI | Formula | Notes |', '|---|---|---|');
  const kpis = [
    ['Engagement rate (by reach)', 'post_engagement ÷ reach × 100', 'Primary engagement KPI for an awareness campaign'],
    ['Engagement rate (by impressions)', 'post_engagement ÷ impressions × 100', ''],
    ['CTR (link)', 'link_clicks ÷ impressions × 100', ''],
    ['CPM', 'amount_spent ÷ impressions × 1,000', 'PKR per 1,000 impressions'],
    ['CPC (link)', 'amount_spent ÷ link_clicks', 'PKR'],
    ['Cost per result', 'amount_spent ÷ results', 'Only when results > 0 and result_type is known; Meta’s own figure is kept separately as cost_per_result_reported'],
    ['Frequency', 'impressions ÷ reach', ''],
    ['Budget used', 'cumulative_spend ÷ budget_total × 100', 'Budget cap PKR 2,000 (settings.ads.budget_cap)'],
    ['Data completeness', 'complete = all KPI inputs present; partial = some; missing = none', 'Listed per day in missing_fields'],
  ];
  for (const k of kpis) L.push(`| ${k[0]} | ${k[1]} | ${k[2]} |`);
  L.push('');
  return L.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = join(P.docs, 'DATA_DICTIONARY.md');
  const md = generate();
  if (process.argv.includes('--check')) {
    const cur = existsSync(out) ? readFileSync(out, 'utf8') : '';
    if (cur !== md) { console.error('docs/DATA_DICTIONARY.md is out of date — run npm run docs:data'); process.exit(1); }
    console.log('docs/DATA_DICTIONARY.md is up to date');
  } else {
    writeFileSync(out, md);
    console.log(`Wrote ${out}`);
  }
}
