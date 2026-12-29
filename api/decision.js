import { fetchGitHubApprovals } from './approvals.js';

const DEFAULT_REPO = 'luqmnkn/Quran-Academee-Growth-Hub';
const DEFAULT_BRANCH = 'main';
const APPROVALS_FILE = 'state/approvals.json';
const VALID_DECISIONS = new Set(['pending', 'approved', 'held', 'changes_requested']);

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

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedPin = process.env.OWNER_PIN;
  const token = process.env.GITHUB_TOKEN;
  if (!expectedPin || !token) {
    return res.status(503).json({
      error: 'Cloud approvals are not configured yet. Add OWNER_PIN and GITHUB_TOKEN in Vercel Settings -> Environment Variables.',
      configured: false
    });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const suppliedPin = req.headers['x-owner-pin'] || body.pin || '';
  if (!timingSafeEquals(suppliedPin, expectedPin)) {
    return res.status(401).json({ error: 'Invalid owner PIN' });
  }

  const { id, file, decision, note } = body;
  if (!id || !VALID_DECISIONS.has(decision)) {
    return res.status(400).json({ error: 'Valid post id and decision are required' });
  }
  const cleanNote = String(note || '').trim();
  if (decision === 'changes_requested' && !cleanNote) {
    return res.status(400).json({ error: 'Please include a short note describing the requested changes' });
  }

  try {
    const current = await fetchGitHubApprovals();
    const now = new Date().toISOString();
    const decisions = { ...(current.approvals.decisions || {}) };

    if (decision === 'pending') {
      delete decisions[id];
    } else {
      decisions[id] = {
        status: decision,
        note: cleanNote,
        decided_at: now,
        decided_by: 'owner-mobile-vercel',
        file: file ? String(file).split(/[/\\]/).pop() : null
      };
    }

    const updatedPayload = {
      version: 1,
      updated_at: now,
      decisions
    };

    const { owner, repo } = parseRepo(process.env.GITHUB_REPO);
    const branch = process.env.GITHUB_BRANCH || DEFAULT_BRANCH;
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${APPROVALS_FILE}`;

    const commitRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        'User-Agent': 'quran-academee-growth-hub'
      },
      body: JSON.stringify({
        message: `approval(${id}): ${decision} via Growth Hub mobile`,
        content: Buffer.from(JSON.stringify(updatedPayload, null, 2) + '\n', 'utf8').toString('base64'),
        branch,
        ...(current.sha ? { sha: current.sha } : {})
      })
    });

    if (!commitRes.ok) {
      const errText = await commitRes.text();
      throw new Error(`GitHub write failed (${commitRes.status}): ${errText.slice(0, 180)}`);
    }

    const commitData = await commitRes.json();
    return res.status(200).json({
      ok: true,
      id,
      decision,
      updated_at: now,
      decisions,
      commitUrl: commitData.commit && commitData.commit.html_url ? commitData.commit.html_url : null
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
