import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DASH_DIR = path.resolve(__dirname, '..');
export const SOC_ROOT = 'C:/AgentOps/social-media-employee';
export const SEO_ROOT = 'C:/AgentOps/seo-employee';
export const PUBLIC_DIR = path.join(DASH_DIR, 'public');
export const APPROVALS_PATH = path.join(DASH_DIR, 'state', 'approvals.json');
export const APPROVAL_LOG_PATH = path.join(DASH_DIR, 'state', 'approval-log.jsonl');
export const PORT = Number(process.env.PORT || 3456);

const VALID_DECISIONS = new Set(['pending', 'approved', 'held', 'changes_requested']);

export function stripBom(str) {
  return String(str || '').replace(/^\uFEFF/, '');
}

export function readTextSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    return stripBom(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return '';
  }
}

export function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function readJsonl(filePath) {
  const txt = readTextSafe(filePath);
  if (!txt.trim()) return [];
  const rows = [];
  for (const line of txt.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    try {
      rows.push(JSON.parse(t));
    } catch {}
  }
  return rows;
}

export function appendJsonl(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, JSON.stringify(obj) + '\n', 'utf8');
}

export function getLocalDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLanIps() {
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

export function readApprovals() {
  const fallback = { version: 1, updated_at: null, decisions: {} };
  const raw = readTextSafe(APPROVALS_PATH);
  if (!raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      version: parsed.version || 1,
      updated_at: parsed.updated_at || null,
      decisions: parsed.decisions && typeof parsed.decisions === 'object' ? parsed.decisions : {}
    };
  } catch {
    return fallback;
  }
}

function writeApprovals(state) {
  const payload = {
    version: 1,
    updated_at: new Date().toISOString(),
    decisions: state.decisions || {}
  };
  writeFileAtomic(APPROVALS_PATH, JSON.stringify(payload, null, 2) + '\n');
  return payload;
}

export function parseChannels() {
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
      if (l.startsWith('publish_allow_list:')) {
        inAllow = true;
        continue;
      }
      if (inAllow) {
        if (!l) continue;
        if (l.startsWith('#')) continue;
        if (/^[a-z_]+:/.test(l)) {
          inAllow = false;
        } else {
          item.allow_list.push(l.replace(/^-\s*/, '').trim());
          continue;
        }
      }
      const m = l.match(/^([a-z_]+):\s*(.*)$/);
      if (m) item[m[1]] = m[2].trim();
    }
    channels.push(item);
  }
  return channels;
}

export function getReleaseStatus(channels) {
  const releasesTxt = readTextSafe(path.join(SOC_ROOT, 'RELEASES.md'));
  const marker = 'The kit folder this file governs';
  const markerIdx = releasesTxt.indexOf(marker);
  const tail = markerIdx >= 0 ? releasesTxt.slice(markerIdx) : '';
  const releaseRows = tail
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.startsWith('|') && !l.startsWith('| Channel') && !l.startsWith('|---'));

  const allowListed = [];
  for (const ch of channels || []) {
    for (const dest of ch.allow_list || []) {
      allowListed.push(dest);
    }
  }

  return {
    releasesRowCount: releaseRows.length,
    releasesRows: releaseRows,
    allowListedDestinations: allowListed,
    autoPublishEnabled: allowListed.length > 0 && releaseRows.length > 0,
    summary: allowListed.length === 0
      ? 'Draft-only staging active: publish_allow_list in plan/channels.md is empty. Approving here marks owner permission and clears the hold box without auto-publishing.'
      : `Allow list has ${allowListed.length} destination(s). Only owner-approved and unheld posts can be queued when a publish routine runs.`
  };
}

function resolveArtworkImage(rawImage) {
  if (!rawImage) return { image: null, imageNote: null };
  const trimmed = rawImage.trim();
  if (!trimmed || /^none$/i.test(trimmed)) {
    return { image: null, imageNote: null };
  }
  if (/^none\s*\(/i.test(trimmed)) {
    return { image: null, imageNote: trimmed };
  }
  const cleanPath = trimmed.split(/\s+/)[0].replace(/^['"]|['"]$/g, '');
  if (!/\.(svg|png|jpg|jpeg|webp)$/i.test(cleanPath)) {
    return { image: null, imageNote: trimmed };
  }
  const baseName = path.basename(cleanPath);
  const socArtPath = path.join(SOC_ROOT, 'artwork', baseName);
  const pubArtPath = path.join(PUBLIC_DIR, 'artwork', baseName);
  if (fs.existsSync(socArtPath) || fs.existsSync(pubArtPath)) {
    return { image: `artwork/${baseName}`, imageNote: null };
  }
  return { image: `artwork/${baseName}`, imageNote: 'Artwork file referenced in queue' };
}

export function parseQueuePosts() {
  const qDir = path.join(SOC_ROOT, 'queue');
  if (!fs.existsSync(qDir)) return [];
  const files = fs
    .readdirSync(qDir)
    .filter(
      f =>
        /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/i.test(f) &&
        !f.endsWith('-replies.md') &&
        !f.endsWith('-plan.md')
    )
    .sort()
    .reverse();

  const ledger = readJsonl(path.join(SOC_ROOT, 'posts', 'posts.jsonl'));
  const statusBySlot = {};
  const permalinkBySlot = {};
  for (const row of ledger) {
    if (!row.slot_id) continue;
    statusBySlot[row.slot_id] = row.status;
    if (row.permalink) permalinkBySlot[row.slot_id] = row.permalink;
  }

  const approvals = readApprovals();
  const posts = [];

  for (const file of files) {
    const full = path.join(qDir, file);
    const txt = readTextSafe(full);
    const fileMatch = file.match(/^(\d{4}-\d{2}-\d{2})-([a-z0-9-]+)\.md$/i);
    const queueDate = fileMatch ? fileMatch[1] : '';
    const platform = fileMatch ? fileMatch[2].toLowerCase() : 'unknown';
    const parts = txt.split(/^## /m).slice(1);

    parts.forEach((part, idx) => {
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
      if (!meta.id && !/^P-\d+$/i.test(entry)) return;
      const id = meta.id || `${file}#${entry}`;
      const ledgerStatus = statusBySlot[id] || 'drafted';
      const approvalRecord = approvals.decisions[id] || null;

      let status = 'pending';
      if (ledgerStatus === 'published') {
        status = 'published';
      } else if (held) {
        status = approvalRecord?.status === 'changes_requested' ? 'changes_requested' : 'held';
      } else if (approvalRecord?.status === 'approved') {
        status = 'approved';
      } else {
        status = 'pending';
      }

      const { image, imageNote } = resolveArtworkImage(meta.image);
      const format = meta.format || (image ? 'poster' : 'post');

      posts.push({
        id,
        entry,
        file,
        queueDate,
        orderInFile: idx,
        platform,
        destination: meta.destination || platform,
        goes_out: meta['goes out'] || '',
        peak_window: meta.peak_window || '',
        format,
        image,
        imageNote,
        creative_brief: meta.creative_brief || null,
        reel_script: meta.reel_script || null,
        framework: meta.framework || 'short-note',
        pillar: meta.pillar || '',
        material: meta.material || '',
        source: meta.source || '',
        voice_check: meta['voice check'] || '',
        characters_note: meta.characters || '',
        characters: body.length,
        held,
        status,
        ledgerStatus,
        permalink: permalinkBySlot[id] || null,
        approval: {
          status,
          decision: approvalRecord?.status || null,
          note: approvalRecord?.note || '',
          decided_at: approvalRecord?.decided_at || null,
          decided_by: approvalRecord?.decided_by || null
        },
        body
      });
    });
  }

  posts.sort((a, b) => {
    if (a.queueDate !== b.queueDate) return b.queueDate.localeCompare(a.queueDate);
    if (a.goes_out !== b.goes_out) return (a.goes_out || '').localeCompare(b.goes_out || '');
    return a.orderInFile - b.orderInFile;
  });

  return posts;
}

function writeQueueHoldAndBody(file, entryId, { held, body }) {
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
        const capMatch = out.slice(0, idx).match(/^- characters:\s*\d+\s+(of\s+.*)$/m);
        const capSuffix = capMatch ? capMatch[1] : 'of 1000 (house cap, no hashtags)';
        const headerPart = out.slice(0, idx).replace(/^- characters:.*$/m, `- characters: ${body.trim().length} ${capSuffix}`);
        out = `${headerPart}\n${body.trim()}\n\n---\n\n`;
      }
    }
    return out;
  });
  if (!found) throw new Error('Post entry not found');
  writeFileAtomic(full, updated.join(''));
}

export function setPostDecision({ file, id, decision, note }) {
  if (!id) throw new Error('Post id is required');
  if (!VALID_DECISIONS.has(decision)) throw new Error(`Invalid decision: ${decision}`);

  const cleanNote = String(note || '').trim();
  if (decision === 'changes_requested' && !cleanNote) {
    throw new Error('Please describe the changes needed before submitting');
  }

  const held = decision === 'held' || decision === 'changes_requested';
  if (file) {
    writeQueueHoldAndBody(file, id, { held });
  }

  const approvals = readApprovals();
  const prev = approvals.decisions[id]?.status || 'pending';
  const now = new Date().toISOString();

  if (decision === 'pending') {
    delete approvals.decisions[id];
  } else {
    approvals.decisions[id] = {
      status: decision,
      note: cleanNote,
      decided_at: now,
      decided_by: 'owner',
      file: file ? path.basename(file) : null
    };
  }
  writeApprovals(approvals);

  appendJsonl(APPROVAL_LOG_PATH, {
    timestamp: now,
    slot_id: id,
    file: file ? path.basename(file) : null,
    previous_status: prev,
    decision,
    note: cleanNote,
    by: 'owner-dashboard'
  });
}

export function updateQueueEntry(file, entryId, { held, body, approveAfterSave }) {
  writeQueueHoldAndBody(file, entryId, { held, body });

  if (approveAfterSave) {
    setPostDecision({ file, id: entryId, decision: 'approved', note: '' });
    return;
  }

  if (typeof held === 'boolean') {
    setPostDecision({
      file,
      id: entryId,
      decision: held ? 'held' : 'approved',
      note: ''
    });
  }
}

export function createNewDraft({ platform, goes_out, pillar, framework, body, approveNow }) {
  const today = getLocalDate();
  const safePlat = platform.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const file = `${today}-${safePlat}.md`;
  const full = path.join(SOC_ROOT, 'queue', file);
  const existing = fs.existsSync(full)
    ? readTextSafe(full)
    : `# Drafts for tomorrow, ${platform}, written ${today}\n# Read them, change what you want, and leave them alone to go out.\n# To stop one, tick its hold box before the publish run fires tomorrow morning.\n# The ticks are read by the calendar standup tomorrow morning.\n\n`;
  const count = (existing.match(/^## P-\d+/gm) || []).length + 1;
  const entry = `P-${String(count).padStart(2, '0')}`;
  const slotId = `DASH-${Date.now().toString().slice(-5)}`;
  const dest = safePlat === 'linkedin' ? 'linkedin-quran-academee' : `${safePlat}-quranacademee1`;
  const block = `## ${entry}\n- id: ${slotId}\n- destination: ${dest}\n- goes out: ${goes_out || today + ' 18:00'}\n- framework: ${framework || 'short-note'}\n- pillar: ${pillar || 'p-1'}\n- material: added from dashboard, member, ${today}\n- source: https://www.quranacademee.com\n- characters: ${body.trim().length} of 1000 (house cap, no hashtags)\n- image: none\n- [ ] hold this one\n\n${body.trim()}\n\n---\n\n`;
  fs.mkdirSync(path.dirname(full), { recursive: true });
  writeFileAtomic(full, existing.trimEnd() + '\n\n' + block);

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

  if (approveNow) {
    setPostDecision({ file, id: slotId, decision: 'approved', note: '' });
  }

  return { id: slotId, file, entry };
}

export function markPostPublished({ id, platform, destination, permalink, first_line, body_chars }) {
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
}

export function getInboundComments() {
  const rows = readJsonl(path.join(SOC_ROOT, 'engagement', 'inbound.jsonl'));
  const map = new Map();
  for (const r of rows) {
    if (!r.inbound_id) continue;
    const prev = map.get(r.inbound_id) || {};
    map.set(r.inbound_id, { ...prev, ...r });
  }
  return [...map.values()].reverse();
}

export function addComment({ platform, author, text, suggested_reply, link }) {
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
}

export function updateComment({ inbound_id, status, suggested_reply }) {
  appendJsonl(path.join(SOC_ROOT, 'engagement', 'inbound.jsonl'), {
    inbound_id,
    status: status || 'answered',
    suggested_reply,
    updated_on: getLocalDate(),
    by: 'member-dashboard'
  });
}

export function getSeoData() {
  const boardPath = path.join(SEO_ROOT, 'board', 'board.json');
  let board = { version: 1, generated_on: null, cards: [] };
  try {
    const raw = readTextSafe(boardPath);
    if (raw) board = JSON.parse(raw);
  } catch {}
  const brief = readTextSafe(path.join(SEO_ROOT, 'brief-latest.md'));
  return { board, brief };
}

export function updateSeoCard(cardId, { status, done, note }) {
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
  writeFileAtomic(boardPath, JSON.stringify(board, null, 2) + '\n');
  return card;
}

export function getOverviewPayload() {
  const channels = parseChannels();
  const releaseStatus = getReleaseStatus(channels);
  const posts = parseQueuePosts();
  const comments = getInboundComments();
  const seo = getSeoData();
  const inbox = readJsonl(path.join(SOC_ROOT, 'calendar', 'inbox.jsonl'));
  const runlog = readJsonl(path.join(SOC_ROOT, 'runlog.jsonl')).slice(-10).reverse();
  const socBrief = readTextSafe(path.join(SOC_ROOT, 'brief-latest.md'));
  const approvals = readApprovals();
  const snapshotPath = path.join(PUBLIC_DIR, 'data-snapshot.json');
  let snapshotSyncedAt = null;
  try {
    if (fs.existsSync(snapshotPath)) {
      const snap = JSON.parse(readTextSafe(snapshotPath));
      snapshotSyncedAt = snap.synced_at || null;
    }
  } catch {}

  const stats = {
    totalDrafts: posts.length,
    pendingApproval: posts.filter(p => p.status === 'pending').length,
    readyToPost: posts.filter(p => p.status === 'approved').length,
    heldPosts: posts.filter(p => p.status === 'held').length,
    changesRequested: posts.filter(p => p.status === 'changes_requested').length,
    publishedPosts: posts.filter(p => p.status === 'published').length,
    withPoster: posts.filter(p => Boolean(p.image)).length,
    pendingComments: comments.filter(c => c.status === 'new').length,
    answeredComments: comments.filter(c => c.status === 'answered').length,
    seoTotal: (seo.board.cards || []).length,
    seoDone: (seo.board.cards || []).filter(c => c.done || c.status === 'done').length,
    seoBlocked: (seo.board.cards || []).filter(c => c.status === 'blocked').length,
    calendarSeeded: inbox.length
  };

  return {
    today: getLocalDate(),
    generated_at: new Date().toISOString(),
    snapshot_synced_at: snapshotSyncedAt,
    approvals_updated_at: approvals.updated_at,
    lanUrls: getLanIps().map(ip => `http://${ip}:${PORT}`),
    localUrl: `http://localhost:${PORT}`,
    releaseStatus,
    stats,
    channels,
    posts,
    comments,
    seo,
    socBrief,
    runlog
  };
}

export function syncSnapshot() {
  const syncedAt = new Date().toISOString();
  const data = getOverviewPayload();
  data.synced_at = syncedAt;
  data.snapshot_synced_at = syncedAt;

  const socArtDir = path.join(SOC_ROOT, 'artwork');
  const pubArtDir = path.join(PUBLIC_DIR, 'artwork');
  fs.mkdirSync(pubArtDir, { recursive: true });

  const copiedArtwork = [];
  if (fs.existsSync(socArtDir)) {
    for (const f of fs.readdirSync(socArtDir)) {
      const src = path.join(socArtDir, f);
      if (fs.statSync(src).isFile() && /\.(svg|png|jpg|jpeg|webp)$/i.test(f)) {
        fs.copyFileSync(src, path.join(pubArtDir, f));
        copiedArtwork.push(f);
      }
    }
  }

  writeFileAtomic(path.join(PUBLIC_DIR, 'data-snapshot.json'), JSON.stringify(data, null, 2) + '\n');

  return {
    synced_at: syncedAt,
    postsCount: data.posts.length,
    artworkCount: copiedArtwork.length,
    artworkFiles: copiedArtwork
  };
}
