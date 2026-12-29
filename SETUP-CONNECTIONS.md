# Direct Social Media Publishing Setup (No Metricool Needed)

This Growth Hub now includes built-in direct publishing APIs (`api/publish.js` + `lib/publishers.mjs`) so you can approve and publish straight from Vercel or your PC without Metricool.

All keys stay strictly in **Vercel -> Settings -> Environment Variables** (never in code or GitHub).

---

## 1. Already Set (Cloud Approvals)
- `GITHUB_TOKEN` (fine-grained token, Contents: Read & Write on `luqmnkn/Quran-Academee-Growth-Hub`)
- `OWNER_PIN` (protects Approve, Hold, Request Changes, and Publish Now)

---

## 2. Direct Keys Needed Per Platform

### Instagram & Facebook (Meta Graph API v21.0)
Create a Meta App at `https://developers.facebook.com`, attach your Facebook Page and linked Instagram Business account (`@quranacademee1`), and generate a long-lived Page Access Token with `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, and `instagram_content_publish`.

Add in Vercel Environment Variables:
- `META_ACCESS_TOKEN`
- `FACEBOOK_PAGE_ID` (`102887065709034` from your Metricool brand details)
- `INSTAGRAM_BUSINESS_ACCOUNT_ID` (numeric IG Business Account ID for `@quranacademee1`)

### TikTok (Content Posting API v2)
Create an app at `https://developers.tiktok.com` with Content Posting API (`video.publish` / `video.upload`), authorize `@quranacademee`, and add:
- `TIKTOK_ACCESS_TOKEN`

### YouTube (Data API v3 - Videos / Shorts)
Create OAuth credentials in Google Cloud Console (`https://console.cloud.google.com`) with YouTube Data API v3 enabled, then add:
- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `YOUTUBE_REFRESH_TOKEN`

*(Note: YouTube requires an MP4/MOV video file URL for uploads; static image posts are for Instagram/Facebook/TikTok.)*

### LinkedIn
Stays **Read-Only / Manual** for account safety.

---

## 3. After Adding Any Keys in Vercel
1. Go to **Deployments** -> **Redeploy** so the serverless APIs pick up the new Environment Variables.
2. Open the **Connections** tab inside Growth Hub to verify the status changes to **`Direct Meta API`** / **`Connected`**.
3. On any **Owner Approved** post, tap **Publish Now** to post directly with no Metricool needed.
