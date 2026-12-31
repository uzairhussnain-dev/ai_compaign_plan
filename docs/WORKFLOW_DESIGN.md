# Workflow Design

Specification for the ten n8n workflows.

| Workflow | Status |
|---|---|
| WF-00 Data Access, WF-99 Error Handler | **Built (Phase 3)**: `workflows/WF-00-data-access.json`, `workflows/WF-99-error-handler.json`, imported inactive |
| WF-01 Campaign Initialization | **Built (Phase 3)**: `workflows/WF-01-campaign-initialization.json`, imported inactive into your original ID `Di9njXxf9J5ODYGa` |
| WF-02 AI Marketing Strategist | **Built (Phase 3)**: `workflows/WF-02-ai-marketing-strategist.json` (ID `Wf02Strategist01`), imported inactive |
| WF-03 AI Content Generator | **Built (Phase 3)**: `workflows/WF-03-ai-content-generator.json` (ID `Wf03ContentGen01`), imported inactive |
| WF-04 Creative Generator | **Built (Phase 3)**: `workflows/WF-04-creative-generator.json` (ID `Wf04CreativeGen1`), imported inactive |
| WF-05 Content Approval and Publishing | **Built (Phase 3)**: `workflows/WF-05-content-approval-publishing.json` (ID `Wf05ApprovePost1`), imported inactive |
| WF-06 Ad Performance Monitoring | **Built (Phase 3)**: `workflows/WF-06-ad-performance.json` (ID `Wf06AdResults001`), imported inactive |
| WF-07, WF-08 | Designed, not yet built |

The JSON is generated: Code-node JavaScript lives in `workflows/src/`, node layout in `scripts/workflows/*.mjs`, and `npm run build:workflows` writes the JSON (`--check` fails if it drifts). Do not hand-edit the JSON; edit the sources and rebuild.

## 1. Conventions (all workflows)

| Topic | Rule |
|---|---|
| Names | `WF-NN \| Title` (e.g. `WF-01 \| Campaign Initialization`). File: `workflows/WF-NN-kebab-title.json`. |
| Node names | Verb + object, e.g. `Validate Campaign Input`, `Check Campaign Exists`, `Call Gemini API`. No default names such as `Code1`. |
| Node versions | The newest version available in n8n 3.5.6 (deprecated versions are blocked on this instance). Checked against the instance's node catalogue in Phase 4. |
| Activation | Every workflow is imported **inactive**. Nothing runs on a schedule unless you turn it on. |
| Settings | `executionOrder: v1`, `errorWorkflow: Wf99ErrorHandler` (except WF-00 and WF-99, see below), `saveDataErrorExecution: all`, `saveManualExecutions: true`, `callerPolicy: workflowsFromSameOwner`, timezone `Asia/Karachi`. |
| IDs | Fixed 16-character IDs in the JSON (`Wf00DataAccess01`, `Wf99ErrorHandler`, …), so workflows can reference each other and a re-import updates the same workflow. WF-01 keeps its existing ID `Di9njXxf9J5ODYGa`. |
| Publication (n8n 3.x) | In automatic and CLI runs, n8n calls sub-workflows and error workflows only from their **published** (active) version. Manual runs from the editor use the draft. So WF-00 must be published before WF-01…08 can call it automatically, and WF-99 must be published before it receives errors. Publishing WF-00/WF-99 starts no listener (no schedule, no webhook); it only makes them callable. Nothing is published without your approval. |
| Triggers | Each workflow has (a) an **Execute Workflow Trigger** with a declared input schema, so other workflows and tests can call it, and (b) a **Manual Trigger** test path that reads its defaults from `config/` or from the database. User-facing steps add a **Form Trigger** (WF-01 setup, WF-05 approval, WF-06 CSV upload). |
| Config | Read with **Read/Write Files from Disk** → **Extract from File** (JSON) from `/home/node/.n8n-files/config/`. Workflows never read environment variables (blocked). |
| Data | Only through **WF-00 \| Data Access** (Execute Workflow node). No workflow calls the Data Table or Google Sheets nodes directly. |
| Credentials | Referenced by **name** (see §13). Export files contain no secrets. |
| Input validation | The first Code node after a trigger validates input and returns `{ok:false, errors:[…]}`, which goes to a **Stop and Error** node with a readable message. |
| Logging | `execution_log` rows for `started`, `done`, `skipped_duplicate`, `fallback_used` and `warning`, through WF-00 (operation `log`). |
| Retries | HTTP nodes: `retryOnFail` on, 3 tries, 5,000 ms apart, timeout from `settings.ai.timeout_ms`. Never unlimited. |
| Response | Every workflow ends with one summary item: `{ ok, workflow, status, ids, counts, warnings }`. |
| Test isolation | Optional input `table_prefix` (default `settings.data.table_prefix` = `mkt_`). Tests use `test_` and delete their tables afterwards. |

### Shared Code-node helpers

These are copied into the Code nodes that need them (Code nodes cannot import project files). The source of truth lives in `scripts/lib/`:

| Helper | Purpose |
|---|---|
| `nowPk()` | ISO timestamp in Asia/Karachi (`+05:00`) |
| `makeId(prefix, parts)` | Deterministic IDs (`CMP-…`, `CAL-…`, `CNT-…`), using the SHA-256 from a **Crypto** node |
| `validate(obj, rules)` | Small required/type/enum/length validator that returns readable errors |
| `parseModelJson(text)` | Strips code fences, `JSON.parse`, and returns `{ok, value, error}` |
| `renderTemplate` / `buildCreative` | From `scripts/lib/template-engine.cjs` (WF-04 only) |
| `contentChecks(content, brand)` | Rule-based quality checks (§5) |

## 2. WF-00 | Data Access (platform)

**Purpose:** the only workflow that touches storage, so Google Sheets can be added later without changing WF-01…WF-08.
**File:** `workflows/WF-00-data-access.json` · **ID:** `Wf00DataAccess01` · **Sources:** `workflows/src/wf-00/`, `scripts/workflows/wf-00-data-access.mjs`

| | |
|---|---|
| Trigger | Execute Workflow Trigger (v1.3) with declared inputs `action` (string), `table` (string), `payload` (any), `filter` (any), `options` (any). One request per call; many rows go in `payload`. |
| Actions | `bootstrap` (create missing tables from `config/data-model.json`), `list_tables`, `get` (by primary key), `list` (filter, limit ≤ 1,000), `exists`, `insert` (skips keys that already exist), `upsert` (matches the primary key), `update` (filter required, primary key unchangeable), `log` (writes `execution_log`, fills `log_id`, `level`, `logged_at`), `drop_test_tables` (only with prefix `test_`, only tables named `test_<model table>`). |
| `filter` | `{column: value}` (equality; `null` matches empty) or `[{column, condition, value}]` with `eq, neq, gt, gte, lt, lte, like, ilike, isEmpty, isNotEmpty`. `options.match`: `all` (default) or `any`. SQL-like: an empty cell matches only `isEmpty`/`isNotEmpty`, never a comparison. `like`/`ilike` use `%` and `_`. |
| Filtering (how) | n8n 3.5.6 silently ignores an expression for a Data Table node's whole filter list (it would match **every** row) and for a "Create table" column list. So reads fetch the table and filter in the shared Code function `workflows/src/wf-00/_filter-rows.js` (also what a Sheets adapter will use), updates change rows selected by their internal `id`, upsert uses one static filter entry on the primary key, and each table has its own Create node with static columns from the data model. The validator rejects the broken forms. Suitable for this project's table sizes (hundreds to a few thousand rows). |
| `options` | `table_prefix` (default `settings.data.table_prefix` = `mkt_`; tests use `test_`), `limit`, `match`. |
| Layers | `Read Config Files` + `Parse Config JSON` → **`Validate Request`** (backend-independent: table and columns exist, types, enums, required fields, JSON columns serialized, duplicate keys in one request) → `Is Request Valid?` (no → **Stop and Error** with every problem listed) → **`Route by Backend`** (`settings.data.backend`) → **Data Table adapter** (`Route Data Table Action` → Data Table v1.1 nodes, table addressed by name `<prefix><table>`) or **Google Sheets adapter** (placeholder that stops with a clear message) → **`Build Response`** (same shape for every action and backend). |
| Response | `{ ok, action, table, backend, table_prefix, physical_table, rows, count, warnings }` plus `row`/`found` (get), `exists`, `created`/`existing`/`drift` (bootstrap), `tables`/`missing` (list_tables), `skipped_duplicates` (insert), `dropped`. Rows contain exactly the data-model columns; n8n's `id`, `createdAt`, `updatedAt` are removed. |
| Missing values | Absent or blank values are stored and returned as `null`; blank number cells (`""`) become `null`, never `0`. A real `0` stays `0`. Columns a caller does not send are not invented. |
| Dates | Never left to the server's timezone (the container runs in Asia/Karachi, and Data Tables read a bare `2099-12-15` as local midnight, i.e. the 14th in UTC). Convention from the data model: date columns named `*_date` are **calendar days**, all other date columns are **timestamps**. WF-00 stores calendar days as UTC midnight and timestamps as UTC instants (a timestamp without an offset means Asia/Karachi), and returns `*_date` values as `YYYY-MM-DD` and timestamps as ISO 8601 in `+05:00`. Filters compare the same instants. A test checks every `*_date` column's example is `YYYY-MM-DD` and no other date column's is. |
| Idempotency | `insert` skips existing keys and reports them; `upsert` matches on the primary key; `bootstrap` creates only missing tables and reports column drift without altering tables. |
| Errors | Invalid requests are rejected before any write. WF-00 has **no error workflow**: a failure fails the calling workflow, and the caller's error workflow (WF-99) reports it once. This also means WF-99 → WF-00 can never loop. |
| Adding Google Sheets (Phase 5) | Add a branch on output `google_sheets` of `Route by Backend` that takes the same normalized request (`physical_table`/`sheet_tab`, `pk`, `rows`, `conditions`) and feeds `Build Response`. `Validate Request`, `Build Response` and all callers stay unchanged. |
| Credentials | None for Data Tables. `Google Sheets (OAuth2)` only when the Sheets branch is built. |
| Tests | Offline: `tests/workflows.test.mjs`. Live: `TEST \| WF-00 Data Access Tests` (33 cases, `test_` tables only, dropped afterwards). |

## 3. WF-99 | Error Handler (platform)

**File:** `workflows/WF-99-error-handler.json` · **ID:** `Wf99ErrorHandler` · **Source:** `workflows/src/wf-99/extract-and-redact-error.js`

| | |
|---|---|
| Trigger | **Error Trigger** (v1). n8n calls WF-99 when a workflow whose `errorWorkflow` is `Wf99ErrorHandler` fails in an automatic or CLI run (never for manual runs), and only while WF-99 is published. |
| Steps | `Extract and Redact Error` (Code v2) → `Log Error via WF-00` (Execute Workflow v1.4, action `insert`, table `error_log`) |
| Row | `error_id` = `ERR-<execution id>` (trigger failures: `ERR-TRIGGER-<workflow id>-<time>`), `workflow`, `execution_id`, `failed_node`, `error_message`, `execution_mode`, `occurred_at` (Asia/Karachi). |
| Redaction | Before storing: private keys, Google API keys and OAuth tokens, Meta tokens, `sk-`/GitHub/Slack tokens, JWTs, `Bearer`/`Basic` values, `key=`/`token=`/`password=`/`secret=`/`authorization:` values, URL query secrets, `user:password@` in URLs, long hex strings and long token-like strings, e-mail addresses and phone numbers. The stack trace is never stored. Messages are truncated to 1,000 characters. |
| Duplicates | A second report of the same execution is skipped by WF-00 `insert`. |
| Tests | Workflows named `TEST \| …` log into `test_error_log`. Offline: `tests/workflows.test.mjs`. Live: `TEST \| WF-99 Error Handler Test` runs `TEST \| WF-99 Failing Child` (which throws fake secrets), waits, checks the redacted row, and drops the test tables. |
| Notes | WF-99 has no error workflow of its own, so it cannot loop. If WF-00 fails, the failure is still visible in the n8n executions list. |

## 4. WF-01 | Campaign Initialization

**File:** `workflows/WF-01-campaign-initialization.json` · **ID:** `Di9njXxf9J5ODYGa` (your original workflow; the empty original is backed up in `backups/pre-phase3-wf01-…` and `backups/pre-wf01-build-…`) · **Sources:** `workflows/src/wf-01/`, `workflows/src/_shared/`, `scripts/workflows/wf-01-campaign-initialization.mjs`

| | |
|---|---|
| Triggers | **Manual Trigger** (`Start Manually`: config files only, prefix `mkt_`) and **Execute Workflow Trigger** (`Receive Run Request`) with inputs `start_date`, `campaign_name` (optional override), `table_prefix`, `overrides` (test-only, allowed only with `test_`). The Form Trigger from the original design is deferred: a form URL needs a published webhook. |
| Error workflow | `Wf99ErrorHandler`. Rejections from runs on `test_` tables carry the tag `[table_prefix:test_]`, so WF-99 logs them into `test_error_log` (and removes the tag). |
| Steps | `Read Config Files` (brand, campaign, settings, data model and the three JSON Schemas from the read-only mount) → `Parse Config JSON` → **`Validate Campaign Config`** → `Is Config Valid?` (no → **`Reject Invalid Config`**, Stop and Error listing every problem) → `Ensure Tables Exist` (WF-00 `bootstrap`, creates only missing tables) → `Check Campaign Exists` (WF-00 `exists`) → `Already Initialized?` → yes: `Log Duplicate Prevented` (WF-00 `log`) / no: `Insert Campaign` (WF-00 `insert`) → `Upsert Brand Settings` (WF-00 `upsert`) → `Log Campaign Created` (WF-00 `log`) → `Build Run Result` |
| Validation | All three configs against their JSON Schemas (a dependency-free checker for the keywords the schemas use, `workflows/src/_shared/json-schema.js`, tested against `ajv`); `start_date` required, a real date, not in the past (Asia/Karachi); `duration_days` = 5; `budget_total` ≤ min(PKR 2,000, `settings.ads.budget_cap`, `guardrails.max_total_spend`); `budget_daily` = `budget_total ÷ duration_days` rounded down; objective `awareness_engagement`, currency PKR, platform instagram; `fabricated_results_allowed` false; campaign brand name = brand.json; `auto_publish` false, `require_approval` true, `auto_launch` false; data-model enums. A placeholder brand name is a warning. |
| Campaign ID | `CMP-<YYYYMMDD start>-<first 8 hex of SHA-256(normalized name \| start_date \| platform \| country)>`; `config_hash` = SHA-256 of the normalized campaign config (sorted keys). SHA-256 in plain JavaScript (`workflows/src/_shared/sha256.js`), because Code nodes cannot load `node:crypto`; tested against `node:crypto`. |
| Stored | `campaigns`: one row, `status: initialized`, `created_at`/`updated_at` as Asia/Karachi ISO (`…+05:00`; Data Tables return the same instant in UTC). `brand_settings`: brand.json flattened to dot paths (`visual.colors.primary`); arrays and nulls as JSON text; upsert, so re-runs do not duplicate. `execution_log`: one record per successful run (`campaign_initialized` or `skipped_duplicate`). |
| Output | `{ ok, workflow, status: "created" \| "already_initialized", duplicate_prevented, message, campaign_id, campaign_name, start_date, end_date, duration_days, budget_total, budget_daily, currency, config_hash, created_at_pkt, table_prefix, ids, counts: { tables_created, campaigns_inserted, brand_settings_upserted }, warnings }` |
| Idempotency | Deterministic `campaign_id`; an existing campaign → `already_initialized`, nothing written except the log record. WF-00 `insert` also skips an existing key, so a race cannot create a duplicate. |
| Running it for real | Set `start_date` in `config/campaign.json` (or pass it via the Execute Workflow Trigger), then run. A manual run from the editor uses drafts and does not need publishing; called from another workflow automatically, WF-00 and WF-01 must be published. |
| Tests | Offline: `tests/wf01.test.mjs`. Live: `TEST \| WF-01 Campaign Initialization Tests`, run by `npm run test:workflows`. |

## 5. WF-02 | AI Marketing Strategist

**File:** `workflows/WF-02-ai-marketing-strategist.json` · **ID:** `Wf02Strategist01` · **Sources:** `workflows/src/wf-02/`, `workflows/src/_shared/strategy-rules.js`, `config/prompts/strategy.v1.md`, `scripts/workflows/wf-02-ai-marketing-strategist.mjs`

| | |
|---|---|
| Triggers | **Manual Trigger** (newest `initialized` campaign, prefix `mkt_`) and **Execute Workflow Trigger** `{ campaign_id?, table_prefix?, ai_override? }`. `ai_override` = `{ enabled?: boolean, model?: string }` on top of `settings.ai`. Error workflow `Wf99ErrorHandler`; rejections on `test_` tables carry the test tag. |
| Steps | `Read Config Files` (brand, settings) + `Read Strategy Prompt` (`config/prompts/strategy.v1.md`) → `Prepare Strategy Run` (input checks) → `Find Campaign` (WF-00 `list`) → `Check Campaign` (exists, not cancelled/completed) → `Check Existing Calendar` (WF-00 `exists`; yes → `Log Strategy Exists`, status `already_exists`, nothing overwritten) → `Build Strategy Request` → **`Use Gemini?`** → `Call Gemini API` (HTTP Request 4.5) → `Parse AI Strategy` → `AI Strategy Valid?` — or **`Build Template Strategy`** when AI is off, the call fails (error output) or the output is invalid → `Normalize Strategy` → WF-00 `upsert audience_personas`, `upsert content_calendar`, `upsert brand_settings` (`strategy.<campaign_id>.*`, source `workflow_generated`) → WF-00 `update campaigns` (`initialized` → `strategy_ready`; later statuses are never moved back) → `Log Strategy Created` → `Build Run Result` |
| Gemini | URL from `settings.ai.endpoint_template` + model (`settings.ai.model`, or `ai_override.model`); credential **`Gemini API Key`** (Header Auth, `x-goog-api-key`, `settings.ai.credential_name`), selected in the node once you create it (n8n will not publish a workflow that names a credential that does not exist, so the export ships without one; until then the call fails with "no credentials set" and the template is used); never a key in the workflow; `responseMimeType: application/json`; timeout `settings.ai.timeout_ms`; 3 tries 5 s apart; error output → template. See INTEGRATIONS §1. |
| Strategy rules | One validator for AI and template output (`strategy-rules.js`): positioning, 3–5 key messages, 3–5 pillars, 3–4 personas (segment and service IDs from brand.json, 2–6 pain points, 1–5 goals), calendar days 1–5 with 1–3 items each, valid format/goal/HH:MM time (no two items at the same time on a day), pillar names and persona references consistent, at least one carousel, reel and story, and no percentages, multipliers, guarantees, testimonials, case studies, client claims, "proven", sales/revenue promises, savings figures, awards or experience claims. |
| Template strategy | Deterministic: 4 pillars (Education, Practical Tips, Use Cases, Myths and FAQ), 4 archetype personas (busy shop owner, startup founder, online store owner, academy administrator), 10 calendar items over 5 days covering all four services (a feed post, carousel or reel at 19:00/20:00 and a story at 13:00 each day). Examples are labelled as examples. |
| Stored | `audience_personas` `PER-<campaign_id>-01…04` (lists as JSON text, `objections` null when empty, `model` null for template rows); `content_calendar` `CAL-<campaign_id>-D<day>-<nn>` (date = start_date + day − 1, time HH:MM PKT, `persona_id` null when the item has no persona, status `planned`); strategy text in `brand_settings`; one `execution_log` record (`strategy_created` with the fallback reason when AI failed, or `strategy_exists`). |
| Output | `{ ok, workflow, status: "created" \| "already_exists", campaign_id, source: "ai_generated" \| "template_fallback", model, fallback_reason, campaign_status, personas, calendar_items, formats, strategy, ids, counts, warnings }` |
| Tests | Offline: `tests/wf02.test.mjs`. Live: `TEST \| WF-02 AI Marketing Strategist Tests`. |

## 6. WF-03 | AI Content Generator

**File:** `workflows/WF-03-ai-content-generator.json` · **ID:** `Wf03ContentGen01` · **Sources:** `workflows/src/wf-03/`, `workflows/src/_shared/content-rules.js`, `workflows/src/_shared/content-templates.js`, `config/prompts/content.v1.md`, `scripts/workflows/wf-03-ai-content-generator.mjs`

| | |
|---|---|
| Triggers | **Manual Trigger** (newest `strategy_ready` campaign, prefix `mkt_`) and **Execute Workflow Trigger** `{ campaign_id?, table_prefix?, ai_override? }`. Error workflow `Wf99ErrorHandler`. |
| Steps | Config and prompt → `Prepare Content Run` → `Find Campaign` → `Check Campaign` → `Read Calendar`, `Read Personas`, `Read Existing Content` (WF-00 `list`) → `Plan Content` → `Build Content Requests` → **`Use Gemini?`** → loop or template → `Assemble Content` → WF-00 `insert generated_content` → `Mark Calendar Generated` (`planned` → `content_generated`) → `Mark Content Ready` (campaign → `content_ready`) → `Build Run Result` → `Log Content Run` → `Return Run Result` |
| Rejected | Invalid input; a missing, cancelled or completed campaign; an empty calendar. All go to WF-99. |
| No duplicates | `content_id` = `CNT-<calendar_id>-v1`. Slots that already have content, and `skipped` slots, are left alone. A re-run returns `already_exists`. If a run was interrupted after the insert, the next run only repairs the calendar statuses (`statuses_repaired`). WF-00 `insert` also skips existing keys. |
| Gemini loop | One call per slot: `Loop Over Slots` → `Pace Gemini Calls` (at least 6 s; `settings.ai.throttle` can only make it slower, up to 60 s) → `Call Gemini API` (3 tries, 5 s apart). Replies come back in slot order. A permanent failure (no credential, rejected key, bad request, unknown model) or the third failed slot stops further calls, and the remaining slots use the template. Execution timeout: 25 minutes. |
| Fallback | Per slot: a failed call, invalid JSON or a broken rule gives that slot the template content, with the reason in `fallbacks` and the execution log. |
| Rules (`content-rules.js`) | The same check for AI and template text. Hook ≤ 90 characters, caption ≤ 2,200, CTA ≤ 40 (template limit), alt text ≤ 300, 3–15 unique hashtags, 3–10 slides for a carousel, 2–10 scenes and 15–60 s for a Reel (scene times must add up). No percentages, customer counts, prices, guarantees, client claims, pressure wording, links, e-mail addresses, phone numbers, placeholders or Urdu script. Score = 100 − penalties; below 70 or any broken rule → `needs_review`. Rule checks catch known patterns, not every untrue sentence, so WF-05 still needs your approval. |
| Templates (`content-templates.js`) | Text for 4 services × 4 pillars, combined with the slot's topic and format; examples are labelled as examples. |
| Nulls | `carousel_slides` only for carousels, `reel_script` only for Reels, `model` only for AI rows; otherwise `null`. |
| Output | `{ ok, status: "created" \| "already_exists" \| "statuses_repaired", campaign_id, campaign_status, message, counts: { calendar_items, generated, skipped_duplicates, ai_generated, template_fallback, needs_review }, fallbacks, ids, warnings }` |
| Changed from the first design | No second AI prompt after a failed check (the template is used instead, which saves free-tier calls), one prompt file for all formats, and no `regenerate` option yet. |
| Tests | Offline: `tests/wf03.test.mjs`. Live: `TEST \| WF-03 AI Content Generator Tests`, including a generated copy of WF-03 whose Gemini call goes to `TEST \| Mock Gemini Server`. |

## 7. WF-04 | Creative Generator

**File:** `workflows/WF-04-creative-generator.json` · **ID:** `Wf04CreativeGen1` · **Sources:** `workflows/src/wf-04/`, `workflows/src/_shared/creative-fields.js`, `scripts/lib/template-engine.cjs`, `scripts/workflows/wf-04-creative-generator.mjs` · **Host side:** `scripts/render.mjs`, `scripts/lib/render-jobs.mjs`

| | |
|---|---|
| Triggers | **Manual Trigger** (newest campaign with status `content_ready` or `creatives_ready`, prefix `mkt_`) and **Execute Workflow Trigger** `{ campaign_id?, table_prefix? }`. Error workflow `Wf99ErrorHandler`. |
| Steps | Config and templates → `Prepare Creative Run` → `Find Campaign` → `Check Campaign` → `Read Content`, `Read Calendar`, `Read Existing Assets` (WF-00 `list`) → `Read Render Manifest` (missing = nothing rendered yet) → **`Plan Creatives`** → `Write Render Job` (only when something needs rendering) → WF-00 `upsert creative_assets` (new or changed rows only) → `Mark Creatives Ready` → `Update Campaign Status` → `Log Creative Run` → `Return Run Result` |
| Rejected | Invalid input; a missing, cancelled or completed campaign; no content; no post that is `validated` or `approved`. All go to WF-99. |
| Designs | Feed post: 1 image 1080×1350. Carousel: 1 image 1080×1350 per slide. Story: 1 image 1080×1920. Reel: 1 cover 1080×1920 (the video itself is not made). |
| Render job | `assets/generated/<campaign_id>.render-job.json` with the finished HTML, size, paths and SHA-256 of every creative. One file, because n8n's file node cannot create folders. Test runs use `_test-<campaign_id>.render-job.json` and the folder `_test/`. |
| Rendering | n8n runs no host commands. You run `npm run render` on the laptop: it checks the job (IDs, paths, sizes, fingerprints), writes `<campaign_id>/html/` and `png/`, and records each result in `<campaign_id>/render-manifest.json`. Then run WF-04 again. |
| `render_status` | `ready_to_render` → `rendered` when the manifest lists a PNG of the right size for **exactly this HTML** (SHA-256), or `failed` when the renderer reported an error for it. `png_path` and `png_sha256` stay `null` until then. |
| No duplicates | `asset_id` = `AST-<content_id>-<feed\|carousel\|story\|reel>-<nn>`. Unchanged rows are not written again. If the text, template or brand changes, only the affected rows go back to `ready_to_render`. |
| Statuses | A slot becomes `creative_ready` when all its images are rendered; the campaign becomes `creatives_ready` when every slot is. |
| Output | `{ ok, status: "created" \| "updated" \| "waiting_for_render" \| "already_complete", counts: { posts, assets, created, updated, skipped_unchanged, ready_to_render, rendered, failed }, render_job, next_step, warnings }` |
| Not built yet | Google Drive upload (`uploaded`, `drive_file_id`): Phase 5. |
| Tests | Offline: `tests/wf04.test.mjs` (with the real renderer). Live: two `TEST \| WF-04 …` parts with the real host renderer between them. |

## 8. WF-05 | Content Approval and Publishing

**File:** `workflows/WF-05-content-approval-publishing.json` · **ID:** `Wf05ApprovePost1` · **Sources:** `workflows/src/wf-05/`, `scripts/workflows/wf-05-content-approval-publishing.mjs` · **Host side:** `scripts/check-package.mjs`

| | |
|---|---|
| Triggers | **Manual Trigger** → `Manual Run Input` (edit its JSON, then run; prefix `mkt_`) and **Execute Workflow Trigger** `{ campaign_id?, table_prefix?, action?, post_ids?, approval_notes?, test_override? }`. Error workflow `Wf99ErrorHandler`. |
| Actions | `list_pending` (default, read-only) · `approve` · `reject` · `prepare_package` · `mark_published`. `approve`, `reject` and `mark_published` must name their posts; there is no "approve all". Posts are named by slot (`D1-02`), calendar ID or content ID. A request is all or nothing. |
| Post states | `not_ready` (text failed the checks, or images are missing, not rendered or different on disk) · `pending` · `approved` · `prepared` (in the package) · `changed_after_approval` · `rejected` · `published` |
| What an approval covers | The exact text and images: `approval_fingerprint` is a SHA-256 of both. If either changes later, the post leaves the package and must be approved again. Every PNG on disk is hashed (Crypto node) and compared with `creative_assets.png_sha256`. |
| Package | `assets/generated/<campaign_id>.publishing-package.json` (tests: `_test-…`): for each approved, unpublished post the planned PKT time, caption, hashtags, CTA, alt text, Reel script and exact PNG paths with size and SHA-256. It is rewritten when a packaged post is rejected or published. |
| Never | Calls Meta, publishes, packages an unapproved post, or repeats a published one. It refuses to run if `settings.publishing` allows anything but manual publishing, and to package while the brand name is a placeholder (`test_override.allow_placeholder_brand` lifts that on `test_` tables only). |
| Stored | One `publishing_logs` row per decided post (`publish_key` = `content_id\|placement`). `published_at` is set only by your `mark_published`. `approved_by`, `permalink` and `ig_media_id` stay `null` for now. Content becomes `approved` / `rejected`; the slot `approved`, `creative_ready` (after a rejection) or `published`. |
| Changed from the first design | No approval form (a form needs a published workflow) and one JSON package per campaign instead of one text file per post. |
| Tests | Offline: `tests/wf05.test.mjs`. Live: two `TEST \| WF-05 …` parts with the real host renderer between them; the package is then checked against the files on disk. |

## 9. WF-06 | Ad Performance Monitoring

**File:** `workflows/WF-06-ad-performance.json` · **ID:** `Wf06AdResults001` · **Sources:** `workflows/src/wf-06/`, `workflows/src/_shared/ads-csv.js`, `scripts/workflows/wf-06-ad-performance.mjs`

| | |
|---|---|
| Triggers | **Manual Trigger** (newest campaign with finished creatives, prefix `mkt_`) and **Execute Workflow Trigger** `{ campaign_id?, table_prefix?, test_override? }`. Error workflow `Wf99ErrorHandler`. |
| Input files | Every `*.csv` in `assets/generated/imports/` (test runs: `_test-imports/<folder>/`). The files are only read, never moved or changed. |
| Steps | `Find Campaign` → `Read Content`, `Read Existing Results`, `Read Import History` (WF-00) → `Read CSV Files` → **`Plan Import`** → WF-00 `upsert ad_analytics` (new or changed rows only) → `Remember Imported Files` → `Update Campaign Status` (`creatives_ready` → `running`) → `Log Import Run` → `Return Run Result` |
| Files | A file is imported once: its SHA-256 is kept in `execution_log` (`ad_file_imported`). An older export left in the folder can't overwrite newer numbers. If two new files cover the same day, the higher (later) numbers win. If any new file is refused, nothing is imported. |
| Refused | No CSV file, not an Ads Manager export, no daily breakdown, no ad name, a currency other than PKR (never converted), unclear dates such as `01/04/2027`, invalid numbers, extra breakdowns (age, placement). |
| Rows | `record_id` = `ADR-<date>-<hash of campaign, ad set, ad, date>`, so a later export updates the row. Values are stored as reported; an empty cell is `null`, a reported 0 is 0. The totals line is skipped. Days outside the campaign are left out with a warning. An ad named after its post (`D2-02 Reel`) is linked to it. |
| Budget watch | Warns at 80 % and 100 % of the campaign budget. It can't stop an ad; you do that in Ads Manager. |
| Output | `{ ok, status: "imported" \| "no_change" \| "no_new_files", counts, totals: { spend, budget_used_pct, … }, days, missing_days, ignored_columns, warnings }`. A total is `null` when any row lacks the value; reach is never added across ads. |
| Not built | Upload form (needs a published workflow) and the Meta Marketing API path (needs a Meta app; the CSV has the same data). |
| Tests | Offline: `tests/wf06.test.mjs`. Live: `TEST \| WF-06 …` with fictional exports from `tests/fixtures/ads/`. The column names must still be checked against the first real export. |

## 10. WF-07 | AI Performance Analyst

| | |
|---|---|
| Triggers | Manual, Execute Workflow Trigger `{campaign_id}` |
| Steps | WF-00 `list ad_analytics` → `Aggregate Daily Metrics` (sum by report_date) → `Compute KPIs` (formulas in DATA_DICTIONARY; null-safe) → WF-00 `upsert daily_performance` → `Rank Creatives` (by engagement rate per reach, with a minimum-reach threshold; content without data is listed as "no data") → `Build Facts` (`calculated_fact` statements produced by code, with evidence) → **IF ai.enabled and data_completeness ≠ missing** → `Call Gemini API` with the facts only → `ai_opinion` + `recommendation` statements, each required to cite fact IDs → WF-00 `insert analysis_insights` |
| Rules | The AI receives only computed facts, never raw guesses, and is told not to invent numbers. Any number in AI text that does not appear in the facts → that statement is dropped and logged. With no data → a single `data_gap` insight: "No advertising data imported yet." |
| Output | `{ ok, days_with_data, kpis:{…}, best_content, weakest_content, facts:n, ai_opinions:n, data_gaps:[…] }` |
| Test | With no data → `data_gap` only, every KPI null. With the TEST fixture → KPIs match hand-calculated values. |

## 11. WF-08 | Presentation Generator

| | |
|---|---|
| Triggers | Manual, Execute Workflow Trigger `{campaign_id}` |
| Slides (7) | 1 Project introduction · 2 Brand & target audience · 3 Marketing strategy · 4 Five-day campaign execution · 5 Actual advertising results (KPI table + charts) · 6 Performance analysis (facts and AI opinions clearly separated) · 7 Conclusion & learning outcomes |
| Steps | WF-00 reads campaign, brand_settings (strategy), calendar, content, publishing_logs, daily_performance, analysis_insights → `Build Slide Content JSON` (any missing value → **"Data unavailable"**, never a placeholder number) → `Write Presentation Data` (`generated/<campaign>/presentation/slides.json` + `slides.html` preview) → **editable output:** host script `npm run presentation` builds `presentation.pptx` with pptxgenjs (native charts, editable). Optional: Google Slides API when `google.slides.enabled`. |
| Output | `{ ok, slides:7, missing_data:[…], files:{json, html}, next_step:"Run npm run presentation" }` |
| Test | With no ad data → slides 5–6 clearly say "Data unavailable"; the PPTX opens with 7 slides. |

## 12. Run order (happy path)

```
WF-01 → WF-02 → WF-03 → WF-04 → npm run render → WF-04 (sync) → WF-05 (per item, manual approval)
(owner launches ads manually) → daily: WF-06 (CSV) → WF-07 → after day 5: WF-08 → npm run presentation
```

## 13. Credentials (all optional; referenced by name, created by you in n8n)

| Name in n8n | Type | Used by | Needed for |
|---|---|---|---|
| `Gemini API Key` | Header Auth (header `x-goog-api-key`) | WF-02, WF-03, WF-07 | AI generation (otherwise template fallback) |
| `Google Sheets (OAuth2)` | Google Sheets OAuth2 API | WF-00 | Sheets backend |
| `Google Drive (OAuth2)` | Google Drive OAuth2 API | WF-04, WF-08 | Uploading creatives and exports |
| `Google Slides (OAuth2)` | Google Slides OAuth2 API | WF-08 | Optional Slides output |
| `Meta Marketing API` | Header Auth or Facebook Graph API | WF-06 | Optional read-only insights |
| `Meta Instagram Graph API` | Facebook Graph API | WF-05 | Optional API publishing (needs public image URLs) |

Not used: `n8n Assistant model` (your existing credential, left untouched).

## 14. Prompts (Phase 3)

Versioned prompt files in `config/prompts/` (read-only in n8n): `strategy.v1.md` (WF-02) and `content.v1.md` (WF-03, all formats) exist; `analysis.v1.md` and `presentation.v1.md` are planned. Each one contains the role, brand voice rules (inserted from brand.json), hard rules (no invented facts, clients, results or guarantees) and the exact JSON output shape. `settings.ai.prompt_version` selects the version.
