# Architecture

Zero-cost AI marketing automation for a university Instagram awareness experiment
(5 days, PKR 2,000 ad budget, Pakistan, small businesses and startups).

> Status (2026-12-12): Phase 2. The architecture, data model, configuration, templates, rendering and tests are in place.
> The workflows (WF-00 to WF-08, WF-99) are **designed** in [WORKFLOW_DESIGN.md](WORKFLOW_DESIGN.md) and are built in Phase 3.

## 1. Principles

| Principle | How it is enforced |
|---|---|
| Spend money only on Instagram ads | Only free software and free tiers. `settings.ads.auto_launch` is fixed to `false` by schema. No workflow can create or change ads. |
| Never publish without approval | `settings.publishing.require_approval` is fixed to `true` and `auto_publish` to `false` (schema). WF-05 has a human approval gate. |
| Never invent results | Metrics come only from Meta (API or Ads Manager CSV). Missing values stay empty. AI text is labelled `ai_generated` / `ai_opinion`. |
| Works without external APIs | Data Tables (built into n8n) instead of Google Sheets. Template fallback when Gemini is off or unavailable. Manual publishing. CSV import. |
| Secrets never leave the credential store | API keys and OAuth tokens live in n8n credentials (encrypted). Workflows cannot read `.env`. File nodes can only reach `/home/node/.n8n-files`. |
| Replaceable parts | All storage goes through **WF-00 Data Access**; the AI provider, model and endpoint come from `config/settings.json`. |

## 2. System context

```mermaid
flowchart LR
  subgraph Laptop["Ubuntu laptop (localhost only)"]
    subgraph N8N["n8n 3.5.6 container (127.0.0.1:5678)"]
      WF["Workflows WF-00..08, WF-99"]
      DT[("n8n Data Tables\n(SQLite)")]
      CRED[("Encrypted credentials")]
    end
    CFG["config/ (ro)"] --> WF
    TPL["templates/ (ro)"] --> WF
    WF -->|HTML creatives| GEN["assets/generated/ (rw)"]
    GEN -->|npm run render| R["Host renderer\nPlaywright + cached Chromium"]
    R -->|PNG + manifest| GEN
    WF <--> DT
  end
  WF -->|HTTPS, x-goog-api-key| GEM["Gemini API\n(free tier, optional)"]
  WF -.->|OAuth2, optional| GS["Google Sheets / Drive / Slides"]
  WF -.->|read-only insights, optional| META["Meta Marketing API"]
  OWNER(["Owner"]) -->|approves| WF
  OWNER -->|publishes manually| MBS["Meta Business Suite"]
  OWNER -->|launches and pays manually| MAM["Meta Ads Manager"]
  MAM -->|CSV export| WF
```

Dashed lines are optional integrations that stay off until credentials are configured.

## 3. Components

| Component | Location | Role |
|---|---|---|
| n8n Community Edition 3.5.6 | Docker container `insta-campaign-n8n` | Runs the workflows. SQLite database in `data/n8n`. |
| Configuration | `config/*.json` + `config/schemas/` | Brand, campaign, runtime settings and data model. Validated by `npm run validate`. Mounted read-only into n8n. |
| Data model | `config/data-model.json` | Single source of truth for 12 tables (9 business tabs + 3 supporting). WF-00 creates the tables from it. `docs/DATA_DICTIONARY.md` is generated from it. |
| Templates | `templates/` | HTML/CSS/SVG creatives (feed 1080×1350, carousel 1080×1350, story 1080×1920, reel cover 1080×1920). `templates/manifest.json` declares sizes and required fields. Read-only in n8n. |
| Template engine | `scripts/lib/template-engine.cjs` | Dependency-free Mustache subset with HTML escaping and an allow-list for raw partials. The same code runs in the WF-04 Code node and in the host scripts. |
| Host renderer | `scripts/render.mjs` (`npm run render`) | HTML → PNG with headless Chromium. JavaScript disabled, network blocked, fonts embedded. Checks exact size and text overflow, and writes `render-manifest.json`. |
| Generated output | `assets/generated/<campaign_id>/{html,png}` | The only folder n8n can write. Git-ignored. |
| Tests | `tests/` (`npm test`) | Config guardrails, template engine, rendering, docs consistency, repo safety. |

## 4. Workflow layers

```mermaid
flowchart TB
  subgraph Business["Business workflows"]
    W1[WF-01 Campaign Initialization] --> W2[WF-02 AI Marketing Strategist]
    W2 --> W3[WF-03 AI Content Generator]
    W3 --> W4[WF-04 Creative Generator]
    W4 --> W5[WF-05 Approval & Publishing]
    W6[WF-06 Ad Performance Monitoring] --> W7[WF-07 AI Performance Analyst]
    W7 --> W8[WF-08 Presentation Generator]
  end
  subgraph Platform["Platform workflows"]
    W0[WF-00 Data Access]
    W99[WF-99 Error Handler]
  end
  Business -->|Execute Workflow| W0
  Business -.->|on failure| W99
  W99 --> W0
```

Every business workflow:
- can run on its own (its own trigger and test path) and does not need the previous workflow to be running;
- reads its inputs from the database through WF-00, so a step can be re-run on its own;
- sets **WF-99** as its error workflow and logs key events to `execution_log`;
- stays **inactive**. Workflows are run by hand or through form, manual and sub-workflow triggers; nothing runs on a schedule unless you turn it on.

## 5. Data flow and keys

```
campaigns ─┬─< audience_personas
           ├─< content_calendar ─< generated_content ─< creative_assets
           │                              └─< publishing_logs (publish_key = content_id|placement)
           ├─< ad_analytics (raw, from Meta) ─> daily_performance (computed)
           └─< analysis_insights (facts vs AI opinions, kept apart)
```

Keys are deterministic, so re-running a step updates rows instead of duplicating them
(full rules in [DATA_DICTIONARY.md](DATA_DICTIONARY.md)):

| Duplicate risk | Prevention |
|---|---|
| Initializing the same campaign twice | `campaign_id` = start date + hash of name/start/platform/country; WF-01 checks for the row before inserting (`rowExists`) and returns `already_initialized`. |
| Regenerating identical content | `content_hash`; identical output is not saved as a new version. |
| Publishing the same content twice | `publish_key` = `content_id|placement` is the primary key; WF-05 refuses any key already `published` or `scheduled_manually`. |
| Importing the same Ads Manager CSV twice | `import_batch_id` includes the file's SHA-256; `record_id` is a hash of campaign/ad set/ad/date, so upserts replace rather than duplicate. |
| Concurrent runs of the same workflow | Each workflow is short and idempotent; upserts by primary key make a second concurrent run harmless. |

## 6. AI layer (Gemini)

- Called with the **HTTP Request** node: `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, with the API key sent in the `x-goog-api-key` header from an n8n **Header Auth** credential.
- The model, fallback model, token limit, retries and throttle come from `config/settings.json` (`ai.*`). Defaults: `gemini-3.8-flash` (stable, free tier) and fallback `gemini-3.5-flash-lite` (stable, free tier), checked against Google's pricing and models pages on 2026-12-12.
- Requests ask for JSON output. Responses are parsed and checked against a JSON shape in a Code node before anything is saved. Invalid output is retried once with the validation errors included in the prompt, then marked `needs_review`.
- Rate limits are handled with n8n's built-in retry (at most 3 tries, 5 s apart), a Wait-node throttle between calls (`ai.throttle.min_ms_between_calls`), and one call per batch where possible. HTTP 429 or 5xx after the retries goes to the **template fallback** branch; the error itself is logged.
- When `ai.enabled` is `false` (the default until you add a key), workflows produce clearly labelled template drafts (`source = template_fallback`) so the rest of the pipeline can be tested.
- The free tier allows Google to use prompts and responses to improve its products. Prompts therefore contain only brand and campaign information, never personal data.

## 7. Creative pipeline

1. **WF-04** builds the HTML of every validated post with the template engine (in a Code node) and writes one render job, `assets/generated/<campaign_id>.render-job.json`. Each image gets a `creative_assets` row with `render_status = ready_to_render`.
2. **You** run `npm run render` on the host. It checks the job, writes the HTML files, and Chromium (from the Playwright cache, no download) renders each one to the exact size, checks layout overflow and writes `png/` plus `render-manifest.json` (size, SHA-256 of the PNG and of its HTML).
3. **WF-04** (run again) reads the manifest and marks the assets `rendered`. Because PNG and HTML are matched by SHA-256, an outdated image is never marked as rendered.

n8n cannot run host commands (Execute Command is disabled by default and stays disabled), so rendering is a deliberate manual step. No extra container is needed.

## 8. Publishing and ads

- **Default: manual publishing.** WF-05 builds a publishing package (PNGs, caption, hashtags, alt text and the suggested time in PKT). You approve named posts in WF-05, post them yourself in Meta Business Suite and confirm with `mark_published`. The record moves `pending → approved → prepared → scheduled_manually`, and `published_at` is recorded only when you confirm it.
- **Optional: Instagram Graph API publishing.** This needs a Business or Creator account, a Meta app with publishing permission, and images at a **public HTTPS URL**. A localhost-only setup cannot provide that URL, so this path stays disabled unless you add public image hosting later. See [INTEGRATIONS.md](INTEGRATIONS.md).
- **Ads:** created, funded and launched only by you in Meta Ads Manager. WF-06 only **reads** results, from a CSV export or from the read-only Marketing API Insights.

## 9. Error handling and logging

| Layer | Mechanism |
|---|---|
| Node level | HTTP nodes retry 3 times, 5 s apart. Nodes that can fail have explicit error outputs, so a failure becomes a handled fallback where that makes sense. |
| Validation | Every workflow validates its input first and stops with a clear error message (Stop and Error node) when it is invalid. |
| Workflow level | Each workflow's `errorWorkflow` setting is **WF-99**, which writes `error_log` (secrets redacted, message truncated). |
| Audit | Key events (`started`, `created`, `skipped_duplicate`, `fallback_used`, `done`) go to `execution_log` through WF-00. |
| n8n | Failed executions are kept, and executions are pruned after 14 days (see `docker-compose.yml`). |

## 10. Security boundaries

- n8n is reachable only at `127.0.0.1:5678`. There are no extra containers, the Docker socket is not mounted, and Execute Command is disabled.
- **File access:** `N8N_RESTRICT_FILE_ACCESS_TO=/home/node/.n8n-files`, which contains only `config/` (read-only), `templates/` (read-only) and `generated/` (read-write). `.env`, the database, the encryption-key copy and backups are not reachable by workflows.
- **Environment:** `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`.
- **Rendering:** the HTML is built from escaped text and the browser runs with JavaScript disabled and the network blocked. AI output is never run as code.
- See [../SECURITY.md](../SECURITY.md).

## 11. Zero-cost bill of materials

| Item | Cost | Notes |
|---|---|---|
| n8n Community Edition (self-hosted) | Free | Sustainable Use License, local use |
| n8n Data Tables | Free | Built into n8n, stored in SQLite |
| Gemini API free tier | Free | Per-model limits are shown in AI Studio. Free-tier content may be used by Google. |
| Google Sheets, Drive, Slides APIs | Free | Personal Google account, OAuth app in "Testing" mode |
| Playwright-core, Inter font (OFL), Ajv | Free | Project-local npm packages, pinned |
| Meta Business Suite, Ads Manager | Free tools | **Ad spend is the only cost: PKR 2,000, launched manually** |

## 12. Key decisions

| # | Decision | Reason |
|---|---|---|
| D1 | n8n Data Tables first, Google Sheets later through WF-00 | Development needs no Google credentials, and the storage backend can be swapped |
| D2 | HTTP Request node for Gemini (not the LangChain Gemini node) | Full control of endpoint, headers, JSON mode and errors; the model comes from config |
| D3 | Host-side rendering, no renderer container | Keeps the resource limits; reuses the cached Chromium |
| D4 | Manual publishing by default | Instagram API publishing needs public image URLs and Meta app permissions |
| D5 | Deterministic IDs and upserts | Re-runs are safe, which is the basis of duplicate prevention |
| D6 | Keep the `n8n Assistant model` credential untouched | It belongs to you and is not used by this project |
