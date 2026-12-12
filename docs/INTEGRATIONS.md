# Integrations

Every integration is **optional and off by default**. The system runs end-to-end with none of them, using
Data Tables, template fallback content, manual publishing and CSV import.

**Never paste API keys, client secrets, tokens or passwords into a chat.** You enter them yourself in n8n
(**Credentials → Add credential**), where they are encrypted with `N8N_ENCRYPTION_KEY`.

| Integration | Status | Switch in `config/settings.json` | Verified |
|---|---|---|---|
| Gemini API | Designed, not configured | `ai.enabled` | Official docs checked 2026-12-12 (below) |
| Google Sheets | Designed, not configured | `data.backend = "google_sheets"` | Steps to re-verify in Phase 5 |
| Google Drive | Designed, not configured | `google.drive.enabled` | Phase 5 |
| Google Slides | Designed, not configured | `google.slides.enabled` | Phase 5 |
| Meta Business Suite | Manual process (default) | `publishing.mode = "manual_meta_business_suite"` | n/a (manual) |
| Instagram Graph API publishing | Disabled | `publishing.instagram_graph_api.enabled` | Phase 5 |
| Meta Marketing API (read-only insights) | Disabled; CSV import is the default | `ads.meta_marketing_api.enabled` | Phase 5 |

---

## 1. Gemini API (Google AI Studio)

### Verified facts (official pages, fetched 2026-12-12)

Sources: `ai.google.dev/gemini-api/docs/{pricing, models, rate-limits, api-key, available-regions}` (now served from `aistudio.google.com/docs/…`).

| Fact | Value |
|---|---|
| Free-tier text models (pricing page: "Free of charge") | **`gemini-3.8-flash`** (stable), **`gemini-3.6-flash`** (stable), `gemini-3.5-flash-lite` (stable), `gemini-4-hydrogen` (no stability label) |
| **Not** free | `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-argon` ("not available on the Free tier") |
| Deprecated (avoid) | `gemini-2.5-flash` (routed to `gemini-3.5-flash-lite`), `gemini-2.5-pro` (routed to `gemini-3.8-flash`), `gemini-4-argon` |
| Project defaults | `ai.model = gemini-3.8-flash`, `ai.fallback_model = gemini-3.5-flash-lite` |
| Free-tier rate limits | **Not published as numbers on the docs pages for these models.** The rate-limits page says to look in AI Studio: <https://aistudio.google.com/rate-limit>. Limits apply per Google Cloud **project** (not per key), daily quotas reset at midnight Pacific time, and they are "not guaranteed". **Check your own numbers there and set `ai.throttle.min_ms_between_calls` to match.** The default of 6,000 ms keeps us at or below 10 requests per minute. |
| Data use | Free tier: "Content used to improve our products". **Send no personal data.** Prompts contain only brand and campaign text. |
| Region | Pakistan is on the supported-countries list. |
| Endpoint | `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` |
| Auth | Header `x-goog-api-key: <key>` (documented on the API-key page). The `?key=` query form also exists, but we don't use it because URLs end up in logs. |
| Keys | Keys created after 2026-05-28 are restricted "auth keys" by default; unrestricted standard keys are rejected. Create the key in AI Studio and keep its default restrictions. |
| Request body | `contents[{role, parts[{text}]}]`, `systemInstruction`, `generationConfig{ maxOutputTokens, responseMimeType:"application/json", responseJsonSchema?, thinkingConfig? }`. `temperature` and `topK` are ignored on Gemini 3.6 Flash and newer. |
| Rate-limit error | HTTP **429 `RESOURCE_EXHAUSTED`**. The docs do not document a `Retry-After`/`retryDelay`, so we use fixed retries (3 tries, 5 s apart), then the template fallback. |

**Still to verify live (Phase 4/5, once you have a key):** whether `responseJsonSchema` is accepted on
`generateContent` for these models (the docs are ambiguous), and the actual per-minute and per-day limits for your project.
Until then, workflows request `responseMimeType: application/json` and validate the JSON themselves.

### Setup (you do this; about 5 minutes)

1. Open <https://aistudio.google.com/apikey> with your Google account and create an API key. Don't enable billing; the free tier needs none.
2. Check your limits at <https://aistudio.google.com/rate-limit>.
3. In n8n (<http://localhost:5678>): **Credentials → Add credential → Header Auth**.
   - Credential name: `Gemini API Key`
   - Name: `x-goog-api-key`
   - Value: *(paste your key here, in n8n only)*
4. Open **WF-02 | AI Marketing Strategist → Call Gemini API** and pick `Gemini API Key` in the credential field, then save. (The imported node ships without a credential: n8n refuses to publish a workflow that names a credential that does not exist yet. Alternatively tell me the credential exists and I link it by its ID, which is not a secret, in the build. The same step will apply to the Gemini nodes in WF-03 and WF-07.)
5. In `config/settings.json`, set `"ai": { "enabled": true, … }`. The container reads `config/` live, so no restart is needed. To try AI for one run only, call WF-02 with `ai_override: {"enabled": true}` instead.
6. Tell me "Gemini credential created". I'll run the live tests without ever seeing the key.

How WF-02 calls Gemini: `POST {endpoint_template with settings.ai.model}`, header from the credential, body `contents` + `generationConfig {maxOutputTokens, responseMimeType: application/json}`, timeout `settings.ai.timeout_ms`, 3 tries 5 s apart. The reply is parsed and checked with the same rules as the template strategy (IDs from brand.json, 5-day calendar, carousel/reel/story present, no statistics, clients, testimonials or guarantees). Any failure (no credential, 429 RESOURCE_EXHAUSTED after retries, timeout, invalid JSON, a rule broken) → template strategy, with the reason stored in the run result and the execution log.

### If Gemini is unavailable

- `ai.enabled=false`, an expired key, a quota hit or an outage → workflows use **template fallback** content
  (`source = template_fallback`). It is clearly labelled, contains no invented claims, and you can edit it before approval.
- Optional future fallback: another provider through the same HTTP Request pattern. Paid OpenAI is never required.

---

## 2. Google Sheets, Drive and Slides (OAuth2)

All three use **free** Google APIs with your own Google account. No billing account is needed for these APIs.
*Exact console labels will be re-checked in Phase 5.*

1. Google Cloud Console → create a project (e.g. `insta-campaign-n8n`).
2. **APIs & Services → Library** → enable **Google Sheets API**, **Google Drive API** and **Google Slides API**.
3. **OAuth consent screen** → User type *External* → publishing status *Testing* → add **your own Google account** as a test user.
4. **Credentials → Create credentials → OAuth client ID** → *Web application*
   - Authorized redirect URI: `http://localhost:5678/rest/oauth2-credential/callback`
5. In n8n: **Credentials → Add credential** → *Google Sheets OAuth2 API* (name `Google Sheets (OAuth2)`). Paste the Client ID and Client Secret **into n8n**, then click *Sign in with Google*.
   Repeat for *Google Drive OAuth2 API* (`Google Drive (OAuth2)`) and *Google Slides OAuth2 API* (`Google Slides (OAuth2)`).
6. Create a spreadsheet with the nine business tabs (plus the three supporting tabs) and the exact column headers from
   [DATA_DICTIONARY.md](DATA_DICTIONARY.md). Phase 5 adds a helper that prints the headers for each tab.
7. In `config/settings.json`, set `data.google_sheets.enabled=true`, `data.google_sheets.spreadsheet_id="<id from the sheet URL>"`, `data.backend="google_sheets"`.

Notes:
- Apps in *Testing* mode have refresh tokens that expire after about 7 days, so you may need to reconnect. *(Verify in Phase 5.)*
- Use narrow scopes. n8n's Google credentials request the scopes their nodes need.
- Keep using Data Tables if you don't need Sheets; the data model is identical.

---

## 3. Meta Business Suite (manual publishing, default)

1. Create the Instagram account (Professional → Business), and link it to a Facebook Page in Meta Business Suite.
2. For each approved item, WF-05 writes a **publishing package** to `assets/generated/<campaign_id>/publish/<content_id>.md`
   (caption, hashtags, alt text, PNG file list and suggested PKT time), with the PNGs in `assets/generated/<campaign_id>/png/`.
3. In Meta Business Suite → **Create post / Create reel / Create story** → upload the PNGs → paste the caption → set the alt text → **Schedule**.
4. Confirm in the WF-05 form ("Scheduled in Meta Business Suite"), adding the permalink once it is live. Only then is `published_at` recorded.

## 4. Meta Ads Manager (manual, you control all spending)

- You create and launch the campaign yourself: objective **Awareness** or **Engagement**, location **Pakistan**,
  total budget **PKR 2,000** over 5 days (≈ PKR 400/day). **No workflow can create, edit or fund ads.**
- **Daily CSV export for WF-06:** Ads Manager → Reports → Export → CSV, at ad level, broken down by **Day**, with the columns:
  Reporting starts, Campaign name, Ad set name, Ad name, Amount spent (PKR), Reach, Impressions, Frequency,
  Link clicks, Post engagement, Instagram profile visits, Results, Result indicator, Cost per result.
  Upload it in the WF-06 form, or place it in `assets/generated/imports/`. *(Column names re-checked in Phase 5.)*

## 5. Instagram Graph API publishing (optional, disabled)

- Requires an Instagram **Business or Creator** account linked to a Facebook Page, a Meta developer app with the
  content-publishing permission, a long-lived access token, and the image at a **publicly reachable HTTPS URL**.
- This laptop-only setup has no public URL by design (n8n is bound to 127.0.0.1), so API publishing is **not practical**
  without separate public image hosting. Manual publishing stays the default. *(Exact permission names and limits are re-checked in Phase 5.)*

## 6. Meta Marketing API, read-only insights (optional, disabled)

- Only reads results (`GET /act_<ad_account_id>/insights`) with a read-only permission (`ads_read`).
  **Never** request ad-management permission.
- CSV import gives the same data with no app setup and is the recommended path for a 5-day experiment.
