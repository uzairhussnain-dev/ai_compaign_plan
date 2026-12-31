# AI Marketing Automation (University Experiment)

Local, zero-cost n8n automation for **FlowPilot** (@flowpilot.pk), a faceless
**AI & Business Automation** service brand, running a **5-day, PKR 2,000 Instagram awareness
campaign** aimed at small businesses and startups in Pakistan.

> Academic marketing experiment. No real customers or revenue are expected or claimed.
> No advertising money is spent automatically, nothing is published without your approval, and no results are fabricated.

## Status

| Phase | Scope | Status |
|---|---|---|
| Infra | Docker + n8n 3.5.6 (SQLite, 127.0.0.1 only) | Done (2026-12-12) |
| 1 | Inspection | Done |
| 2 | Architecture, data model, config, templates, rendering, docs, Git | Done (2026-12-12) |
| 3 | Build WF-00..08 + WF-99 as importable JSON | **In progress:** WF-00 Data Access, WF-99 Error Handler, WF-01 Campaign Initialization, WF-02 AI Marketing Strategist, WF-03 AI Content Generator, WF-04 Creative Generator WF-05 Content Approval and Publishing and WF-06 Ad Performance Monitoring built, imported inactive and tested (see `docs/TESTING.md`); WF-07 and WF-08 not started |
| 4 | Validation and tests of the workflows | Not started |
| 5 | Integration setup (Gemini, Google, Meta) | Not started |
| 6 | Final report | Not started |

## Project layout

```
.
├── config/                 brand.json, campaign.json, settings.json, data-model.json, schemas/, prompts/   (read-only in n8n)
├── templates/              feed-post/, carousel/, story/, reels/, _shared/, manifest.json        (read-only in n8n)
├── workflows/              WF-*.json (generated; import inactive) + src/ (Code-node JavaScript)
├── assets/
│   ├── generated/          HTML/PNG output, per campaign (the only folder n8n can write; git-ignored)
│   └── brand/              logo files once the brand exists
├── scripts/                render.mjs, validate-config.mjs, gen-data-dictionary.mjs, backup.sh, lib/
├── tests/                  node:test suites + fixtures
├── docs/                   ARCHITECTURE, DATA_DICTIONARY, WORKFLOW_DESIGN, INTEGRATIONS, INSTALLATION, TESTING, USER_GUIDE
├── docker-compose.yml      n8n service (no secrets)
├── .env                    SECRETS, chmod 600, git-ignored
├── data/                   n8n database + key copy (chmod 700, git-ignored, never visible to workflows)
└── backups/                verified backups (chmod 700, git-ignored, contain secrets)
```

The folder layout requested as `ai-marketing-automation/` lives directly in this directory (decided in Phase 1).

## Quick start

```bash
docker compose ps                 # n8n healthy at http://localhost:5678
npm ci                            # project-local tools (first time)
npm run validate                  # check config/
npm test                          # run all tests
npm run render:samples            # sample PNGs → assets/generated/_samples/png/
```

| npm script | Purpose |
|---|---|
| `npm run render` | Render workflow-generated HTML creatives to PNG (`-- --force`, `-- --dir <campaign_id>`) |
| `npm run render:samples` | Build and render the sample creatives |
| `npm run validate` | Validate configuration, data model and templates |
| `npm run docs:data` | Regenerate `docs/DATA_DICTIONARY.md` from `config/data-model.json` |
| `npm test` | All offline tests |
| `npm run build:workflows` | Generate workflow JSON from `scripts/workflows/` + `workflows/src/` (`-- --check` to verify) |
| `npm run validate:workflows` | Static checks of every workflow file |
| `npm run import:workflows` | Import `workflows/WF-*.json` into n8n, inactive (`-- --tests` adds the TEST harnesses) |
| `npm run test:workflows` | Live tests in the n8n server; temporarily publishes WF-00/WF-99/TEST workflows (local webhook, container-only) and restores the previous state |
| `npm run backup` | Online backup to `backups/` (contains secrets) |

## Stack

| Component | Value |
|---|---|
| Automation | n8n Community Edition **3.5.6** (`docker.n8n.io/n8nio/n8n`, pinned), container `insta-campaign-n8n` |
| Storage | n8n Data Tables (SQLite) now; Google Sheets later through **WF-00 Data Access** |
| AI | Gemini API free tier via HTTP Request (`gemini-3.8-flash`, fallback `gemini-3.5-flash-lite`), off until you add a key; template fallback otherwise |
| Creatives | HTML/CSS/SVG templates → PNG with headless Chromium (Playwright cache), 1080×1350 and 1080×1920 |
| Publishing | Manual via Meta Business Suite after approval in n8n |
| Ads | Launched and paid manually by you in Meta Ads Manager; results imported from CSV |

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components, data flow, duplicate prevention, error handling, decisions
- [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md): tables, columns, keys, relationships, validation rules, KPI formulas (generated)
- [docs/WORKFLOW_DESIGN.md](docs/WORKFLOW_DESIGN.md): specification of every workflow
- [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md): Gemini (checked 2026-12-12), Google, Meta setup
- [docs/INSTALLATION.md](docs/INSTALLATION.md) · [docs/TESTING.md](docs/TESTING.md) · [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- [SECURITY.md](SECURITY.md)

## Backup and restore

`npm run backup` creates `backups/n8n-<timestamp>.tar.gz` (chmod 600), with a consistent SQLite copy taken
while n8n keeps running, plus the key copy, `.env`, config, templates and workflows. Restore steps are in
[docs/INSTALLATION.md §5](docs/INSTALLATION.md). Keep one copy off the laptop, for example on an encrypted USB drive.

## Upgrading n8n

Not planned during the campaign. If needed: back up, change `N8N_VERSION` in `.env`, then
`docker compose pull && docker compose up -d`, and re-run the workflow validation (Phase 4 script).
