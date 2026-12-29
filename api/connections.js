function hasEnv(name) {
  return Boolean(process.env[name] && String(process.env[name]).trim().length > 0);
}

export function buildConnectionsReport() {
  const cloudApprovalsReady = hasEnv('GITHUB_TOKEN') && hasEnv('OWNER_PIN');
  const metricoolReady = hasEnv('METRICOOL_API_TOKEN') && hasEnv('METRICOOL_BLOG_ID');

  return {
    checked_at: new Date().toISOString(),
    cloud_approvals: {
      label: 'GitHub + Vercel Cloud Approvals',
      configured: cloudApprovalsReady,
      vars: [
        { name: 'GITHUB_TOKEN', present: hasEnv('GITHUB_TOKEN'), purpose: 'Lets Vercel commit state/approvals.json to GitHub' },
        { name: 'OWNER_PIN', present: hasEnv('OWNER_PIN'), purpose: 'Protects Approve / Hold / Request Changes on mobile' },
        { name: 'GITHUB_REPO', present: hasEnv('GITHUB_REPO'), purpose: 'Optional (defaults to luqmnkn/Quran-Academee-Growth-Hub)' }
      ]
    },
    publisher_hub: {
      label: 'Metricool Unified Scheduler (Recommended)',
      configured: metricoolReady,
      vars: [
        { name: 'METRICOOL_API_TOKEN', present: hasEnv('METRICOOL_API_TOKEN'), purpose: 'Connects Instagram, Facebook, TikTok, and YouTube' },
        { name: 'METRICOOL_BLOG_ID', present: hasEnv('METRICOOL_BLOG_ID'), purpose: 'Selects your Quran Academee brand workspace' },
        { name: 'METRICOOL_USER_ID', present: hasEnv('METRICOOL_USER_ID'), purpose: 'Optional account ID for Metricool API calls' }
      ]
    },
    platforms: {
      instagram: {
        connected: metricoolReady || (hasEnv('META_ACCESS_TOKEN') && hasEnv('INSTAGRAM_BUSINESS_ACCOUNT_ID')),
        mode: metricoolReady ? 'Via Metricool' : (hasEnv('META_ACCESS_TOKEN') && hasEnv('INSTAGRAM_BUSINESS_ACCOUNT_ID') ? 'Direct Meta API' : 'Not Connected'),
        env_names: ['META_ACCESS_TOKEN', 'INSTAGRAM_BUSINESS_ACCOUNT_ID']
      },
      facebook: {
        connected: metricoolReady || (hasEnv('META_ACCESS_TOKEN') && hasEnv('FACEBOOK_PAGE_ID')),
        mode: metricoolReady ? 'Via Metricool' : (hasEnv('META_ACCESS_TOKEN') && hasEnv('FACEBOOK_PAGE_ID') ? 'Direct Meta API' : 'Not Connected'),
        env_names: ['META_ACCESS_TOKEN', 'FACEBOOK_PAGE_ID']
      },
      youtube: {
        connected: metricoolReady || hasEnv('GOOGLE_OAUTH_CLIENT_ID'),
        mode: metricoolReady ? 'Via Metricool' : (hasEnv('GOOGLE_OAUTH_CLIENT_ID') ? 'Direct Google OAuth' : 'Not Connected'),
        env_names: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET']
      },
      tiktok: {
        connected: metricoolReady || hasEnv('TIKTOK_ACCESS_TOKEN'),
        mode: metricoolReady ? 'Via Metricool' : (hasEnv('TIKTOK_ACCESS_TOKEN') ? 'Direct TikTok API' : 'Not Connected'),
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
