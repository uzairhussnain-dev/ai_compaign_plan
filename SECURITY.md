# Security

This file describes the security configuration as actually deployed (infrastructure 2026-12-12; workflow file access added in project Phase 2, 2026-12-12).

## Threat model

- Single-user laptop, local-only service. n8n must never be reachable from the LAN or the Internet.
- Secrets: the n8n encryption key, plus API keys and OAuth tokens added in later phases.
- Paid services must never be triggered. Ad spend is always launched manually by a human in Meta Ads Manager.

## Network exposure

| Item | Configuration |
|---|---|
| n8n UI/API | Published as `127.0.0.1:5678:5678`, so only this laptop can connect. Verified: the LAN IP is refused. |
| Task broker (5679) | Internal to the container (`127.0.0.1` inside the container), not published |
| PostgreSQL | **Not installed.** n8n uses built-in SQLite. |
| Docker socket | **Not mounted** into any container |
| Docker network | Dedicated bridge `insta-campaign-net`, shared with no other containers |
| Host firewall | UFW active (unchanged) |

Webhooks therefore only work from this laptop. Exposing n8n publicly (for example with a tunnel for
Meta webhooks) is **not** configured, and needs a separate security review first.

## Secrets handling

- `.env` holds `N8N_ENCRYPTION_KEY` (64 hex characters, from `openssl rand -hex 32`) and the pinned `N8N_VERSION`.
  - Permissions `600` (owner read/write only), excluded by `.gitignore`.
  - The key was written straight to the file and never printed to the terminal or logs.
- n8n also keeps a copy of the key in `data/n8n/config` (permissions `600`, inside the `700` `data/` folder,
  git-ignored). It matches `.env`.
- API keys and OAuth tokens (Gemini, Google, Meta) will be stored **in n8n's encrypted credential store**,
  not in `.env` or in workflow JSON.
- `N8N_BLOCK_ENV_ACCESS_IN_NODE=true` stops Code nodes and expressions from reading environment variables,
  including the encryption key.
- `.gitignore` excludes `.env*` (except `.env.example`), `data/`, `backups/`, SQLite files, `*.pem`/`*.key`,
  and common credential and token JSON file names.
- **Losing the encryption key makes every saved credential unreadable.** Back it up together with `data/`.

**Never** paste `.env`, OAuth client secrets, access tokens or passwords into chat, issues, screenshots or commits.

## Container hardening

| Control | Setting |
|---|---|
| User | Runs as non-root `node` (uid 1000) |
| Capabilities | `cap_drop: [ALL]` |
| Privilege escalation | `no-new-privileges:true` |
| Privileged mode | Off |
| Host security | AppArmor `docker-default` and the default seccomp profile (unchanged; nothing disabled) |
| Init | `tini` (from the image entrypoint) |
| Memory | Limit 1536 MiB, reservation 384 MiB |
| CPU | Limit 2.0 cores |
| PIDs | Limit 512 |
| Restart | `unless-stopped` |
| Health check | `wget http://127.0.0.1:5678/healthz` every 30 s, 5 retries, 60 s start period |
| Logs | `json-file`, 10 MB × 5 files per container (≤ 50 MB) |
| Image | Official `docker.n8n.io/n8nio/n8n`, version pinned (3.5.6) |

## Telemetry and phone-home: disabled

`N8N_DIAGNOSTICS_ENABLED=false` (with empty frontend/backend diagnostics config),
`N8N_VERSION_NOTIFICATIONS_ENABLED=false`, `N8N_TEMPLATES_ENABLED=false`,
`N8N_PERSONALIZATION_ENABLED=false`, `N8N_HIRING_BANNER_ENABLED=false`, `N8N_AI_ENABLED=false`,
`EXTERNAL_FRONTEND_HOOKS_URLS=""`, `N8N_PUBLIC_API_SWAGGERUI_DISABLED=true`.

Verified at idle: no established outbound connections from the container.
Side effect: the template gallery and the "new version available" notice are unavailable.

## Workflow file access

| Setting | Value |
|---|---|
| `N8N_RESTRICT_FILE_ACCESS_TO` | `/home/node/.n8n-files`. File nodes (Read/Write Files from Disk) can only use this folder. |
| `N8N_BLOCK_FILE_ACCESS_TO_N8N_FILES` | `true`. `~/.n8n` (database, encryption-key copy) is blocked. |
| `config/` → `.n8n-files/config` | **read-only** bind mount |
| `templates/` → `.n8n-files/templates` | **read-only** bind mount |
| `assets/generated/` → `.n8n-files/generated` | read-write. The only writable folder. |
| Not mounted anywhere workflows can reach | `.env`, `data/`, `backups/`, `node_modules/`, `scripts/`, `tests/` |
| Execute Command / Local File Trigger nodes | Disabled (n8n default `NODES_EXCLUDE`, unchanged) |

Verified 2026-12-12 inside the container: writing to `config/` and `templates/` fails, writing to `generated/` works,
and no `.env` or database is visible under `.n8n-files`.

## Rendering safety

`npm run render` loads generated HTML into headless Chromium with **JavaScript disabled**, **all network requests
blocked** (offline context and route abort) and fonts embedded as data URLs. Template values are HTML-escaped by
the template engine, and only the trusted partials (`shared_css`, `motif_svg`, `logo_svg`, `brand_css`) are inserted raw. Generated
text is never run as code.

## Git

Local repository only, with no remote. `.gitignore` excludes `.env*` (except `.env.example`), `secrets/`, `data/`, `backups/`,
`*.tar.gz`, SQLite files, keys/certificates, OAuth/credential/token JSON files, `node_modules/` and `assets/generated/*`.
`tests/repo-safety.test.mjs` checks these rules and checks that the encryption key appears in no file Git would track.
Workflow exports reference credentials **by name/ID only**. n8n does not put secrets in workflow JSON.

## Data protection

- SQLite DB, config and event logs are in `data/n8n/` (folder permissions `700`; only `ozi` can read them).
- Execution history is pruned after 14 days (`EXECUTIONS_DATA_MAX_AGE=336`) or 5,000 executions, which
  limits how long personal or campaign data is kept.
- Execution timeout: 600 s by default, 1,800 s maximum.

## Host-level notes

- Docker comes from the official `download.docker.com` apt repository, signed with key
  `9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88`.
- The user `ozi` is in the `docker` group, which is **effectively root access** on this machine.
  That is acceptable on a personal laptop, but never run untrusted images or compose files.
- No changes were made to `/etc/docker/daemon.json`, AppArmor, UFW, or other system security settings.

## Known limitations and follow-ups

1. **Plain HTTP on loopback.** `N8N_SECURE_COOKIE=false` is needed because there is no HTTPS. That is acceptable
   only because traffic never leaves the machine. Turn it back on if n8n is ever exposed behind TLS.
2. **Internal task-runner mode.** n8n 3.5.6 logs a deprecation notice for internal runner mode (still the default
   and still working). A later option is external mode with a separate runner container and a shared auth token.
3. **No Python runner.** The image does not include Python, so Python Code nodes are unavailable.
   JavaScript Code nodes work. This is expected, and the planned workflows don't need Python.
4. ~~Owner account not yet created.~~ Done: the owner account exists (confirmed 2026-12-12).
5. Backups are manual: `npm run backup` (online SQLite backup + key copy + `.env`). Archives contain secrets:
   they are created with permissions `600` in the `700` `backups/` folder. Never upload them to a public location.
6. **Gemini free tier:** Google may use free-tier prompts and responses to improve its products. Prompts must contain
   only brand and campaign text, never personal data.
7. **Existing credential `n8n Assistant model`** (type `openAiApi`) was created by the owner. This project does not use,
   read or modify it.

## Reporting and rotation

If a secret leaks:
- **Gemini, Google or Meta tokens:** revoke them in the provider console and re-create the credential in n8n.
- **Encryption key:** create a new instance with a new key, then re-enter all credentials. n8n has no in-place key rotation.
