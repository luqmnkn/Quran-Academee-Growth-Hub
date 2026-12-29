# Growth Hub Connections & Mobile Approval Setup

This guide connects your Vercel mobile dashboard to GitHub (for persistent approvals) and prepares your social media publisher connections without storing any API keys or passwords in code.

---

## 1. Enable Mobile Approvals (Vercel -> GitHub)

When you tap **Approve**, **Hold**, or **Request Changes** on your phone (Vercel), `/api/decision` verifies your **Owner PIN** and commits `state/approvals.json` straight to `luqmnkn/Quran-Academee-Growth-Hub`.

### Step A: Create a fine-grained GitHub token
1. Open GitHub -> **Settings** -> **Developer settings** -> **Personal access tokens** -> **Fine-grained tokens**.
2. Click **Generate new token**.
3. Under **Repository access**, select **Only select repositories** -> `luqmnkn/Quran-Academee-Growth-Hub`.
4. Under **Repository permissions**, set **Contents** to **Read and write**.
5. Generate and copy the token (never commit it to git).

### Step B: Add Environment Variables in Vercel
1. Open your **Vercel Project** -> **Settings** -> **Environment Variables**.
2. Add these variables (for Production & Preview):
   - `GITHUB_TOKEN` = the fine-grained token from Step A
   - `OWNER_PIN` = a private PIN you choose (e.g. 6 to 8 digits/chars) for approving posts on mobile
   - `GITHUB_REPO` = `luqmnkn/Quran-Academee-Growth-Hub` (optional; this is the default)
   - `GITHUB_BRANCH` = `main` (optional; this is the default)
3. Trigger a **Redeploy** in Vercel so the serverless API routes pick up the new environment variables.

Once set, opening the Growth Hub on mobile shows **`Vercel Live (GitHub Connected)`**.

---

## 2. Connect Your Social Media Platforms

All social media tokens stay inside **Vercel Environment Variables** (or your local `.env`), never inside code.

### Recommended: Metricool (1 connection for 4 platforms)
Connect Instagram, Facebook, TikTok, and YouTube inside Metricool, then add these environment variable names in Vercel:
- `METRICOOL_API_TOKEN`
- `METRICOOL_BLOG_ID`
- `METRICOOL_USER_ID` (optional)

### Alternative: Direct Platform APIs
- **Instagram / Facebook:** `META_ACCESS_TOKEN`, `INSTAGRAM_BUSINESS_ACCOUNT_ID`, `FACEBOOK_PAGE_ID`
- **YouTube:** `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`
- **TikTok:** `TIKTOK_ACCESS_TOKEN`
- **LinkedIn:** Stays **Read-Only / Manual** for account safety.

---

## 3. Sync Mobile Approvals Back to Your PC

Whenever you want your PC (`C:\AgentOps\social-media-employee\queue\*.md`) to pull decisions made on Vercel/mobile:

```powershell
cd C:\AgentOps\dashboard
npm run sync-approvals
```

You can also schedule `node C:\AgentOps\dashboard\scripts\sync-approvals.mjs` in **Windows Task Scheduler** (every 2 to 5 minutes) so mobile approvals automatically update your local queue hold boxes.

To push newly drafted posts and posters from your PC back up to Vercel:

```powershell
cd C:\AgentOps\dashboard
npm run sync
git add public/data-snapshot.json public/artwork/
git commit -m "Sync latest social queue snapshot"
git push origin main
```

---

## 4. Safety Note on Live Auto-Publishing

Approving a post marks it **Owner Approved** in `state/approvals.json` and clears `- [ ] hold this one` in `queue/*.md`. Actual live auto-publishing only activates when:
1. A publishing connector (such as Metricool) is connected, and
2. You add the destination names you want released under `publish_allow_list` in `C:\AgentOps\social-media-employee\plan\channels.md`.
