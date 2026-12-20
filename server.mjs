import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3456);
const SOC_ROOT = 'C:/AgentOps/social-media-employee';
const SEO_ROOT = 'C:/AgentOps/seo-employee';
const PUBLIC_DIR = path.join(__dirname, 'public');

function stripBom(str) {
  return str.replace(/^\uFEFF/, '');
}

function readTextSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    return stripBom(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return '';
  }
}

function readJsonl(filePath) {
  const txt = readTextSafe(filePath);
  if (!txt.trim()) return [];
  const rows = [];
  for (const line of txt.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    try { rows.push(JSON.parse(t)); } catch {}
  }
  return rows;
}

function appendJsonl(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, JSON.stringify(obj) + '\n', 'utf8');
}

function getLocalDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function parseChannels() {
  const txt = readTextSafe(path.join(SOC_ROOT, 'plan', 'channels.md'));
  const channels = [];
  const blocks = txt.split(/^## /m).slice(1);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const header = lines[0].trim();
    if (!header.includes(':')) continue;
    const [id, name] = header.split(':').map(s => s.trim());
    const item = { id, name, allow_list: [] };
    let inAllow = false;
    for (const raw of lines.slice(1)) {
      const l = raw.trim();
      if (l.startsWith('publish_allow_list:')) { inAllow = true; continue; }
      if (inAllow) {
        if (!l) continue;
        if (l.startsWith('#')) continue;
        if (/^[a-z_]+:/.test(l)) { inAllow = false; }
        else { item.allow_list.push(l.replace(/^-\s*/, '').trim()); continue; }
      }
      const m = l.match(/^([a-z_]+):\s*(.*)$/);
      if (m) item[m[1]] = m[2].trim();
    }
    channels.push(item);
  }
  return channels;
}

function parseQueuePosts() {
  const qDir = path.join(SOC_ROOT, 'queue');
  if (!fs.existsSync(qDir)) return [];
  const files = fs.readdirSync(qDir).filter(f => f.endsWith('.md') && !f.endsWith('-replies.md')).sort().reverse();
  const ledger = readJsonl(path.join(SOC_ROOT, 'posts', 'posts.jsonl'));
  const statusBySlot = {};
  const permalinkBySlot = {};
  for (const row of ledger) {
    if (!row.slot_id) continue;
    statusBySlot[row.slot_id] = row.status;
    if (row.permalink) permalinkBySlot[row.slot_id] = row.permalink;
  }

  const posts = [];
  for (const file of files) {
    const full = path.join(qDir, file);
    const txt = readTextSafe(full);
    const platformMatch = file.match(/^\d{4}-\d{2}-\d{2}-([a-z0-9-]+)\.md$/i);
    const platform = platformMatch ? platformMatch[1] : 'unknown';
    const parts = txt.split(/^## /m).slice(1);
    for (const part of parts) {
      const lines = part.split(/\r?\n/);
      const entry = lines[0].trim();
      const meta = {};
      let held = false;
      let bodyStart = 1;
      for (let i = 1; i < lines.length; i++) {
        const l = lines[i];
        if (l.startsWith('- [x] hold this one') || l.startsWith('- [X] hold this one')) {
          held = true;
          bodyStart = i + 1;
          break;
        }
        if (l.startsWith('- [ ] hold this one')) {
          held = false;
          bodyStart = i + 1;
          break;
        }
        const m = l.match(/^- ([a-z_ ]+):\s*(.*)$/i);
        if (m) meta[m[1].trim().toLowerCase()] = m[2].trim();
      }
      const bodyLines = lines.slice(bodyStart);
      while (bodyLines.length && bodyLines[0].trim() === '') bodyLines.shift();
      while (bodyLines.length && (bodyLines[bodyLines.length - 1].trim() === '' || bodyLines[bodyLines.length - 1].trim() === '---')) {
        bodyLines.pop();
      }
      const body = bodyLines.join('\n').trim();
      const id = meta.id || `${file}#${entry}`;
      const ledgerStatus = statusBySlot[id] || 'drafted';
      const status = ledgerStatus === 'published' ? 'published' : (held ? 'held' : 'approved');
      posts.push({
        id,
        entry,
        file,
        platform,
        destination: meta.destination || platform,
        goes_out: meta['goes out'] || '',
        format: meta.format || (meta.image && meta.image !== 'none' ? 'poster' : 'post'),
        image: meta.image && meta.image !== 'none' ? meta.image : null,
        reel_script: meta.reel_script || null,
        framework: meta.framework || 'short-note',
        pillar: meta.pillar || '',
        source: meta.source || '',
        characters: body.length,
        held,
        status,
        ledgerStatus,
        permalink: permalinkBySlot[id] || null,
        body
      });
    }
  }
  return posts;
}

function updateQueueEntry(file, entryId, { held, body }) {
  const full = path.join(SOC_ROOT, 'queue', path.basename(file));
  if (!fs.existsSync(full)) throw new Error('Queue file not found');
  const txt = readTextSafe(full);
  const sections = txt.split(/(?=^## )/m);
  let found = false;
  const updated = sections.map(sec => {
    if (!sec.startsWith('## ')) return sec;
    if (!sec.includes(`- id: ${entryId}\n`) && !sec.includes(`- id: ${entryId}\r\n`)) return sec;
    found = true;
    let out = sec;
    if (typeof held === 'boolean') {
      const box = held ? '- [x] hold this one' : '- [ ] hold this one';
      out = out.replace(/^- \[[ xX]\] hold this one/m, box);
    }
    if (typeof body === 'string') {
      const m = out.match(/^- \[[ xX]\] hold this one\r?\n/m);
      if (m) {
        const idx = out.indexOf(m[0]) + m[0].length;
        const headerPart = out.slice(0, idx).replace(/^- characters:.*$/m, `- characters: ${body.trim().length} of 1000 (house cap, no hashtags)`);
        out = `${headerPart}\n${body.trim()}\n\n---\n\n`;
      }
    }
    return out;
  });
  if (!found) throw new Error('Post entry not found');
  fs.writeFileSync(full, updated.join(''), 'utf8');
}

function createNewDraft({ platform, goes_out, pillar, framework, body }) {
  const today = getLocalDate();
  const safePlat = platform.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const file = `${today}-${safePlat}.md`;
  const full = path.join(SOC_ROOT, 'queue', file);
  const existing = fs.existsSync(full) ? readTextSafe(full) : `# Drafts for tomorrow, ${platform}, written ${today}\n# Read them, change what you want, and leave them alone to go out.\n# To stop one, tick its hold box before the publish run fires tomorrow morning.\n# The ticks are read by the calendar standup tomorrow morning.\n\n`;
  const count = (existing.match(/^## P-\d+/gm) || []).length + 1;
  const entry = `P-${String(count).padStart(2, '0')}`;
  const slotId = `DASH-${Date.now().toString().slice(-5)}`;
  const dest = safePlat === 'linkedin' ? 'linkedin-quran-academee' : `${safePlat}-quranacademee1`;
  const block = `## ${entry}\n- id: ${slotId}\n- destination: ${dest}\n- goes out: ${goes_out || today + ' 18:00'}\n- framework: ${framework || 'short-note'}\n- pillar: ${pillar || 'p-1'}\n- material: added from dashboard, member, ${today}\n- source: https://www.quranacademee.com\n- characters: ${body.trim().length} of 1000 (house cap, no hashtags)\n- image: none\n- [ ] hold this one\n\n${body.trim()}\n\n---\n\n`;
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, existing.trimEnd() + '\n\n' + block, 'utf8');
  appendJsonl(path.join(SOC_ROOT, 'posts', 'posts.jsonl'), {
    post_id: `${safePlat}:${slotId}`,
    slot_id: slotId,
    platform: safePlat,
    destination: dest,
    status: 'drafted',
    check: 'member-authored',
    draft_path: `queue/${file}`,
    draft_entry: entry,
    framework: framework || 'short-note',
    pillar: pillar || 'p-1',
    drafted_on: today,
    body_chars: body.trim().length,
    had_image: false,
    by: 'member-dashboard'
  });
  return { id: slotId, file, entry };
}

function getInboundComments() {
  const rows = readJsonl(path.join(SOC_ROOT, 'engagement', 'inbound.jsonl'));
  const map = new Map();
  for (const r of rows) {
    if (!r.inbound_id) continue;
    const prev = map.get(r.inbound_id) || {};
    map.set(r.inbound_id, { ...prev, ...r });
  }
  return [...map.values()].reverse();
}

function getSeoData() {
  const boardPath = path.join(SEO_ROOT, 'board', 'board.json');
  let board = { version: 1, generated_on: null, cards: [] };
  try {
    const raw = readTextSafe(boardPath);
    if (raw) board = JSON.parse(raw);
  } catch {}
  const brief = readTextSafe(path.join(SEO_ROOT, 'brief-latest.md'));
  return { board, brief };
}

function updateSeoCard(cardId, { status, done, note }) {
  const boardPath = path.join(SEO_ROOT, 'board', 'board.json');
  const raw = readTextSafe(boardPath);
  if (!raw) throw new Error('SEO board not found');
  const board = JSON.parse(raw);
  const card = (board.cards || []).find(c => c.id === cardId);
  if (!card) throw new Error('SEO card not found');
  if (typeof status === 'string' && status) card.status = status;
  if (typeof done === 'boolean') {
    card.done = done;
    card.done_on = done ? getLocalDate() : null;
    if (done) card.status = 'done';
  }
  if (typeof note === 'string' && note.trim()) {
    card.notes = card.notes || [];
    card.notes.push(`${getLocalDate()} (member): ${note.trim()}`);
  }
  fs.writeFileSync(boardPath, JSON.stringify(board, null, 2), 'utf8');
  return card;
}

function getOverviewPayload() {
  const channels = parseChannels();
  const posts = parseQueuePosts();
  const comments = getInboundComments();
  const seo = getSeoData();
  const inbox = readJsonl(path.join(SOC_ROOT, 'calendar', 'inbox.jsonl'));
  const runlog = readJsonl(path.join(SOC_ROOT, 'runlog.jsonl')).slice(-10).reverse();
  const socBrief = readTextSafe(path.join(SOC_ROOT, 'brief-latest.md'));
  const stats = {
    totalDrafts: posts.length,
    readyToPost: posts.filter(p => p.status === 'approved').length,
    heldPosts: posts.filter(p => p.status === 'held').length,
    publishedPosts: posts.filter(p => p.status === 'published').length,
    pendingComments: comments.filter(c => c.status === 'new').length,
    answeredComments: comments.filter(c => c.status === 'answered').length,
    seoTotal: (seo.board.cards || []).length,
    seoDone: (seo.board.cards || []).filter(c => c.done || c.status === 'done').length,
    seoBlocked: (seo.board.cards || []).filter(c => c.status === 'blocked').length,
    calendarSeeded: inbox.length
  };
  return {
    today: getLocalDate(),
    lanUrls: getLanIps().map(ip => `http://${ip}:${PORT}`),
    localUrl: `http://localhost:${PORT}`,
    stats,
    channels,
    posts,
    comments,
    seo,
    socBrief,
    runlog
  };
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > 2e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch (e) { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/state') {
      return sendJson(res, 200, getOverviewPayload());
    }
    if (req.method === 'POST' && url.pathname === '/api/posts/update') {
      const { file, id, held, body } = await parseBody(req);
      updateQueueEntry(file, id, { held, body });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }
    if (req.method === 'POST' && url.pathname === '/api/posts/mark-published') {
      const { id, platform, destination, permalink, first_line, body_chars } = await parseBody(req);
      appendJsonl(path.join(SOC_ROOT, 'posts', 'posts.jsonl'), {
        post_id: `${platform}:${id}`,
        slot_id: id,
        platform,
        destination,
        status: 'published',
        route: 'manual-dashboard',
        scheduled_for: null,
        published_on: getLocalDate(),
        permalink: permalink || null,
        receipt: { mode: 'manual-member-dashboard', recorded_at: new Date().toISOString() },
        first_line: first_line || '',
        body_chars: body_chars || 0,
        had_image: false,
        by: 'member-dashboard'
      });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }
    if (req.method === 'POST' && url.pathname === '/api/posts/create') {
      const payload = await parseBody(req);
      if (!payload.body || !payload.platform) return sendJson(res, 400, { error: 'Platform and body required' });
      const created = createNewDraft(payload);
      return sendJson(res, 200, { ok: true, created, state: getOverviewPayload() });
    }
    if (req.method === 'POST' && url.pathname === '/api/comments/add') {
      const { platform, author, text, suggested_reply, link } = await parseBody(req);
      if (!platform || !text) return sendJson(res, 400, { error: 'Platform and comment text required' });
      const id = `${platform.toLowerCase()}:manual:${Date.now()}`;
      appendJsonl(path.join(SOC_ROOT, 'engagement', 'inbound.jsonl'), {
        inbound_id: id,
        platform: platform.toLowerCase(),
        author: author || 'Follower',
        text: text.slice(0, 280),
        suggested_reply: suggested_reply || '',
        link: link || '',
        captured_on: getLocalDate(),
        status: 'new',
        by: 'member-dashboard'
      });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }
    if (req.method === 'POST' && url.pathname === '/api/comments/update') {
      const { inbound_id, status, suggested_reply } = await parseBody(req);
      if (!inbound_id) return sendJson(res, 400, { error: 'inbound_id required' });
      appendJsonl(path.join(SOC_ROOT, 'engagement', 'inbound.jsonl'), {
        inbound_id,
        status: status || 'answered',
        suggested_reply,
        updated_on: getLocalDate(),
        by: 'member-dashboard'
      });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }
    if (req.method === 'POST' && url.pathname === '/api/seo/update') {
      const { id, status, done, note } = await parseBody(req);
      if (!id) return sendJson(res, 400, { error: 'SEO card id required' });
      updateSeoCard(id, { status, done, note });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/artwork/')) {
      const safeName = path.basename(url.pathname);
      const artPath = path.join(SOC_ROOT, 'artwork', safeName);
      if (!fs.existsSync(artPath)) return sendJson(res, 404, { error: 'Artwork not found' });
      const ext = path.extname(artPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      return fs.createReadStream(artPath).pipe(res);
    }

    let filePath = path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Quran Academee Growth Dashboard running:`);
  console.log(`  PC:     http://localhost:${PORT}`);
  for (const ip of getLanIps()) {
    console.log(`  Mobile: http://${ip}:${PORT}`);
  }
});
