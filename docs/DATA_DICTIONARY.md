# Data Dictionary

> **Generated file** — edit `config/data-model.json`, then run `npm run docs:data`. Tests fail if this file is out of date.

Backend: n8n Data Tables during development (table name = `settings.data.table_prefix` + key, e.g. `mkt_campaigns`). The same columns map 1:1 to Google Sheets tabs when `settings.data.backend` is `google_sheets`. All reads/writes go through **WF-00 | Data Access**.

## Conventions

- **column types**: string | number | boolean | date (n8n Data Table types). JSON values are stored as JSON strings in columns marked json:true.
- **timestamps**: ISO 8601 with offset, Asia/Karachi (e.g. 2026-12-15T09:00:00+05:00). Dates without time use YYYY-MM-DD.
- **missing metrics**: Unknown or unavailable metrics are stored as empty (null), never as 0. 0 means a real measured zero.
- **ids**: Human-readable, deterministic where possible so re-runs are idempotent. Each table has exactly one primary key column (pk:true).
- **n8n system columns**: n8n Data Tables add their own id, createdAt and updatedAt columns automatically; these are not used as business keys.

## Tables

| # | Sheet tab | Data Table key | Primary key | Purpose |
|---|---|---|---|---|
| 1 | Brand Settings | `brand_settings` | `setting_key` | Key/value store of brand settings, mirrored from config/brand.json so workflows and Sheets users see the same values. |
| 2 | Campaigns | `campaigns` | `campaign_id` | One row per initialized campaign (WF-01). Duplicate initialization is blocked by campaign_id and config_hash. |
| 3 | Audience Personas | `audience_personas` | `persona_id` | Personas produced by WF-02. Illustrative archetypes, not real people. |
| 4 | Content Calendar | `content_calendar` | `calendar_id` | Five-day plan from WF-02. One row per planned post/story/reel. |
| 5 | Generated Content | `generated_content` | `content_id` | Copy produced by WF-03 for a calendar item. New version per regeneration; content_hash prevents saving identical duplicates. |
| 6 | Creative Assets | `creative_assets` | `asset_id` | HTML/PNG creatives from WF-04 and the host render script. |
| 7 | Publishing Logs | `publishing_logs` | `publish_key` | Approval and publishing record (WF-05). publish_key is unique so the same content is never published twice to the same placement. |
| 8 | Ad Analytics | `ad_analytics` | `record_id` | Raw advertising metrics exactly as reported by Meta (API or Ads Manager CSV export). Never estimated. |
| 9 | Daily Performance | `daily_performance` | `perf_id` | Per-day KPIs computed by WF-07 from ad_analytics using the formulas in docs/DATA_DICTIONARY.md. Null when inputs are missing. |
| 10 | Analysis Insights *(supporting)* | `analysis_insights` | `insight_id` | Supporting table. WF-07 output, kept separate from metrics: every row is labelled as a calculated fact or an AI-generated opinion. |
| 11 | Execution Log *(supporting)* | `execution_log` | `log_id` | Supporting table. One row per workflow run step worth auditing (start, success, skip-as-duplicate). |
| 12 | Error Log *(supporting)* | `error_log` | `error_id` | Supporting table written by WF-99 for any failed workflow execution. |

## Relationships

```mermaid
erDiagram
  campaigns ||--o{ audience_personas : "campaign_id"
  campaigns ||--o{ content_calendar : "campaign_id"
  audience_personas ||--o{ content_calendar : "persona_id"
  content_calendar ||--o{ generated_content : "calendar_id"
  campaigns ||--o{ generated_content : "campaign_id"
  generated_content ||--o{ creative_assets : "content_id"
  campaigns ||--o{ creative_assets : "campaign_id"
  generated_content ||--o{ publishing_logs : "content_id"
  campaigns ||--o{ publishing_logs : "campaign_id"
  campaigns ||--o{ ad_analytics : "campaign_id"
  generated_content ||--o{ ad_analytics : "content_id"
  campaigns ||--o{ daily_performance : "campaign_id"
  campaigns ||--o{ analysis_insights : "campaign_id"
```

| From column | References | Cardinality |
|---|---|---|
| `audience_personas.campaign_id` | `campaigns.campaign_id` | many-to-one |
| `content_calendar.campaign_id` | `campaigns.campaign_id` | many-to-one |
| `content_calendar.persona_id` | `audience_personas.persona_id` | many-to-one (optional) |
| `generated_content.calendar_id` | `content_calendar.calendar_id` | many-to-one |
| `generated_content.campaign_id` | `campaigns.campaign_id` | many-to-one |
| `creative_assets.content_id` | `generated_content.content_id` | many-to-one |
| `creative_assets.campaign_id` | `campaigns.campaign_id` | many-to-one |
| `publishing_logs.content_id` | `generated_content.content_id` | many-to-one |
| `publishing_logs.campaign_id` | `campaigns.campaign_id` | many-to-one |
| `ad_analytics.campaign_id` | `campaigns.campaign_id` | many-to-one |
| `ad_analytics.content_id` | `generated_content.content_id` | many-to-one (optional) |
| `daily_performance.campaign_id` | `campaigns.campaign_id` | many-to-one |
| `analysis_insights.campaign_id` | `campaigns.campaign_id` | many-to-one |

## Brand Settings (`brand_settings`)

Key/value store of brand settings, mirrored from config/brand.json so workflows and Sheets users see the same values.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `setting_key` | string | yes | PK | dot.path, e.g. visual.colors.primary | `brand_name` |
| `setting_value` | string | yes |  | string; JSON for objects/arrays | `BRAND_NAME_PLACEHOLDER` |
| `value_type` | string | yes |  | one of: `string`, `number`, `boolean`, `json` | `string` |
| `source` | string | yes |  | one of: `config_file`, `workflow_generated`, `manual`; config_file = mirrored from config/brand.json (WF-01); workflow_generated = written by a workflow, e.g. strategy.<campaign_id>.* (WF-02); manual = edited by you | `config_file` |
| `updated_at` | date | yes |  |  | `2026-12-12T11:30:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "setting_key": "brand_name",
  "setting_value": "BRAND_NAME_PLACEHOLDER",
  "value_type": "string",
  "source": "config_file",
  "updated_at": "2026-12-12T11:30:00+05:00"
}
```

</details>

## Campaigns (`campaigns`)

One row per initialized campaign (WF-01). Duplicate initialization is blocked by campaign_id and config_hash.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `campaign_id` | string | yes | PK | CMP-<YYYYMMDD start>-<8 hex of sha256(name\|start\|platform\|country)> | `CMP-20261215-3fa91c07` |
| `campaign_name` | string | yes |  | 3-120 chars | `Instagram Awareness Pilot - AI & Business Automation` |
| `brand_name` | string | yes |  |  | `BRAND_NAME_PLACEHOLDER` |
| `niche` | string | yes |  |  | `AI & Business Automation` |
| `platform` | string | yes |  | one of: `instagram` | `instagram` |
| `country` | string | yes |  | ISO 3166-1 alpha-2 | `PK` |
| `target_audience` | string | yes |  | JSON array of segment names; (JSON string) | `["Small businesses","Startups"]` |
| `objective` | string | yes |  | one of: `awareness_engagement` | `awareness_engagement` |
| `start_date` | date | yes |  | YYYY-MM-DD, not in the past at initialization | `2026-12-15` |
| `end_date` | date | yes |  | start_date + duration_days - 1 | `2026-12-19` |
| `duration_days` | number | yes |  | integer 1-30 | `5` |
| `budget_total` | number | yes |  | > 0 and <= settings.ads.budget_cap | `2000` |
| `budget_daily` | number | yes |  | budget_total / duration_days, rounded down | `400` |
| `currency` | string | yes |  | one of: `PKR` | `PKR` |
| `status` | string | yes |  | one of: `initialized`, `strategy_ready`, `content_ready`, `creatives_ready`, `running`, `completed`, `cancelled` | `initialized` |
| `config_hash` | string | yes |  | sha256 of normalized campaign config | `9c1e…` |
| `created_at` | date | yes |  |  | `2026-12-12T11:30:00+05:00` |
| `updated_at` | date | yes |  |  | `2026-12-12T11:30:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "campaign_id": "CMP-20261215-3fa91c07",
  "campaign_name": "Instagram Awareness Pilot - AI & Business Automation",
  "brand_name": "BRAND_NAME_PLACEHOLDER",
  "niche": "AI & Business Automation",
  "platform": "instagram",
  "country": "PK",
  "target_audience": "[\"Small businesses\",\"Startups\"]",
  "objective": "awareness_engagement",
  "start_date": "2026-12-15",
  "end_date": "2026-12-19",
  "duration_days": 5,
  "budget_total": 2000,
  "budget_daily": 400,
  "currency": "PKR",
  "status": "initialized",
  "config_hash": "9c1e…",
  "created_at": "2026-12-12T11:30:00+05:00",
  "updated_at": "2026-12-12T11:30:00+05:00"
}
```

</details>

## Audience Personas (`audience_personas`)

Personas produced by WF-02. Illustrative archetypes, not real people.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `persona_id` | string | yes | PK | PER-<campaign_id>-<nn> | `PER-CMP-20261215-3fa91c07-01` |
| `campaign_id` | string | yes | FK → `campaigns.campaign_id` |  | `CMP-20261215-3fa91c07` |
| `persona_name` | string | yes |  | archetype label, not a real person | `Busy boutique owner` |
| `segment_id` | string | yes |  | one of brand.audience_segments[].id | `seg_small_business` |
| `description` | string | yes |  |  | `Runs a clothing shop in Lahore and answers customer questions on WhatsApp all day.` |
| `pain_points` | string | yes |  | JSON array, 2-6 items; (JSON string) | `["Repeating the same answers on WhatsApp"]` |
| `goals` | string | yes |  | JSON array, 1-5 items; (JSON string) | `["Reply to customers faster"]` |
| `objections` | string |  |  | JSON array; (JSON string) | `["Worried it will feel robotic"]` |
| `relevant_services` | string | yes |  | JSON array of brand.services[].id; (JSON string) | `["svc_whatsapp"]` |
| `source` | string | yes |  | one of: `ai_generated`, `template_fallback`, `manual` | `ai_generated` |
| `model` | string |  |  | model id when source=ai_generated | `gemini-3.8-flash` |
| `created_at` | date | yes |  |  | `2026-12-12T11:35:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "persona_id": "PER-CMP-20261215-3fa91c07-01",
  "campaign_id": "CMP-20261215-3fa91c07",
  "persona_name": "Busy boutique owner",
  "segment_id": "seg_small_business",
  "description": "Runs a clothing shop in Lahore and answers customer questions on WhatsApp all day.",
  "pain_points": "[\"Repeating the same answers on WhatsApp\"]",
  "goals": "[\"Reply to customers faster\"]",
  "objections": "[\"Worried it will feel robotic\"]",
  "relevant_services": "[\"svc_whatsapp\"]",
  "source": "ai_generated",
  "model": "gemini-3.8-flash",
  "created_at": "2026-12-12T11:35:00+05:00"
}
```

</details>

## Content Calendar (`content_calendar`)

Five-day plan from WF-02. One row per planned post/story/reel.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `calendar_id` | string | yes | PK | CAL-<campaign_id>-D<day>-<slot nn> | `CAL-CMP-20261215-3fa91c07-D1-01` |
| `campaign_id` | string | yes | FK → `campaigns.campaign_id` |  | `CMP-20261215-3fa91c07` |
| `day_number` | number | yes |  | integer 1..duration_days | `1` |
| `scheduled_date` | date | yes |  | within campaign start/end | `2026-12-15` |
| `scheduled_time` | string | yes |  | HH:MM, Asia/Karachi | `19:00` |
| `format` | string | yes |  | one of: `feed_post`, `carousel`, `story`, `reel` | `carousel` |
| `content_pillar` | string | yes |  | one of the pillars defined by WF-02 | `Education` |
| `service_id` | string | yes |  | brand.services[].id | `svc_whatsapp` |
| `persona_id` | string |  | FK → `audience_personas.persona_id` |  | `PER-CMP-20261215-3fa91c07-01` |
| `topic` | string | yes |  | 5-160 chars | `3 WhatsApp replies you can automate today` |
| `goal` | string | yes |  | one of: `awareness`, `engagement`, `profile_visits`, `follows` | `engagement` |
| `status` | string | yes |  | one of: `planned`, `content_generated`, `creative_ready`, `approved`, `published`, `skipped` | `planned` |
| `created_at` | date | yes |  |  | `2026-12-12T11:35:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "calendar_id": "CAL-CMP-20261215-3fa91c07-D1-01",
  "campaign_id": "CMP-20261215-3fa91c07",
  "day_number": 1,
  "scheduled_date": "2026-12-15",
  "scheduled_time": "19:00",
  "format": "carousel",
  "content_pillar": "Education",
  "service_id": "svc_whatsapp",
  "persona_id": "PER-CMP-20261215-3fa91c07-01",
  "topic": "3 WhatsApp replies you can automate today",
  "goal": "engagement",
  "status": "planned",
  "created_at": "2026-12-12T11:35:00+05:00"
}
```

</details>

## Generated Content (`generated_content`)

Copy produced by WF-03 for a calendar item. New version per regeneration; content_hash prevents saving identical duplicates.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `content_id` | string | yes | PK | CNT-<calendar_id>-v<n> | `CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1` |
| `calendar_id` | string | yes | FK → `content_calendar.calendar_id` |  | `CAL-CMP-20261215-3fa91c07-D1-01` |
| `campaign_id` | string | yes | FK → `campaigns.campaign_id` |  | `CMP-20261215-3fa91c07` |
| `version` | number | yes |  | integer >= 1 | `1` |
| `format` | string | yes |  | one of: `feed_post`, `carousel`, `story`, `reel` | `carousel` |
| `hook` | string | yes |  | <= 90 chars | `Still typing the same reply 50 times a day?` |
| `caption` | string | yes |  | <= 2,200 chars (Instagram limit); no fabricated claims | `Many shops answer the same questions on WhatsApp every day…` |
| `cta` | string | yes |  | <= 60 chars, soft CTA | `Follow for simple automation tips` |
| `hashtags` | string | yes |  | JSON array, 3-15 tags, each ^#[A-Za-z0-9_]+$; total with caption <= 30 tags; (JSON string) | `["#SmallBusinessPakistan","#WhatsAppBusiness"]` |
| `carousel_slides` | string |  |  | JSON array of {title, body} (3-10) when format=carousel; (JSON string) | `[{"title":"Problem","body":"…"}]` |
| `reel_script` | string |  |  | JSON {duration_seconds, scenes:[{seconds, on_screen_text, voiceover, visual}]} when format=reel; (JSON string) | `{"duration_seconds":20,"scenes":[]}` |
| `alt_text` | string | yes |  | <= 300 chars accessibility description | `Graphic listing three WhatsApp messages a shop can automate.` |
| `source` | string | yes |  | one of: `ai_generated`, `template_fallback`, `manual_edit` | `ai_generated` |
| `model` | string |  |  |  | `gemini-3.8-flash` |
| `prompt_version` | string | yes |  |  | `v1` |
| `quality_score` | number | yes |  | 0-100 from automated checks (not an AI opinion) | `92` |
| `quality_issues` | string | yes |  | JSON array of check failures; [] when clean; (JSON string) | `[]` |
| `status` | string | yes |  | one of: `draft`, `validated`, `needs_review`, `rejected`, `approved` | `validated` |
| `content_hash` | string | yes |  | sha256 of hook+caption+slides+script | `a41f…` |
| `created_at` | date | yes |  |  | `2026-12-12T11:40:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "content_id": "CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1",
  "calendar_id": "CAL-CMP-20261215-3fa91c07-D1-01",
  "campaign_id": "CMP-20261215-3fa91c07",
  "version": 1,
  "format": "carousel",
  "hook": "Still typing the same reply 50 times a day?",
  "caption": "Many shops answer the same questions on WhatsApp every day…",
  "cta": "Follow for simple automation tips",
  "hashtags": "[\"#SmallBusinessPakistan\",\"#WhatsAppBusiness\"]",
  "carousel_slides": "[{\"title\":\"Problem\",\"body\":\"…\"}]",
  "reel_script": "{\"duration_seconds\":20,\"scenes\":[]}",
  "alt_text": "Graphic listing three WhatsApp messages a shop can automate.",
  "source": "ai_generated",
  "model": "gemini-3.8-flash",
  "prompt_version": "v1",
  "quality_score": 92,
  "quality_issues": "[]",
  "status": "validated",
  "content_hash": "a41f…",
  "created_at": "2026-12-12T11:40:00+05:00"
}
```

</details>

## Creative Assets (`creative_assets`)

HTML/PNG creatives from WF-04 and the host render script.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `asset_id` | string | yes | PK | AST-<content_id>-<variant>-<nn> | `AST-CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1-feed-01` |
| `content_id` | string | yes | FK → `generated_content.content_id` |  | `CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1` |
| `campaign_id` | string | yes | FK → `campaigns.campaign_id` |  | `CMP-20261215-3fa91c07` |
| `asset_type` | string | yes |  | one of: `feed`, `carousel_slide`, `story`, `reel_cover` | `feed` |
| `template_id` | string | yes |  | templates/<dir>/<file> without extension | `feed-post/feed-post` |
| `width` | number | yes |  | one of: `1080` | `1080` |
| `height` | number | yes |  | one of: `1350`, `1920` | `1350` |
| `html_path` | string | yes |  | path relative to assets/generated; npm run render creates the file from the WF-04 render job | `CMP-20261215-3fa91c07/html/AST-…-feed-01.html` |
| `png_path` | string |  |  | set by WF-04 after npm run render; null until then | `CMP-20261215-3fa91c07/png/AST-…-feed-01.png` |
| `png_sha256` | string |  |  |  | `5d0c…` |
| `drive_file_id` | string |  |  | only when Google Drive is connected |  |
| `render_status` | string | yes |  | one of: `ready_to_render`, `rendered`, `uploaded`, `failed` | `ready_to_render` |
| `created_at` | date | yes |  |  | `2026-12-12T11:45:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "asset_id": "AST-CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1-feed-01",
  "content_id": "CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1",
  "campaign_id": "CMP-20261215-3fa91c07",
  "asset_type": "feed",
  "template_id": "feed-post/feed-post",
  "width": 1080,
  "height": 1350,
  "html_path": "CMP-20261215-3fa91c07/html/AST-…-feed-01.html",
  "png_path": "CMP-20261215-3fa91c07/png/AST-…-feed-01.png",
  "png_sha256": "5d0c…",
  "drive_file_id": "",
  "render_status": "ready_to_render",
  "created_at": "2026-12-12T11:45:00+05:00"
}
```

</details>

## Publishing Logs (`publishing_logs`)

Approval and publishing record (WF-05). publish_key is unique so the same content is never published twice to the same placement.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `publish_key` | string | yes | PK | <content_id>\|<placement> | `CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1\|feed` |
| `content_id` | string | yes | FK → `generated_content.content_id` |  | `CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1` |
| `campaign_id` | string | yes | FK → `campaigns.campaign_id` |  | `CMP-20261215-3fa91c07` |
| `placement` | string | yes |  | one of: `feed`, `story`, `reel` | `feed` |
| `asset_ids` | string | yes |  | JSON array of creative_assets.asset_id; (JSON string) | `["AST-…-feed-01"]` |
| `approval_status` | string | yes |  | one of: `pending`, `approved`, `rejected`, `changes_requested` | `pending` |
| `approved_by` | string |  |  | null; WF-05 has no reviewer input yet |  |
| `approved_at` | date |  |  |  |  |
| `approval_notes` | string |  |  | your note on the last approval or rejection, max 500 characters | `Good, post as planned` |
| `approval_fingerprint` | string |  |  | SHA-256 of the approved text and images; if either changes, the post must be approved again | `7be1…` |
| `method` | string | yes |  | one of: `manual_meta_business_suite`, `instagram_graph_api` | `manual_meta_business_suite` |
| `publish_status` | string | yes |  | one of: `not_started`, `prepared`, `scheduled_manually`, `published`, `failed` | `not_started` |
| `scheduled_for` | date |  |  |  | `2026-12-15T19:00:00+05:00` |
| `published_at` | date |  |  | only from API response or owner confirmation |  |
| `ig_media_id` | string |  |  | only from Instagram API response |  |
| `permalink` | string |  |  |  |  |
| `error_message` | string |  |  |  |  |
| `updated_at` | date | yes |  |  | `2026-12-12T12:00:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "publish_key": "CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1|feed",
  "content_id": "CNT-CAL-CMP-20261215-3fa91c07-D1-01-v1",
  "campaign_id": "CMP-20261215-3fa91c07",
  "placement": "feed",
  "asset_ids": "[\"AST-…-feed-01\"]",
  "approval_status": "pending",
  "approved_by": "",
  "approved_at": "",
  "approval_notes": "Good, post as planned",
  "approval_fingerprint": "7be1…",
  "method": "manual_meta_business_suite",
  "publish_status": "not_started",
  "scheduled_for": "2026-12-15T19:00:00+05:00",
  "published_at": "",
  "ig_media_id": "",
  "permalink": "",
  "error_message": "",
  "updated_at": "2026-12-12T12:00:00+05:00"
}
```

</details>

## Ad Analytics (`ad_analytics`)

Raw advertising metrics exactly as reported by Meta (API or Ads Manager CSV export). Never estimated.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `record_id` | string | yes | PK | ADR-<report_date>-<8 hex of sha256(campaign\|adset\|ad\|date)> | `ADR-2026-12-15-77b2e0aa` |
| `campaign_id` | string | yes | FK → `campaigns.campaign_id` |  | `CMP-20261215-3fa91c07` |
| `report_date` | date | yes |  | YYYY-MM-DD, within campaign dates | `2026-12-15` |
| `meta_campaign_name` | string | yes |  |  | `Awareness Pilot` |
| `ad_set_name` | string |  |  |  | `PK 25-45 Business` |
| `ad_name` | string |  |  |  | `D1 Carousel WhatsApp` |
| `content_id` | string |  | FK → `generated_content.content_id` | manual mapping of ad to content |  |
| `source` | string | yes |  | one of: `meta_marketing_api`, `csv_import`, `manual_entry` | `csv_import` |
| `currency` | string | yes |  | one of: `PKR` | `PKR` |
| `amount_spent` | number |  |  | >= 0; null if not reported | `395.5` |
| `reach` | number |  |  | integer >= 0 or null | *(empty)* |
| `impressions` | number |  |  | integer >= reach or null | *(empty)* |
| `profile_visits` | number |  |  | integer >= 0 or null | *(empty)* |
| `link_clicks` | number |  |  | integer >= 0 or null | *(empty)* |
| `post_engagement` | number |  |  | integer >= 0 or null | *(empty)* |
| `results` | number |  |  | >= 0 or null | *(empty)* |
| `result_type` | string |  |  | as named by Ads Manager, e.g. Reach, Post engagement |  |
| `cost_per_result_reported` | number |  |  | as reported by Meta; computed values live in daily_performance | *(empty)* |
| `import_batch_id` | string | yes |  | IMP-<timestamp>-<file sha256 8 hex>; same file cannot be imported twice | `IMP-20261216T090000-1c2d3e4f` |
| `imported_at` | date | yes |  |  | `2026-12-16T09:00:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "record_id": "ADR-2026-12-15-77b2e0aa",
  "campaign_id": "CMP-20261215-3fa91c07",
  "report_date": "2026-12-15",
  "meta_campaign_name": "Awareness Pilot",
  "ad_set_name": "PK 25-45 Business",
  "ad_name": "D1 Carousel WhatsApp",
  "content_id": "",
  "source": "csv_import",
  "currency": "PKR",
  "amount_spent": 395.5,
  "reach": null,
  "impressions": null,
  "profile_visits": null,
  "link_clicks": null,
  "post_engagement": null,
  "results": null,
  "result_type": "",
  "cost_per_result_reported": null,
  "import_batch_id": "IMP-20261216T090000-1c2d3e4f",
  "imported_at": "2026-12-16T09:00:00+05:00"
}
```

</details>

## Daily Performance (`daily_performance`)

Per-day KPIs computed by WF-07 from ad_analytics using the formulas in docs/DATA_DICTIONARY.md. Null when inputs are missing.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `perf_id` | string | yes | PK | PRF-<campaign_id>-<report_date> | `PRF-CMP-20261215-3fa91c07-2026-12-15` |
| `campaign_id` | string | yes | FK → `campaigns.campaign_id` |  | `CMP-20261215-3fa91c07` |
| `report_date` | date | yes |  |  | `2026-12-15` |
| `day_number` | number | yes |  |  | `1` |
| `spend` | number |  |  |  | *(empty)* |
| `cumulative_spend` | number |  |  |  | *(empty)* |
| `budget_used_pct` | number |  |  | cumulative_spend / budget_total * 100 | *(empty)* |
| `reach` | number |  |  |  | *(empty)* |
| `impressions` | number |  |  |  | *(empty)* |
| `engagement` | number |  |  |  | *(empty)* |
| `link_clicks` | number |  |  |  | *(empty)* |
| `profile_visits` | number |  |  |  | *(empty)* |
| `results` | number |  |  |  | *(empty)* |
| `engagement_rate_reach_pct` | number |  |  | engagement / reach * 100 | *(empty)* |
| `engagement_rate_impr_pct` | number |  |  | engagement / impressions * 100 | *(empty)* |
| `ctr_pct` | number |  |  | link_clicks / impressions * 100 | *(empty)* |
| `cpm` | number |  |  | spend / impressions * 1000 | *(empty)* |
| `cpc` | number |  |  | spend / link_clicks | *(empty)* |
| `cost_per_result` | number |  |  | spend / results (results > 0) | *(empty)* |
| `frequency` | number |  |  | impressions / reach | *(empty)* |
| `data_completeness` | string | yes |  | one of: `complete`, `partial`, `missing` | `missing` |
| `missing_fields` | string | yes |  | (JSON string) | `["reach","impressions"]` |
| `computed_at` | date | yes |  |  | `2026-12-16T09:05:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "perf_id": "PRF-CMP-20261215-3fa91c07-2026-12-15",
  "campaign_id": "CMP-20261215-3fa91c07",
  "report_date": "2026-12-15",
  "day_number": 1,
  "spend": null,
  "cumulative_spend": null,
  "budget_used_pct": null,
  "reach": null,
  "impressions": null,
  "engagement": null,
  "link_clicks": null,
  "profile_visits": null,
  "results": null,
  "engagement_rate_reach_pct": null,
  "engagement_rate_impr_pct": null,
  "ctr_pct": null,
  "cpm": null,
  "cpc": null,
  "cost_per_result": null,
  "frequency": null,
  "data_completeness": "missing",
  "missing_fields": "[\"reach\",\"impressions\"]",
  "computed_at": "2026-12-16T09:05:00+05:00"
}
```

</details>

## Analysis Insights (`analysis_insights`) — supporting table

Supporting table. WF-07 output, kept separate from metrics: every row is labelled as a calculated fact or an AI-generated opinion.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `insight_id` | string | yes | PK | INS-<campaign_id>-<run timestamp>-<nn> | `INS-CMP-20261215-3fa91c07-20261220T100000-01` |
| `campaign_id` | string | yes | FK → `campaigns.campaign_id` |  | `CMP-20261215-3fa91c07` |
| `insight_type` | string | yes |  | one of: `calculated_fact`, `ai_opinion`, `recommendation`, `data_gap` | `calculated_fact` |
| `statement` | string | yes |  |  | `Day 2 had the highest engagement rate by reach (n/a until data is imported).` |
| `evidence` | string |  |  | metric values the statement relies on; (JSON string) | `{}` |
| `model` | string |  |  |  |  |
| `created_at` | date | yes |  |  | `2026-12-20T10:00:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "insight_id": "INS-CMP-20261215-3fa91c07-20261220T100000-01",
  "campaign_id": "CMP-20261215-3fa91c07",
  "insight_type": "calculated_fact",
  "statement": "Day 2 had the highest engagement rate by reach (n/a until data is imported).",
  "evidence": "{}",
  "model": "",
  "created_at": "2026-12-20T10:00:00+05:00"
}
```

</details>

## Execution Log (`execution_log`) — supporting table

Supporting table. One row per workflow run step worth auditing (start, success, skip-as-duplicate).

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `log_id` | string | yes | PK | LOG-<n8n execution id>-<step> | `LOG-1234-done` |
| `workflow` | string | yes |  |  | `WF-01 \| Campaign Initialization` |
| `execution_id` | string | yes |  |  | `1234` |
| `level` | string | yes |  | one of: `info`, `warn`, `error` | `info` |
| `event` | string | yes |  |  | `campaign_initialized` |
| `entity_id` | string |  |  |  | `CMP-20261215-3fa91c07` |
| `message` | string | yes |  | no secrets, no personal data | `Campaign created` |
| `logged_at` | date | yes |  |  | `2026-12-12T11:30:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "log_id": "LOG-1234-done",
  "workflow": "WF-01 | Campaign Initialization",
  "execution_id": "1234",
  "level": "info",
  "event": "campaign_initialized",
  "entity_id": "CMP-20261215-3fa91c07",
  "message": "Campaign created",
  "logged_at": "2026-12-12T11:30:00+05:00"
}
```

</details>

## Error Log (`error_log`) — supporting table

Supporting table written by WF-99 for any failed workflow execution.

| Column | Type | Req. | Key | Validation / rule | Example |
|---|---|---|---|---|---|
| `error_id` | string | yes | PK | ERR-<execution id> | `ERR-1240` |
| `workflow` | string | yes |  |  | `WF-03 \| AI Content Generator` |
| `execution_id` | string | yes |  |  | `1240` |
| `failed_node` | string |  |  |  | `Call Gemini API` |
| `error_message` | string | yes |  | truncated to 1,000 chars; secrets redacted | `429 RESOURCE_EXHAUSTED` |
| `execution_mode` | string |  |  |  | `manual` |
| `occurred_at` | date | yes |  |  | `2026-12-12T11:50:00+05:00` |

<details><summary>Example record</summary>

```json
{
  "error_id": "ERR-1240",
  "workflow": "WF-03 | AI Content Generator",
  "execution_id": "1240",
  "failed_node": "Call Gemini API",
  "error_message": "429 RESOURCE_EXHAUSTED",
  "execution_mode": "manual",
  "occurred_at": "2026-12-12T11:50:00+05:00"
}
```

</details>

## KPI formulas (used by WF-07)

All formulas return **empty (unavailable)** when an input is missing or a denominator is 0. They never substitute 0 or an estimate.

| KPI | Formula | Notes |
|---|---|---|
| Engagement rate (by reach) | post_engagement ÷ reach × 100 | Primary engagement KPI for an awareness campaign |
| Engagement rate (by impressions) | post_engagement ÷ impressions × 100 |  |
| CTR (link) | link_clicks ÷ impressions × 100 |  |
| CPM | amount_spent ÷ impressions × 1,000 | PKR per 1,000 impressions |
| CPC (link) | amount_spent ÷ link_clicks | PKR |
| Cost per result | amount_spent ÷ results | Only when results > 0 and result_type is known; Meta’s own figure is kept separately as cost_per_result_reported |
| Frequency | impressions ÷ reach |  |
| Budget used | cumulative_spend ÷ budget_total × 100 | Budget cap PKR 2,000 (settings.ads.budget_cap) |
| Data completeness | complete = all KPI inputs present; partial = some; missing = none | Listed per day in missing_fields |
