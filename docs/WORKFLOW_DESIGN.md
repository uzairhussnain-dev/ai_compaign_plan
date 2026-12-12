# Workflow Design

Specification for the ten n8n workflows.

| Workflow | Status |
|---|---|
| WF-00 Data Access, WF-99 Error Handler | **Built (Phase 3)**: `workflows/WF-00-data-access.json`, `workflows/WF-99-error-handler.json`, imported inactive |
| WF-01 … WF-08 | Designed, not yet built |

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
| Dates | Data Tables store date columns as instants and return them in UTC ISO form (`2026-12-12T12:00:00+05:00` comes back as `2026-12-12T07:00:00.000Z`; `2099-12-01` as `2099-12-01T00:00:00.000Z`). Same instant; convert to Asia/Karachi for display. Filters compare dates as instants. |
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

| | |
|---|---|
| Triggers | Manual (reads `config/campaign.json` + `config/brand.json`), Form Trigger ("Initialize campaign": start date and an optional name override), Execute Workflow Trigger |
| Input | Campaign fields as in `config/campaign.json`. `start_date` is required at run time (the file has `null` until you choose a date). |
| Steps | `Load Brand & Campaign Config` → `Merge Run Input` → `Validate Campaign Input` (all required fields; `platform=instagram`; `objective=awareness_engagement`; `currency=PKR`; `0 < budget_total ≤ settings.ads.budget_cap`; duration 1–30; start date not in the past; brand name present, a warning if it is still the placeholder) → `Compute Campaign ID & Hash` → WF-00 `bootstrap` → WF-00 `exists campaigns` → **IF exists** → `Return Already Initialized` / else WF-00 `insert campaigns` + `upsert brand_settings` (flattened brand.json) → `Log Event` → `Build Response` |
| Output | `{ ok:true, status:"created" \| "already_initialized", campaign_id, start_date, end_date, budget_daily, warnings }` |
| Idempotency | `campaign_id` is deterministic; a second run returns `already_initialized` and writes nothing. |
| Test input | `{ start_date:"2026-12-15", table_prefix:"test_" }` |
| Expected | First run → `created`, campaign_id `CMP-20261215-<hash>`, end_date `2026-12-19`, budget_daily 400. Second run → `already_initialized`. `budget_total: 2500` → error "budget_total exceeds cap 2000". |
| Your existing WF-01 | Imported **into your existing empty workflow** (id `Di9njXxf9J5ODYGa`, same name). The original is backed up in `backups/pre-phase2-…/`. |

## 5. WF-02 | AI Marketing Strategist

| | |
|---|---|
| Triggers | Manual (latest `initialized` campaign), Execute Workflow Trigger `{campaign_id}` |
| Steps | `Load Settings & Brand` → WF-00 `get campaigns` → `Validate Campaign Ready` → `Check Existing Strategy` (personas or calendar already present → return `already_exists` unless `regenerate:true`) → `Build Strategy Prompt` (prompt file `config/prompts/strategy.v1.md`) → **IF ai.enabled** → `Call Gemini API` (JSON output) → `Parse & Validate Strategy` / else or on failure → `Build Template Strategy` (deterministic, from brand services × segments) → `Normalize Personas & Calendar` (IDs, 5 days × planned slots, dates from start_date, times in PKT) → WF-00 `upsert audience_personas`, `upsert content_calendar` → WF-00 `update campaigns` (status `strategy_ready`) → `Log Event` |
| AI output shape | `{ positioning_statement, key_messages[3-5], content_pillars[3-5]{name, purpose}, personas[3-4]{name, segment_id, description, pain_points[], goals[], objections[], relevant_services[]}, calendar[5 days]{day, items[1-3]{format, pillar, service_id, persona_ref, topic, goal, time}} }` |
| Validation | Segment and service IDs must exist in brand.json; days 1–5; at least one carousel, one reel and one story across the 5 days; no item mentions statistics, clients or guarantees (`contentChecks`). |
| Output | `{ ok, campaign_id, personas:n, calendar_items:n, source:"ai_generated"\|"template_fallback", strategy:{positioning_statement, key_messages, content_pillars} }`. The strategy text is stored in `brand_settings` under `strategy.*` keys so WF-08 can use it. |
| Test | ai.enabled=false → template strategy: 3+ personas, 5 days of calendar, `source=template_fallback`. |

## 6. WF-03 | AI Content Generator

| | |
|---|---|
| Triggers | Manual (all `planned` calendar items of the latest campaign), Execute Workflow Trigger `{campaign_id, calendar_ids?, regenerate?}` |
| Steps | WF-00 `list content_calendar` (status `planned`) → **Loop Over Items** (batch size 1) → `Build Content Prompt` (per format: `caption.v1.md`, `carousel.v1.md`, `reel.v1.md`, `story.v1.md`) → `Throttle Gemini Calls` (Wait) → `Call Gemini API` → `Parse Content JSON` → `Run Quality Checks` → **IF failed and first try** → re-prompt with the issues → `Compute Content Hash` → WF-00 `exists` by hash → WF-00 `insert generated_content` (version + 1) → WF-00 `update content_calendar` (status `content_generated`) |
| Quality checks (rule-based, not AI) | Hook ≤ 90 characters; caption ≤ 2,200; 3–15 hashtags matching `^#[A-Za-z0-9_]+$`; no banned claims (regex list: `guarantee`, `100%`, `double your`, `#1`, `best in Pakistan`, made-up percentages, testimonial phrasing such as "our client"); CTA from the soft-CTA list; carousel 3–10 slides, each title ≤ 60 characters and body ≤ 260; reel script 15–60 s with scenes; alt text present. Score = 100 − penalties. A score below 70 or any banned claim gives `needs_review`. |
| Language | Natural, simple English for Pakistani small-business owners (the voice rules in brand.json). No Urdu script unless requested. |
| Output | `{ ok, campaign_id, generated:n, skipped_duplicates:n, needs_review:n, fallback_used:n }` |
| Test | ai.enabled=false → template content for each planned item; every row passes the checks; a second run → `skipped_duplicates`. |

## 7. WF-04 | Creative Generator

| | |
|---|---|
| Triggers | Manual, Execute Workflow Trigger `{campaign_id, content_ids?}` |
| Steps | `Load Templates & Brand` (manifest, shared CSS, motif SVG, template HTML from `/home/node/.n8n-files/templates/`) → WF-00 `list generated_content` (status `validated` or `approved`) → `Map Content To Template Fields` (feed_post → feed-post; carousel → one slide per item: cover + content + CTA; story → story; reel → reel-cover) → `Build Creative HTML` (template engine, escaped) → `Convert to File` → `Write HTML To Generated` (`/home/node/.n8n-files/generated/<campaign_id>/html/<asset_id>.html`) → WF-00 `upsert creative_assets` (`html_ready`) → **render step: you run `npm run render`** → re-run with `{sync_renders:true}`: `Read Render Manifest` → WF-00 `update creative_assets` (`rendered`, png_path, sha256) → optional `Upload To Google Drive` (when `google.drive.enabled`) → (`uploaded`, drive_file_id) |
| Output | `{ ok, html_written:n, rendered:n, uploaded:n, pending_render:n, next_step:"Run npm run render" }` |
| Idempotency | `asset_id` is deterministic, so files are overwritten in place and rows upserted. |
| Test | Build HTML for the template-fallback content → files exist in `assets/generated/<campaign>/html/` → `npm run render` → PNGs at 1080×1350 / 1080×1920 → sync marks them `rendered`. |

## 8. WF-05 | Content Approval and Publishing

| | |
|---|---|
| Triggers | Manual (next item awaiting approval), Execute Workflow Trigger `{content_id}`, **Form Trigger "Content approval"** |
| Steps | WF-00 `get` content + assets → `Check Publish Key` (refuses if already `scheduled_manually` or `published`) → WF-00 `upsert publishing_logs` (`pending`) → `Build Preview` (caption, hashtags, alt text, PNG file names, suggested time) → **Wait (On form submitted)**: approval form with *Approve / Request changes / Reject*, reviewer initials, optional notes → **Switch on decision** → `approved`: WF-00 `update publishing_logs` (`approved`, approved_by, approved_at) → **IF publishing.mode = instagram_graph_api and API enabled** → *(disabled by default; see INTEGRATIONS)* / else `Prepare Manual Publishing Package` (writes `generated/<campaign>/publish/<content_id>.md` with the caption, hashtags, alt text, file list and time) → `prepared` → second form: "I have scheduled/published this in Meta Business Suite" + optional permalink → `scheduled_manually` / `published` |
| Never | Publishes without an `approved` record; publishes a key twice; publishes when `require_approval` is false (the schema forbids it anyway). |
| Output | `{ ok, content_id, approval_status, publish_status, package_path }` |
| Test | Approve via the form → package file written, status `prepared`; a second attempt → refused as a duplicate. Reject → no package. |

## 9. WF-06 | Ad Performance Monitoring

| | |
|---|---|
| Triggers | **Form Trigger "Import Ads Manager CSV"** (file upload), Manual (reads `generated/imports/*.csv`), Execute Workflow Trigger. Optional Schedule Trigger (daily 10:00 PKT, **disabled**) for the API path. |
| CSV path | `Extract From File (CSV)` → `Compute File Hash` → WF-00 `exists` import batch → `Map Ads Manager Columns` (header aliases, e.g. "Amount spent (PKR)" → amount_spent, "Reach", "Impressions", "Link clicks", "Post engagement", "Instagram profile visits", "Results", "Result type", "Cost per result", "Reporting starts", "Ad set name", "Ad name") → `Validate Metrics` (numbers ≥ 0, impressions ≥ reach, dates inside the campaign, currency PKR; **empty stays null**) → WF-00 `upsert ad_analytics` |
| API path (optional) | Only when `ads.meta_marketing_api.enabled` and the credential exist: HTTP Request `GET /act_<id>/insights` with read-only fields, `level=ad`, `time_increment=1` → same mapping → upsert. Read-only; there are no write calls to Meta. |
| Budget watch | Sums `amount_spent`. At 80 % / 100 % of `budget_cap`, adds a warning to the output and `execution_log`. Recommendations never suggest spending beyond PKR 2,000. |
| Output | `{ ok, source, rows_imported, rows_updated, duplicate_file, missing_fields_summary, spend_to_date, budget_used_pct, warnings }` |
| Test | A small CSV fixture clearly marked TEST, with fictional numbers, used only to test parsing and isolated in `test_` tables → rows imported; the same file again → `duplicate_file:true`. **Test data never enters the real tables.** |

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

Versioned prompt files in `config/prompts/` (read-only in n8n): `strategy.v1.md`, `caption.v1.md`, `carousel.v1.md`, `reel.v1.md`, `story.v1.md`, `analysis.v1.md`, `presentation.v1.md`. Each one contains the role, brand voice rules (inserted from brand.json), hard rules (no invented facts, clients, results or guarantees), the exact JSON output shape and one example. `settings.ai.prompt_version` selects the version.
