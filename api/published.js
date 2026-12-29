const DEFAULT_REPO = 'luqmnkn/Quran-Academee-Growth-Hub';
const DEFAULT_BRANCH = 'main';
const PUBLISHED_FILE = 'state/published.json';

function parseRepo(repoStr) {
  const clean = String(repoStr || DEFAULT_REPO).trim();
  const [owner, repo] = clean.split('/');
  if (!owner || !repo) throw new Error('GITHUB_REPO must be formatted as owner/repo');
  return { owner, repo };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    return res.status(200).json({ configured: false, posts: {} });
  }

  try {
    const { owner, repo } = parseRepo(process.env.GITHUB_REPO);
    const branch = process.env.GITHUB_BRANCH || DEFAULT_BRANCH;
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${PUBLISHED_FILE}?ref=${encodeURIComponent(branch)}`;
    const ghRes = await fetch(apiUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'quran-academee-growth-hub'
      },
      cache: 'no-store'
    });

    if (ghRes.status === 404) {
      return res.status(200).json({ configured: true, posts: {}, updated_at: null });
    }
    if (!ghRes.ok) {
      return res.status(500).json({ error: `GitHub read failed (${ghRes.status})` });
    }

    const data = await ghRes.json();
    const parsed = JSON.parse(Buffer.from(data.content || '', 'base64').toString('utf8'));
    return res.status(200).json({
      configured: true,
      posts: (parsed && parsed.posts) || {},
      updated_at: (parsed && parsed.updated_at) || null
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
