#!/usr/bin/env node
// Validate config/*.json against their JSON Schemas plus cross-file consistency rules.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { P, readJson } from './lib/project.mjs';

export const REQUIRED_TABS = ['Brand Settings', 'Campaigns', 'Audience Personas', 'Content Calendar', 'Generated Content', 'Creative Assets', 'Publishing Logs', 'Ad Analytics', 'Daily Performance'];

export function validateAll() {
  const errors = [];
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const docs = {};
  for (const name of ['brand', 'campaign', 'settings', 'data-model']) {
    const data = readJson(join(P.config, `${name}.json`));
    const schema = readJson(join(P.config, 'schemas', `${name}.schema.json`));
    docs[name] = data;
    const validate = ajv.compile(schema);
    if (!validate(data)) for (const e of validate.errors) errors.push(`${name}.json ${e.instancePath || '/'} ${e.message}${e.params?.allowedValue !== undefined ? ` (${JSON.stringify(e.params.allowedValue)})` : ''}`);
  }
  const { brand, campaign, settings } = docs;
  const model = docs['data-model'];

  // Cross-file rules
  if (campaign.brand_name !== brand.brand_name) errors.push(`campaign.brand_name "${campaign.brand_name}" != brand.brand_name "${brand.brand_name}"`);
  if (campaign.budget_total > settings.ads.budget_cap) errors.push(`campaign.budget_total ${campaign.budget_total} exceeds settings.ads.budget_cap ${settings.ads.budget_cap}`);
  if (campaign.budget_daily * campaign.duration_days > campaign.budget_total) errors.push('campaign.budget_daily x duration_days exceeds budget_total');
  if (campaign.guardrails.max_total_spend > settings.ads.budget_cap) errors.push('campaign.guardrails.max_total_spend exceeds settings.ads.budget_cap');
  if (campaign.timezone !== settings.timezone) errors.push('campaign.timezone != settings.timezone');
  if (settings.ai.model === settings.ai.fallback_model) errors.push('settings.ai.fallback_model must differ from model');

  // Data model integrity
  const tableKeys = new Set();
  const colIndex = new Map();
  for (const t of model.tables) {
    if (tableKeys.has(t.key)) errors.push(`data-model: duplicate table key ${t.key}`);
    tableKeys.add(t.key);
    const names = t.columns.map((c) => c.name);
    const dup = names.filter((n, i) => names.indexOf(n) !== i);
    if (dup.length) errors.push(`data-model: ${t.key} duplicate columns ${dup.join(', ')}`);
    const pks = t.columns.filter((c) => c.pk);
    if (pks.length !== 1) errors.push(`data-model: ${t.key} must have exactly one pk column (has ${pks.length})`);
    if (pks[0] && !pks[0].required) errors.push(`data-model: ${t.key} pk must be required`);
    colIndex.set(t.key, new Set(names));
  }
  for (const t of model.tables) for (const c of t.columns) {
    if (!c.fk) continue;
    const [ft, fc] = c.fk.split('.');
    if (!colIndex.has(ft) || !colIndex.get(ft).has(fc)) errors.push(`data-model: ${t.key}.${c.name} references missing ${c.fk}`);
    else if (!model.tables.find((x) => x.key === ft).columns.find((x) => x.name === fc).pk) errors.push(`data-model: ${t.key}.${c.name} must reference a pk (${c.fk})`);
  }
  const tabs = model.tables.map((t) => t.sheet_tab);
  for (const tab of REQUIRED_TABS) if (!tabs.includes(tab)) errors.push(`data-model: required sheet tab missing: ${tab}`);
  for (const t of model.tables) {
    for (const c of t.columns) {
      if (c.enum && c.example !== undefined && c.example !== null && c.example !== '' && !c.enum.includes(c.example)) errors.push(`data-model: ${t.key}.${c.name} example "${c.example}" not in enum`);
    }
  }

  // Template manifest
  const manifest = readJson(join(P.templates, 'manifest.json'));
  for (const f of Object.values(manifest.shared)) if (!existsSync(join(P.templates, f))) errors.push(`templates: shared file missing ${f}`);
  const assetTypes = model.tables.find((t) => t.key === 'creative_assets').columns.find((c) => c.name === 'asset_type').enum;
  for (const t of manifest.templates) {
    if (!existsSync(join(P.templates, t.file))) errors.push(`templates: ${t.id} file missing ${t.file}`);
    if (t.width !== 1080 || ![1350, 1920].includes(t.height)) errors.push(`templates: ${t.id} unexpected size ${t.width}x${t.height}`);
    if (!assetTypes.includes(t.asset_type)) errors.push(`templates: ${t.id} asset_type ${t.asset_type} not in data-model enum`);
  }
  return { errors, summary: { tables: model.tables.length, columns: model.tables.reduce((n, t) => n + t.columns.length, 0), templates: manifest.templates.length } };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { errors, summary } = validateAll();
  if (errors.length) {
    console.error(`Config validation FAILED (${errors.length}):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`Config validation OK — 4 config files, ${summary.tables} tables / ${summary.columns} columns, ${summary.templates} templates`);
}
