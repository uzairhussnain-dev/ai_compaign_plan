# Installation

This is the setup as it exists on this laptop, so it can be rebuilt if needed.

## Prerequisites (already present)

| Item | Version | Notes |
|---|---|---|
| Ubuntu | 24.04.5 LTS | |
| Docker Engine + Compose plugin | 29.10.1 / v5.8.0 | Official Docker apt repository |
| Node.js + npm | 24.x / 11.x | Host scripts only (rendering, validation, tests) |
| Chromium for rendering | Playwright cache `~/.cache/ms-playwright/chromium-*` | Reused, never downloaded by this project |

## 1. n8n

```bash
cd ~/active-sloth/personal/insta_compaign
cp .env.example .env && chmod 600 .env          # first time only
# set N8N_VERSION=3.5.6 and N8N_ENCRYPTION_KEY=$(openssl rand -hex 32)
docker compose config --quiet && docker compose up -d
docker compose ps                                # wait for (healthy)
```

Open <http://localhost:5678> and sign in with your owner account. After a restart, the editor can return 404 for a few
seconds after the health check first reports `healthy`; just reload.

**Mounts** (see `docker-compose.yml`):

| Host | Container | Mode |
|---|---|---|
| `data/n8n` | `/home/node/.n8n` | rw (database, config: never visible to workflows) |
| `config/` | `/home/node/.n8n-files/config` | **read-only** |
| `templates/` | `/home/node/.n8n-files/templates` | **read-only** |
| `assets/generated/` | `/home/node/.n8n-files/generated` | rw (the only writable workflow folder) |

## 2. Host tools

```bash
npm ci                 # installs pinned project-local packages (playwright-core, @fontsource/inter, ajv)
npm run validate       # config + data model + templates
npm test               # full test suite
npm run render:samples # renders sample PNGs to assets/generated/_samples/png/
```

If no Chromium is found, either set `PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome`, or run
`npx playwright-core install chromium`, which downloads it into your user cache. No root access needed.

## 3. Workflows (after Phase 3)

The workflow JSON files are imported **inactive** with the n8n CLI. The project's import script backs up first:

```bash
docker exec insta-campaign-n8n n8n import:workflow --separate --input=/home/node/.n8n-files/generated/import/
```

Phase 3 provides `scripts/import-workflows.sh`, which stages the files, imports them, and checks that
none of them is active.

## 4. Credentials (optional)

See [INTEGRATIONS.md](INTEGRATIONS.md). Everything works without credentials, using template fallback content and manual steps.

## 5. Backups

```bash
npm run backup      # backups/n8n-<timestamp>.tar.gz (chmod 600; contains secrets)
```

**Restore:**
1. Extract the archive into a temporary folder and run `sha256sum -c SHA256SUMS` there.
2. `docker compose stop n8n`
3. **Delete `data/n8n/database.sqlite-wal` and `data/n8n/database.sqlite-shm`.** The backup is a single consistent file, and a leftover WAL from the old database would corrupt it.
4. Copy back `data/n8n/database.sqlite`, `data/n8n/config` and `.env` (keep permissions 600).
5. `docker compose up -d`, then check that your workflows and credentials are listed.
