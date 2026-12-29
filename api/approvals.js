const DEFAULT_REPO = 'luqmnkn/Quran-Academee-Growth-Hub';
const DEFAULT_BRANCH = 'main';
const APPROVALS_FILE = 'state/approvals.json';

function parseRepo(repoStr) {
  const clean = String(repoStr || DEFAULT_REPO).trim();
  const [owner, repo] = clean.split('/');
  if (!owner || !repo) throw new Error('GITHUB_REPO must be formatted as owner/repo');
  return { owner, repo };
}

export async function fetchGitHubApprovals() {
  const token = process.env.GITHUB_TOKEN;
  const branch = process.env.GITHUB_BRANCH || DEFAULT_BRANCH;
  const { owner, repo } = parseRepo(process.env.GITHUB_REPO);

  if (!token) {
    return { configured: false, reason: 'GITHUB_TOKEN is not set in Vercel Environment Variables' };
  }

  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${APPROVALS_FILE}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(apiUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'quran-academee-growth-hub'
    },
    cache: 'no-store'
  });

  if (res.status === 404) {
    return {
      configured: true,
      sha: null,
      approvals: { version: 1, updated_at: null, decisions: {} }
    };
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub read failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const content = Buffer.from(data.content || '', 'base64').toString('utf8');
  let parsed = { version: 1, updated_at: null, decisions: {} };
  try {
    const obj = JSON.parse(content);
    if (obj && typeof obj === 'object') {
      parsed = {
        version: obj.version || 1,
        updated_at: obj.updated_at || null,
        decisions: obj.decisions && typeof obj.decisions === 'object' ? obj.decisions : {}
      };
    }
  } catch {}

  return {
    configured: true,
    sha: data.sha || null,
    approvals: parsed
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const result = await fetchGitHubApprovals();
    if (!result.configured) {
      return res.status(200).json({
        configured: false,
        pinRequired: Boolean(process.env.OWNER_PIN),
        reason: result.reason,
        decisions: {},
        updated_at: null
      });
    }
    return res.status(200).json({
      configured: true,
      pinConfigured: Boolean(process.env.OWNER_PIN),
      decisions: result.approvals.decisions,
      updated_at: result.approvals.updated_at
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
