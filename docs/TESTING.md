# Testing

## Commands

| Command | What it checks |
|---|---|
| `npm run validate` | JSON Schemas for `brand`, `campaign`, `settings` and `data-model`, plus cross-file rules (brand name matches, budget ≤ PKR 2,000 cap, daily × days ≤ total, one primary key per table, every foreign key points at a primary key, all 9 required tabs present, enum examples valid, template files and sizes valid) |
| `npm test` | Everything below (Node's built-in test runner, no extra framework) |
| `npm run render:samples` | Builds and renders the 8 sample creatives; fails on wrong PNG size; reports text overflow |
| `node scripts/gen-data-dictionary.mjs --check` | `docs/DATA_DICTIONARY.md` is up to date with `config/data-model.json` |

## Test suites (`tests/`)

| File | Covers |
|---|---|
| `config.test.mjs` | All configs valid. **Guardrail tests:** the schema rejects `auto_publish:true`, `require_approval:false`, `auto_launch:true`, a budget cap above 2,000, a wrong auth header, a generated path outside `.n8n-files`, a campaign budget of 2,001, `fabricated_results_allowed:true`, automatic ad launch, non-PKR currency, and a "finalized" brand that still has the placeholder name |
| `template-engine.test.mjs` | HTML escaping (script injection is neutralised), raw-partial allow-list, sections and inverted sections, unresolved-tag errors, brand CSS sanitisation, required-field and max-length errors, every fixture builds a script-free document with the correct size tag |
| `render.test.mjs` | Real Chromium render of every fixture → exact 1080×1350 / 1080×1920 PNGs, manifest SHA-256 matches, no layout warnings (skipped automatically if no Chromium is found) |
| `docs-consistency.test.mjs` | Data dictionary in sync; all required docs exist; WORKFLOW_DESIGN covers WF-00..08 and WF-99; compose mounts match `settings.paths` |
| `repo-safety.test.mjs` | Git ignores `.env*`, `data/`, `backups/`, `secrets/`, OAuth/credential JSON files, keys, `node_modules`, generated output; it does **not** ignore project files; the n8n encryption key appears in no file Git would track |

## Workflow testing (Phase 3–4)

1. **Static validation** (`scripts/validate-workflows.mjs`, Phase 3): JSON syntax; unique node names and IDs; every connection points at an existing node and output; every node type and `typeVersion` exists in this instance's n8n 3.5.6 catalogue (read from the container); required parameters present; `active:false`; `settings.errorWorkflow` set; no hardcoded secrets (pattern scan); credentials referenced by name only.
2. **Import**: CLI import into n8n, inactive.
3. **Execution**: each workflow has a Manual Trigger test path, run with `n8n execute --id <id>` inside the container, writing to isolated `test_` Data Tables (input `table_prefix:"test_"`), which are deleted afterwards.
4. **Without credentials**: `ai.enabled=false` → template-fallback paths are tested end-to-end. Google, Meta and Gemini paths are verified for structure only and reported as **"not tested: credential required"** until you create the credential.
5. **Test data rule**: fixtures with metrics are fictional, labelled `TEST`, and only ever written to `test_` tables. They never reach the real campaign tables, the presentation or any report.

## Latest results

Recorded in the phase reports (README status table). Results are never claimed for something that was not run.
