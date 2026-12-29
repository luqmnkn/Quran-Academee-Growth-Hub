import { hasEnv } from '../lib/publishers.mjs';

export function buildConnectionsReport() {
  const cloudApprovalsReady = hasEnv('GITHUB_TOKEN') && hasEnv('OWNER_PIN');
  const igReady = hasEnv('META_ACCESS_TOKEN') && hasEnv('INSTAGRAM_BUSINESS_ACCOUNT_ID');
  const fbReady = hasEnv('META_ACCESS_TOKEN') && hasEnv('FACEBOOK_PAGE_ID');
  const ytReady =
    hasEnv('GOOGLE_OAUTH_CLIENT_ID') &&
    hasEnv('GOOGLE_OAUTH_CLIENT_SECRET') &&
    hasEnv('YOUTUBE_REFRESH_TOKEN');
  const ttReady = hasEnv('TIKTOK_ACCESS_TOKEN');
  const metricoolReady = hasEnv('METRICOOL_API_TOKEN') && hasEnv('METRICOOL_BLOG_ID');

  return {
    checked_at: new Date().toISOString(),
    cloud_approvals: {
      label: 'GitHub + Vercel Cloud Approvals',
      configured: cloudApprovalsReady,
      vars: [
        { name: 'GITHUB_TOKEN', present: hasEnv('GITHUB_TOKEN'), purpose: 'Commits state/approvals.json & state/published.json to GitHub' },
        { name: 'OWNER_PIN', present: hasEnv('OWNER_PIN'), purpose: 'Protects Approve, Hold, and Direct Publish buttons on mobile' },
        { name: 'GITHUB_REPO', present: hasEnv('GITHUB_REPO'), purpose: 'Optional (defaults to luqmnkn/Quran-Academee-Growth-Hub)' }
      ]
    },
    direct_meta: {
      label: 'Direct Instagram & Facebook (No Metricool Needed)',
      configured: igReady || fbReady,
      vars: [
        { name: 'META_ACCESS_TOKEN', present: hasEnv('META_ACCESS_TOKEN'), purpose: 'Meta Page/IG token with pages_manage_posts & instagram_content_publish' },
        { name: 'INSTAGRAM_BUSINESS_ACCOUNT_ID', present: hasEnv('INSTAGRAM_BUSINESS_ACCOUNT_ID'), purpose: 'Numeric IG Business Account ID for @quranacademee1' },
        { name: 'FACEBOOK_PAGE_ID', present: hasEnv('FACEBOOK_PAGE_ID'), purpose: 'Numeric Facebook Page ID for Quran Academee' }
      ]
    },
    direct_video: {
      label: 'Direct YouTube & TikTok (No Metricool Needed)',
      configured: ytReady || ttReady,
      vars: [
        { name: 'TIKTOK_ACCESS_TOKEN', present: hasEnv('TIKTOK_ACCESS_TOKEN'), purpose: 'TikTok Content Posting API v2 token' },
        { name: 'GOOGLE_OAUTH_CLIENT_ID', present: hasEnv('GOOGLE_OAUTH_CLIENT_ID'), purpose: 'Google Cloud OAuth Client ID for YouTube Data API v3' },
        { name: 'GOOGLE_OAUTH_CLIENT_SECRET', present: hasEnv('GOOGLE_OAUTH_CLIENT_SECRET'), purpose: 'Google Cloud OAuth Client Secret' },
        { name: 'YOUTUBE_REFRESH_TOKEN', present: hasEnv('YOUTUBE_REFRESH_TOKEN'), purpose: 'YouTube channel OAuth refresh token (for Shorts/videos)' }
      ]
    },
    publisher_hub: {
      label: 'Optional Backup: Metricool',
      configured: metricoolReady,
      vars: [
        { name: 'METRICOOL_API_TOKEN', present: hasEnv('METRICOOL_API_TOKEN'), purpose: 'Optional backup if you ever want Metricool scheduling' },
        { name: 'METRICOOL_BLOG_ID', present: hasEnv('METRICOOL_BLOG_ID'), purpose: 'Optional Metricool brand ID' }
      ]
    },
    platforms: {
      instagram: {
        connected: igReady,
        mode: igReady ? 'Direct Meta API' : (metricoolReady ? 'Via Metricool Backup' : 'Not Connected'),
        env_names: ['META_ACCESS_TOKEN', 'INSTAGRAM_BUSINESS_ACCOUNT_ID']
      },
      facebook: {
        connected: fbReady,
        mode: fbReady ? 'Direct Meta API' : (metricoolReady ? 'Via Metricool Backup' : 'Not Connected'),
        env_names: ['META_ACCESS_TOKEN', 'FACEBOOK_PAGE_ID']
      },
      youtube: {
        connected: ytReady,
        mode: ytReady ? 'Direct YouTube API' : (metricoolReady ? 'Via Metricool Backup' : 'Not Connected'),
        env_names: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN']
      },
      tiktok: {
        connected: ttReady,
        mode: ttReady ? 'Direct TikTok API' : (metricoolReady ? 'Via Metricool Backup' : 'Not Connected'),
        env_names: ['TIKTOK_ACCESS_TOKEN']
      },
      linkedin: {
        connected: false,
        mode: 'Read-Only (Manual Safety Hold)',
        env_names: []
      }
    }
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  return res.status(200).json(buildConnectionsReport());
}
