# User Guide

How to run the campaign with this system. Steps marked **(Phase 3)** become available once the workflows are built.

## 0. Before you start

- [x] Brand name: **FlowPilot**, @flowpilot.pk. To change it, edit `config/brand.json` (`brand_name`, `handle`, `tagline`) and `config/campaign.json` (`brand_name`).
      When final, set `brand.status` to `"finalized"`. Validation refuses `finalized` while the name is still the placeholder.
- [ ] Optionally adjust `brand.visual.colors` / `typography`. Templates pick the changes up automatically.
- [ ] Choose the campaign start date (you'll enter it when you run WF-01).
- [ ] Run `npm run validate`.
- [ ] Optional: create the Gemini credential ([INTEGRATIONS.md §1](INTEGRATIONS.md)) and set `ai.enabled: true`.

## 1. Plan and create content (Phase 3)

| Step | Where | Result |
|---|---|---|
| WF-01 Campaign Initialization | n8n → open workflow → *Execute workflow* (or its form) | Campaign row with ID, dates, daily budget |
| WF-02 AI Marketing Strategist | n8n | Personas, content pillars, positioning, a 5-day calendar |
| WF-03 AI Content Generator | n8n | Captions, hooks, hashtags, carousel text, reel scripts, each quality-checked |
| WF-04 Creative Generator | n8n | Render job `assets/generated/<campaign>.render-job.json`, assets `ready_to_render` |
| Render PNGs | Terminal: `npm run render` | PNGs in `assets/generated/<campaign>/png/` |
| WF-04 again | n8n | Assets marked `rendered`, campaign `creatives_ready` |

Review anything marked `needs_review` before approval. **Template-fallback content** (`source = template_fallback`) is a
starting draft. Edit it freely.

## 2. Approve and publish

Open **WF-05** in the n8n editor. Your decisions go into the node **Manual Run Input**; edit its JSON, then click *Execute workflow*. WF-05 does not need to be published.

| Step | Manual Run Input |
|---|---|
| 1. See every post, its text and its images | `{ "action": "list_pending" }` |
| 2. Approve the posts you checked | `{ "action": "approve", "post_ids": ["D1-01", "D1-02"], "approval_notes": "Checked" }` |
| Or reject one | `{ "action": "reject", "post_ids": ["D3-01"], "approval_notes": "Rewrite the question" }` |
| 3. Build the publishing package | `{ "action": "prepare_package" }` |
| 4. Record what you really posted | `{ "action": "mark_published", "post_ids": ["D1-01"] }` |

Between steps 3 and 4 you create each post yourself in **Meta Business Suite**, using the text and image files listed in `assets/generated/<campaign_id>.publishing-package.json`. To check the package first: `node scripts/check-package.mjs <that file>`.

Look at the PNGs in `assets/generated/<campaign_id>/png/` and read each caption before you approve. If the text or an image changes afterwards, WF-05 asks for a new approval. Reels need a video: `npm run reels -- assets/generated/<campaign_id>.publishing-package.json` makes one per approved Reel in `assets/generated/<campaign_id>/reels/` (needs ffmpeg and python3-numpy). Scripts with their own design in `templates/reels/motion/` become animated videos with an original soundtrack (about 7 minutes each); others become simple silent ones. Use the image as the cover.

Nothing is ever published automatically, and a post marked as published can't be packaged again.

## 3. Launch ads (you, manually)

In **Meta Ads Manager**: Awareness or Engagement objective, Pakistan, small business and startup interests, **total PKR 2,000 over 5 days**.
Review and pay yourself. The system has no ability to create or fund ads.

## 4. Track results daily

1. In Ads Manager open the **Ads** tab, set the dates to the campaign, choose **Breakdown → Time → Day**, and export as **CSV** (columns in [INTEGRATIONS.md §4](INTEGRATIONS.md)).
2. Put the file in `assets/generated/imports/` and run **WF-06** in the editor. You can leave old files there; each file is imported only once, and a newer export corrects earlier days.
3. Run **WF-07**. It computes engagement rate, CTR, CPM, CPC and cost per result from **actual** data only, and keeps
   AI opinions separate from calculated facts. Missing data is reported as missing.

## 5. Final presentation (Phase 3)

Run **WF-08**, then `npm run presentation` → an editable `presentation.pptx` with 7 slides. Any metric that wasn't
imported shows **"Data unavailable"**. Nothing is estimated.

## Everyday commands

```bash
docker compose ps            # is n8n healthy?
npm run validate             # after editing config/
npm run render               # after WF-04; then run WF-04 again
npm run backup               # before big changes
npm test                     # full checks
```

## Rules the system enforces for you

- No invented clients, testimonials, statistics, results or guarantees in generated content (checked automatically).
- Ad budget never above PKR 2,000 in config or recommendations.
- Publishing only after your approval. Ads only launched by you.
