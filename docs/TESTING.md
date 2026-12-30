# Testing

## Commands

| Command | What it checks |
|---|---|
| `npm run validate` | JSON Schemas for `brand`, `campaign`, `settings` and `data-model`, plus cross-file rules (brand name matches, budget ≤ PKR 2,000 cap, daily × days ≤ total, one primary key per table, every foreign key points at a primary key, all 9 required tabs present, enum examples valid, template files and sizes valid) |
| `npm test` | Everything below (Node's built-in test runner, no extra framework) |
| `npm run render:samples` | Builds and renders the 8 sample creatives; fails on wrong PNG size; reports text overflow |
| `node scripts/gen-data-dictionary.mjs --check` | `docs/DATA_DICTIONARY.md` is up to date with `config/data-model.json` |
| `npm run build:workflows -- --check` | The workflow JSON matches its sources (`scripts/workflows/`, `workflows/src/`, `tests/workflows/src/`) |
| `npm run validate:workflows` | Static validation of every workflow file (see below) |
| `npm run import:workflows` | Validates, then imports `workflows/WF-*.json` inactive (`-- --tests` also imports the TEST harnesses) and checks nothing is active |
| `npm run test:workflows` | Live tests inside the n8n container with `n8n execute` (needs WF-00, and for WF-99 also WF-99 and the TEST child, **published**; see WORKFLOW_DESIGN §1) |
| `npm run catalog:nodes` | Refreshes `tests/fixtures/n8n-node-catalog.json` from the running container (after any n8n change) |

## Test suites (`tests/`)

| File | Covers |
|---|---|
| `config.test.mjs` | All configs valid. **Guardrail tests:** the schema rejects `auto_publish:true`, `require_approval:false`, `auto_launch:true`, a budget cap above 2,000, a wrong auth header, a generated path outside `.n8n-files`, a campaign budget of 2,001, `fabricated_results_allowed:true`, automatic ad launch, non-PKR currency, and a "finalized" brand that still has the placeholder name |
| `template-engine.test.mjs` | HTML escaping (script injection is neutralised), raw-partial allow-list, sections and inverted sections, unresolved-tag errors, brand CSS sanitisation, required-field and max-length errors, every fixture builds a script-free document with the correct size tag |
| `render.test.mjs` | Real Chromium render of every fixture → exact 1080×1350 / 1080×1920 PNGs, manifest SHA-256 matches, no layout warnings (skipped automatically if no Chromium is found) |
| `docs-consistency.test.mjs` | Data dictionary in sync; all required docs exist; WORKFLOW_DESIGN covers WF-00..08 and WF-99; compose mounts match `settings.paths` |
| `workflows.test.mjs` | Generated JSON in sync; every workflow passes static validation; the validator catches broken workflows (active, old node version, bad expression, missing node reference, dangling connection, error-workflow loop); WF-00 `Validate Request` accepts good rows and rejects 16 kinds of bad request; missing metrics stay `null` and a real `0` stays `0`; insert skips existing keys; only `test_<model table>` can be dropped; responses contain model columns only; WF-99 redacts 13 kinds of secret and contact detail, drops the stack trace, truncates to 1,000 characters, handles trigger errors and routes `TEST \|` workflows to `test_` tables. Code nodes run in a small n8n-like sandbox (`$input`, `$('Node')`). |
| `wf01.test.mjs` | SHA-256 helper equals `node:crypto` (incl. Urdu text and emoji); the JSON Schema checker agrees with `ajv` on the real configs and on broken copies; WF-01 `Validate Campaign Config` with the real config files: deterministic campaign ID and config hash, end date, rows ready for WF-00, brand flattening, placeholder warning, 11 kinds of invalid config, missing files; the test tag on rejections; WF-99 routing of tagged test-run errors. |
| `wf02.test.mjs` | The template strategy passes every strategy rule and covers all four services; the rules reject 13 kinds of problem (unknown segment/service, percentages, guarantees, client claims, case studies, missing reel, missing day, duplicate times, unknown pillar, bad persona reference, too few personas, bad time); input preparation and `ai_override`; campaign selection; the Gemini request (prompt filled from the file, model in the URL, no key anywhere); the Gemini node wiring (header auth, no credential shipped, 3 tries, error output to the template); parsing Gemini replies (valid, fenced, invalid JSON, invalid strategy, blocked/empty); fallback reasons; normalization (IDs, dates, persona links, nulls kept). |
| `wf03.test.mjs` | Template content for all 10 slots and every service/pillar/format combination passes the rules; the rules reject 21 kinds of fabricated claim or broken shape; input checks and pacing (never below 6 s); campaign checks; duplicate, skipped, interrupted and empty calendars; Gemini requests; good and bad AI replies per slot; loop wiring and stop conditions; the mock copy differs from WF-03 only in the Gemini call. |
| `repo-safety.test.mjs` | Git ignores `.env*`, `data/`, `backups/`, `secrets/`, OAuth/credential JSON files, keys, `node_modules`, generated output; it does **not** ignore project files; the n8n encryption key appears in no file Git would track |

## Workflow testing

1. **Static validation** (`scripts/validate-workflows.mjs`): JSON syntax; fixed 16-character ID; `active:false`; `executionOrder v1`; unique node names (no default names) and IDs; every node type exists and uses the **newest** `typeVersion` in the n8n 3.5.6 catalogue snapshot; every connection points at an existing node and a real output; no unconnected nodes; every `{{ }}` expression and every Code node compiles; every `$('Node')` reference exists; Execute Workflow calls name a known workflow and send exactly the inputs its trigger declares; error workflows exist and have an Error Trigger; WF-00/WF-99 have no error workflow; only WF-00 uses Data Table/Google Sheets nodes; Code nodes use no `require` or environment access; no pinned data; secret pattern scan.
2. **Offline logic tests** (`tests/workflows.test.mjs`): see the table above.
3. **Import**: `npm run import:workflows`, always inactive; re-import updates the same ID.
4. **Live tests** (`npm run test:workflows`): they must run **inside the n8n server**. `n8n execute` cannot load the Data Table module, and in non-manual runs n8n calls sub-workflows and error workflows only from their published version. The script therefore:
   1. checks the JSON is current and valid, and that all six workflows are imported;
   2. publishes, in dependency order, whichever of WF-00, WF-99, `TEST | WF-99 Failing Child`, the two TEST harnesses and `TEST | Live Test Runner` are not already published;
   3. waits until the runner webhook answers `ping`. It accepts requests only from 127.0.0.1/::1, so the script calls it from inside the container with `docker exec … wget`;
   4. runs `TEST | WF-00 Data Access Tests`: 33 requests (bootstrap twice, list_tables, insert, duplicate insert, upsert twice, a second campaign so filters must discriminate, get, exists ×2, missing-metric round trip, update of one row only, untouched second row, status filter, any-match, limit, update matching nothing, log, filtered list, 9 rejected requests, clean-up) against `test_` tables, which it drops at the start and at the end;
   5. runs `TEST | WF-99 Error Handler Test`: it creates `test_` tables, makes `TEST | WF-99 Failing Child` throw an error full of **fake** secrets (assembled at run time, so the repository holds no key-shaped strings), waits 10 s for WF-99, checks the stored `test_error_log` row is redacted and correctly keyed, and drops the test tables;
   6. runs `TEST | WF-01 Campaign Initialization Tests`: WF-01 eight times on `test_` tables (first run creates; second run is blocked as a duplicate; budget above PKR 2,000, a past start date, a missing start date, a 7-day duration and a non-awareness objective are rejected; a different campaign name creates a second campaign). It waits for WF-99, then checks the stored rows: exactly one row per campaign, correct values, brand settings flattened once, one execution-log record per successful run, and one redacted `test_error_log` row per rejected run. Finally it drops the test tables;
   7. runs `TEST | WF-02 AI Marketing Strategist Tests`: creates two campaigns with WF-01, then runs WF-02 six times: AI off (template strategy, 4 personas, 10 calendar items, status `strategy_ready`), a re-run (`already_exists`, nothing overwritten), AI on without a Gemini credential (falls back to the template and records why), and three rejected requests (missing campaign, malformed ID, unsupported `ai_override`), which WF-99 logs. It then checks the stored personas, calendar (IDs, dates inside the campaign, times, persona links, formats, no forbidden claims), strategy settings, campaign statuses and logs, and drops the test tables;
   8. runs `TEST | WF-03 AI Content Generator Tests`: four campaigns (WF-01), three plans (WF-02), then WF-03 with AI off (10 posts), a re-run (no duplicates), AI on without a credential (one attempt, then 10 template posts) and four rejected requests. A copy of WF-03 then calls `TEST | Mock Gemini Server` for 5 slots: 3 valid replies, one with fabricated claims and one that always answers 429, which proves the 6 s pacing, the retries and the per-slot fallback. Stored rows are checked again with the real content rules;
   9. unpublishes exactly what it published (a shell `trap`, so this also happens on failure or Ctrl-C) and checks the publish state matches what it was before.
5. **Without credentials**: `ai.enabled=false` → template-fallback paths are tested end-to-end. Google, Meta and Gemini paths are verified for structure only and reported as **"not tested: credential required"** until you create the credential.
6. **Test data rule**: fixtures are fictional, labelled `TEST`, and only ever written to `test_` tables. They never reach the real campaign tables, the presentation or any report.

The scripts read workflow state from the n8n database (read-only, the workflow table only) through `scripts/lib/n8n_state.py`, because every n8n CLI start takes about 6 s. The suites share the `test_` tables, so they run one after another.

## Latest results

Recorded in the phase reports (README status table). Results are never claimed for something that was not run.
