import { getDirectPlatformRequirements, publishDirect } from '../lib/publishers.mjs';

const DEFAULT_REPO = 'luqmnkn/Quran-Academee-Growth-Hub';
const DEFAULT_BRANCH = 'main';
const PUBLISHED_FILE = 'state/published.json';

function parseRepo(repoStr) {
  const clean = String(repoStr || DEFAULT_REPO).trim();
  const [owner, repo] = clean.split('/');
  if (!owner || !repo) throw new Error('GITHUB_REPO must be formatted as owner/repo');
  return { owner, repo };
}

function timingSafeEquals(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (s1.length !== s2.length) return false;
  let diff = 0;
  for (let i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

async function recordPublishedOnGitHub(record) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return { savedToGitHub: false, records: { [record.id]: record } };

  const { owner, repo } = parseRepo(process.env.GITHUB_REPO);
  const branch = process.env.GITHUB_BRANCH || DEFAULT_BRANCH;
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${PUBLISHED_FILE}`;

  let sha = null;
  let records = {};
  const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'quran-academee-growth-hub'
    },
    cache: 'no-store'
  });

  if (getRes.ok) {
    const existing = await getRes.json();
    sha = existing.sha || null;
    try {
      const parsed = JSON.parse(Buffer.from(existing.content || '', 'base64').toString('utf8'));
      if (parsed && typeof parsed.posts === 'object') records = parsed.posts;
    } catch {}
  }

  records[record.id] = record;
  const payload = {
    version: 1,
    updated_at: record.published_at,
    posts: records
  };

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'quran-academee-growth-hub'
    },
    body: JSON.stringify({
      message: `published(${record.id}): ${record.platform} direct publish`,
      content: Buffer.from(JSON.stringify(payload, null, 2) + '\n', 'utf8').toString('base64'),
      branch,
      ...(sha ? { sha } : {})
    })
  });

  return { savedToGitHub: putRes.ok, records };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedPin = process.env.OWNER_PIN;
  if (!expectedPin) {
    return res.status(503).json({
      error: 'OWNER_PIN is not configured in Vercel Environment Variables.'
    });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const suppliedPin = req.headers['x-owner-pin'] || body.pin || '';
  if (!timingSafeEquals(suppliedPin, expectedPin)) {
    return res.status(401).json({ error: 'Invalid owner PIN' });
  }

  const { id, platform, caption, image } = body;
  if (!id || !platform) {
    return res.status(400).json({ error: 'Post id and platform are required' });
  }

  const reqs = getDirectPlatformRequirements(platform);
  if (!reqs.ready) {
    return res.status(400).json({
      error: `Direct publishing for ${platform} is not connected yet. Missing: ${reqs.envNames.join(', ') || reqs.note}`,
      missingEnv: reqs.envNames
    });
  }

  try {
    const result = await publishDirect({ platform, caption, image });
    const record = {
      id,
      platform: String(platform).toLowerCase(),
      route: 'direct-api',
      external_id: result.externalId || null,
      permalink: result.permalink || null,
      published_at: new Date().toISOString(),
      by: 'owner-direct-growth-hub'
    };

    let savedToGitHub = false;
    let records = { [id]: record };
    try {
      const gh = await recordPublishedOnGitHub(record);
      savedToGitHub = gh.savedToGitHub;
      records = gh.records;
    } catch {}

    return res.status(200).json({
      ok: true,
      record,
      records,
      savedToGitHub
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
