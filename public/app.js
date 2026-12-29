let STATE = null;
let CONNECTIONS = null;
let pendingPinAction = null;
let currentTab = 'brief';
let filterPlat = 'all';
let filterStatus = 'all';
let filterFormat = 'all';
let searchQuery = '';
let editingPostId = null;
let changeRequestPostId = null;
let publishTarget = null;
let posterLightboxTarget = null;

const TAB_TITLES = {
  brief: ['Daily Brief', 'Review staged posts, posters, and growth tasks before anything goes out'],
  posts: ['Posts Queue', 'Approve, hold, or request changes per post before publishing'],
  comments: ['Comments & Replies', 'Track incoming comments and send warm replies'],
  accounts: ['Connections & Accounts', 'GitHub approvals, Metricool hub, and all 5 social accounts'],
  seo: ['SEO Tasks', 'Live tasks and morning brief from seo-employee']
};

const QUICK_CHANGE_REASONS = [
  'Shorten caption hook',
  'Update poster visual or layout',
  'Adjust CTA or trial link',
  'Fix Arabic or Tajweed wording',
  'Change scheduled date/time'
];

const OWNER_PIN_SESSION_KEY = 'qa_growth_hub_owner_pin';
const CLOUD_OVERRIDES_KEY = 'qa_growth_hub_cloud_overrides_v2';

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDateTimeShort(iso) {
  if (!iso) return 'Not synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied to clipboard');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('Copied to clipboard');
  }
}

function getCloudStorageKey() {
  const stamp = (STATE && (STATE.synced_at || STATE.snapshot_synced_at || STATE.today)) || 'snapshot';
  return `${CLOUD_OVERRIDES_KEY}:${stamp}`;
}

function loadCloudOverrides() {
  if (!STATE || !STATE.cloudMode) return;
  try {
    const raw = localStorage.getItem(getCloudStorageKey());
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.decisions) {
      for (const p of STATE.posts || []) {
        const ov = saved.decisions[p.id];
        if (!ov) continue;
        p.status = ov.status;
        p.held = ov.status === 'held' || ov.status === 'changes_requested';
        p.approval = {
          status: ov.status,
          decision: ov.status === 'pending' ? null : ov.status,
          note: ov.note || '',
          decided_at: ov.decided_at || null,
          decided_by: 'owner (browser preview)'
        };
      }
    }
    if (saved.edits) {
      for (const p of STATE.posts || []) {
        if (typeof saved.edits[p.id] === 'string') {
          p.body = saved.edits[p.id];
          p.characters = p.body.length;
        }
      }
    }
    if (saved.published) {
      for (const p of STATE.posts || []) {
        if (saved.published[p.id]) {
          p.status = 'published';
          p.permalink = saved.published[p.id].permalink || null;
        }
      }
    }
    if (Array.isArray(saved.createdPosts)) {
      STATE.posts = [...saved.createdPosts, ...(STATE.posts || [])];
    }
    recomputeStats();
  } catch {}
}

function saveCloudOverride(updater) {
  const key = getCloudStorageKey();
  let cur = { decisions: {}, edits: {}, published: {}, createdPosts: [] };
  try {
    const raw = localStorage.getItem(key);
    if (raw) cur = { ...cur, ...JSON.parse(raw) };
  } catch {}
  updater(cur);
  localStorage.setItem(key, JSON.stringify(cur));
}

function recomputeStats() {
  if (!STATE) return;
  const posts = STATE.posts || [];
  const comments = STATE.comments || [];
  const cards = (STATE.seo && STATE.seo.board && STATE.seo.board.cards) || [];
  STATE.stats = {
    ...(STATE.stats || {}),
    totalDrafts: posts.length,
    pendingApproval: posts.filter(p => p.status === 'pending').length,
    readyToPost: posts.filter(p => p.status === 'approved').length,
    heldPosts: posts.filter(p => p.status === 'held').length,
    changesRequested: posts.filter(p => p.status === 'changes_requested').length,
    publishedPosts: posts.filter(p => p.status === 'published').length,
    withPoster: posts.filter(p => Boolean(p.image)).length,
    pendingComments: comments.filter(c => c.status === 'new').length,
    answeredComments: comments.filter(c => c.status === 'answered').length,
    seoTotal: cards.length,
    seoDone: cards.filter(c => c.done || c.status === 'done').length,
    seoBlocked: cards.filter(c => c.status === 'blocked').length
  };
}

function applyCloudMutation(url, body) {
  if (url === '/api/posts/decision') {
    const p = (STATE.posts || []).find(x => x.id === body.id);
    if (p) {
      const now = new Date().toISOString();
      p.status = body.decision;
      p.held = body.decision === 'held' || body.decision === 'changes_requested';
      p.approval = {
        status: body.decision,
        decision: body.decision === 'pending' ? null : body.decision,
        note: body.note || '',
        decided_at: now,
        decided_by: 'owner (browser preview)'
      };
      saveCloudOverride(cur => {
        cur.decisions[p.id] = { status: body.decision, note: body.note || '', decided_at: now };
      });
    }
  } else if (url === '/api/posts/update') {
    const p = (STATE.posts || []).find(x => x.id === body.id);
    if (p) {
      if (typeof body.body === 'string') {
        p.body = body.body;
        p.characters = body.body.length;
        saveCloudOverride(cur => { cur.edits[p.id] = body.body; });
      }
      if (body.approveAfterSave) {
        const now = new Date().toISOString();
        p.status = 'approved';
        p.held = false;
        p.approval = { status: 'approved', decision: 'approved', note: '', decided_at: now, decided_by: 'owner (browser preview)' };
        saveCloudOverride(cur => { cur.decisions[p.id] = { status: 'approved', note: '', decided_at: now }; });
      } else if (typeof body.held === 'boolean') {
        const st = body.held ? 'held' : 'approved';
        const now = new Date().toISOString();
        p.held = body.held;
        p.status = st;
        p.approval = { status: st, decision: st, note: '', decided_at: now, decided_by: 'owner (browser preview)' };
        saveCloudOverride(cur => { cur.decisions[p.id] = { status: st, note: '', decided_at: now }; });
      }
    }
  } else if (url === '/api/posts/mark-published') {
    const p = (STATE.posts || []).find(x => x.id === body.id);
    if (p) {
      p.status = 'published';
      p.permalink = body.permalink || null;
      saveCloudOverride(cur => { cur.published[p.id] = { permalink: body.permalink || null }; });
    }
  } else if (url === '/api/posts/create') {
    const st = body.approveNow ? 'approved' : 'pending';
    const created = {
      id: 'PREVIEW-' + Date.now().toString().slice(-5),
      file: 'browser-preview',
      queueDate: STATE.today,
      platform: body.platform,
      destination: body.platform + '-quranacademee1',
      goes_out: body.goes_out || STATE.today + ' 18:00',
      format: 'post',
      framework: 'short-note',
      pillar: body.pillar || 'p-1',
      characters: body.body.length,
      held: false,
      status: st,
      approval: { status: st, decision: body.approveNow ? 'approved' : null, note: '', decided_at: body.approveNow ? new Date().toISOString() : null },
      body: body.body
    };
    STATE.posts = [created, ...(STATE.posts || [])];
    saveCloudOverride(cur => { cur.createdPosts.unshift(created); });
  } else if (url === '/api/comments/add') {
    STATE.comments = STATE.comments || [];
    STATE.comments.unshift({
      inbound_id: 'cloud:' + Date.now(),
      platform: body.platform,
      author: body.author || 'Follower',
      text: body.text,
      suggested_reply: body.suggested_reply || '',
      link: body.link || '',
      captured_on: STATE.today,
      status: 'new'
    });
  } else if (url === '/api/comments/update') {
    const c = (STATE.comments || []).find(x => x.inbound_id === body.inbound_id);
    if (c) {
      c.status = body.status || 'answered';
      if (typeof body.suggested_reply === 'string') c.suggested_reply = body.suggested_reply;
    }
  } else if (url === '/api/seo/update') {
    const c = ((STATE.seo && STATE.seo.board && STATE.seo.board.cards) || []).find(x => x.id === body.id);
    if (c) {
      if (typeof body.status === 'string') c.status = body.status;
      if (typeof body.done === 'boolean') c.done = body.done;
      if (body.note) {
        c.notes = c.notes || [];
        c.notes.push(`${STATE.today} (preview): ${body.note}`);
      }
    }
  }
  recomputeStats();
}

function applyGitHubDecisions(decisions) {
  if (!STATE || !decisions || typeof decisions !== 'object') return;
  for (const p of STATE.posts || []) {
    if (p.status === 'published') continue;
    const rec = decisions[p.id];
    if (!rec) {
      p.status = p.held ? 'held' : 'pending';
      p.approval = { status: p.status, decision: null, note: '', decided_at: null, decided_by: null };
      continue;
    }
    p.status = rec.status;
    p.held = rec.status === 'held' || rec.status === 'changes_requested';
    p.approval = {
      status: rec.status,
      decision: rec.status,
      note: rec.note || '',
      decided_at: rec.decided_at || null,
      decided_by: rec.decided_by || 'owner'
    };
  }
  recomputeStats();
}

async function submitVercelDecision({ file, id, decision, note }, pin) {
  const res = await fetch('/api/decision', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-owner-pin': pin
    },
    body: JSON.stringify({ file, id, decision, note, pin })
  });
  const data = await res.json();
  if (res.status === 401) {
    sessionStorage.removeItem(OWNER_PIN_SESSION_KEY);
    pendingPinAction = { file, id, decision, note };
    document.getElementById('ownerPinInput').value = '';
    document.getElementById('pinModal').classList.add('open');
    throw new Error('Invalid Owner PIN. Please try again.');
  }
  if (!res.ok) throw new Error(data.error || 'Failed to save approval to GitHub');
  STATE.githubConnected = true;
  STATE.approvals_updated_at = data.updated_at || new Date().toISOString();
  applyGitHubDecisions(data.decisions || {});
  renderAll();
  return data;
}

async function submitDirectPublish(post, pin) {
  const res = await fetch('/api/publish', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(pin ? { 'x-owner-pin': pin } : {})
    },
    body: JSON.stringify({
      id: post.id,
      platform: post.platform,
      destination: post.destination,
      caption: post.body,
      image: post.image,
      pin
    })
  });
  const data = await res.json();
  if (res.status === 401) {
    sessionStorage.removeItem(OWNER_PIN_SESSION_KEY);
    pendingPinAction = { kind: 'publish', post };
    document.getElementById('ownerPinInput').value = '';
    document.getElementById('pinModal').classList.add('open');
    throw new Error('Invalid Owner PIN. Please try again.');
  }
  if (!res.ok) throw new Error(data.error || 'Direct publish failed');
  if (data.state) {
    STATE = data.state;
    STATE.cloudMode = false;
  } else {
    post.status = 'published';
    post.permalink = (data.record && data.record.permalink) || null;
    recomputeStats();
  }
  renderAll();
  return data;
}

function applyPublishedRecords(records) {
  if (!STATE || !records || typeof records !== 'object') return;
  for (const p of STATE.posts || []) {
    const rec = records[p.id];
    if (!rec) continue;
    p.status = 'published';
    if (rec.permalink) p.permalink = rec.permalink;
  }
  recomputeStats();
}

async function apiPost(url, body = {}) {
  if (STATE && STATE.cloudMode) {
    if (url === '/api/sync') {
      throw new Error('Snapshot sync requires the local Growth Hub server (run: node sync-snapshot.mjs)');
    }
    if (url === '/api/posts/decision' && STATE.githubConnected) {
      const savedPin = sessionStorage.getItem(OWNER_PIN_SESSION_KEY);
      if (!savedPin) {
        pendingPinAction = body;
        document.getElementById('ownerPinInput').value = '';
        document.getElementById('pinModal').classList.add('open');
        return { ok: false, waitingForPin: true };
      }
      return submitVercelDecision(body, savedPin);
    }
    applyCloudMutation(url, body);
    renderAll();
    return { ok: true, state: STATE, previewOnly: true };
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  if (data.state) {
    STATE = data.state;
    STATE.cloudMode = false;
    renderAll();
  }
  return data;
}

async function loadConnections() {
  try {
    const res = await fetch('/api/connections', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      CONNECTIONS = await res.json();
    }
  } catch {}
}

async function loadState() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) throw new Error('no-api');
    STATE = await res.json();
    STATE.cloudMode = false;
    STATE.githubConnected = false;
  } catch {
    const res = await fetch('/data-snapshot.json', { cache: 'no-store' });
    STATE = await res.json();
    STATE.cloudMode = true;
    STATE.githubConnected = false;
    try {
      const appRes = await fetch('/api/approvals', { cache: 'no-store' });
      const ct = appRes.headers.get('content-type') || '';
      if (appRes.ok && ct.includes('application/json')) {
        const appData = await appRes.json();
        if (appData.configured) {
          STATE.githubConnected = true;
          STATE.approvals_updated_at = appData.updated_at || STATE.approvals_updated_at;
          applyGitHubDecisions(appData.decisions || {});
        } else {
          loadCloudOverrides();
        }
      } else {
        loadCloudOverrides();
      }
    } catch {
      loadCloudOverrides();
    }
    try {
      const pubRes = await fetch('/api/published', { cache: 'no-store' });
      const pubCt = pubRes.headers.get('content-type') || '';
      if (pubRes.ok && pubCt.includes('application/json')) {
        const pubData = await pubRes.json();
        if (pubData && pubData.posts) applyPublishedRecords(pubData.posts);
      }
    } catch {}
  }
  await loadConnections();
  renderAll();
}

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));
  document.querySelectorAll('.nav-btn, .mnav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  const [title, sub] = TAB_TITLES[tab] || ['Dashboard', ''];
  document.getElementById('pageTitle').textContent = title;
  document.getElementById('pageSub').textContent = sub;
}

function renderAll() {
  if (!STATE) return;
  const s = STATE.stats || {};
  const needAttention = (s.pendingApproval || 0) + (s.changesRequested || 0);
  document.getElementById('badgePosts').textContent = needAttention;
  document.getElementById('mbadgePosts').textContent = needAttention;
  document.getElementById('badgeComments').textContent = s.pendingComments || 0;
  document.getElementById('badgeSeo').textContent = Math.max(0, (s.seoTotal || 0) - (s.seoDone || 0));
  document.getElementById('todayDatePill').textContent = STATE.today;
  document.getElementById('mobileUrlText').textContent = (STATE.lanUrls && STATE.lanUrls[0]) || STATE.localUrl || 'http://localhost:3456';

  const modePill = document.getElementById('modePill');
  const sidebarMode = document.getElementById('sidebarModeText');
  const sidebarSync = document.getElementById('sidebarSyncTime');
  const syncBtn = document.getElementById('syncBtn');
  const topSyncBtn = document.getElementById('topSyncBtn');

  if (STATE.cloudMode && STATE.githubConnected) {
    modePill.className = 'pill pill-emerald';
    modePill.textContent = 'Vercel Live (GitHub Connected)';
    sidebarMode.textContent = 'Vercel Live (GitHub Connected)';
    sidebarSync.textContent = `Approvals: ${formatDateTimeShort(STATE.approvals_updated_at || STATE.synced_at)}`;
    syncBtn.disabled = true;
    syncBtn.title = 'Run npm run sync locally to push new posters & drafts to GitHub';
    topSyncBtn.style.display = 'none';
  } else if (STATE.cloudMode) {
    modePill.className = 'pill pill-gold';
    modePill.textContent = 'Snapshot Preview (Browser-Saved)';
    sidebarMode.textContent = 'Snapshot Preview';
    sidebarSync.textContent = `Snapshot: ${formatDateTimeShort(STATE.synced_at || STATE.snapshot_synced_at)}`;
    syncBtn.disabled = true;
    syncBtn.title = 'Add GITHUB_TOKEN & OWNER_PIN in Vercel to persist approvals to GitHub';
    topSyncBtn.style.display = 'none';
  } else {
    modePill.className = 'pill pill-emerald';
    modePill.textContent = 'Live Local Server';
    sidebarMode.textContent = 'Live Local Server (Persisted)';
    sidebarSync.textContent = `Snapshot synced: ${formatDateTimeShort(STATE.snapshot_synced_at)}`;
    syncBtn.disabled = false;
    topSyncBtn.style.display = '';
  }

  renderGuardrailBanners();
  renderBrief();
  renderPosts();
  renderComments();
  renderAccounts();
  renderSeo();
}

function renderGuardrailBanners() {
  const rs = STATE.releaseStatus || {};
  const modeNote = STATE.cloudMode
    ? (STATE.githubConnected
        ? 'Cloud persistence active: Approve/Hold/Request Changes commit directly to GitHub state/approvals.json (protected by OWNER_PIN).'
        : 'Preview mode: add GITHUB_TOKEN and OWNER_PIN in Vercel Environment Variables (Connections tab) to persist approvals to GitHub.')
    : 'Local persistence active: Approve/Hold/Request Changes write directly to state/approvals.json and queue/*.md.';
  const html = `
    <div>
      <strong>Permission Gate:</strong> ${escapeHtml(rs.summary || 'Nothing is published without explicit owner approval.')}
      <span class="muted">${escapeHtml(modeNote)}</span>
    </div>
    <span class="pill ${rs.autoPublishEnabled ? 'pill-gold' : 'pill-accent'}">
      ${rs.autoPublishEnabled ? 'Allow-List Active' : 'Draft-Only Staging'}
    </span>
  `;
  document.getElementById('guardrailBanner').innerHTML = html;
  document.getElementById('queueGuardrailBanner').innerHTML = html;
}

function getPostStatusMeta(status) {
  switch (status) {
    case 'approved':
      return { label: 'Owner Approved', pill: 'pill-emerald' };
    case 'held':
      return { label: 'Held', pill: 'pill-danger' };
    case 'changes_requested':
      return { label: 'Changes Requested', pill: 'pill-orange' };
    case 'published':
      return { label: 'Published', pill: 'pill-accent' };
    default:
      return { label: 'Pending Approval', pill: 'pill-gold' };
  }
}

function renderBrief() {
  const s = STATE.stats || {};
  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card kpi-clickable" data-jump-status="pending">
      <div class="kpi-label">Pending Approval</div>
      <div class="kpi-val">${s.pendingApproval || 0}</div>
      <div class="kpi-sub">${s.withPoster || 0} with poster artwork</div>
    </div>
    <div class="kpi-card kpi-clickable" data-jump-status="approved">
      <div class="kpi-label">Owner Approved</div>
      <div class="kpi-val">${s.readyToPost || 0}</div>
      <div class="kpi-sub">${s.publishedPosts || 0} published</div>
    </div>
    <div class="kpi-card kpi-clickable" data-jump-status="held">
      <div class="kpi-label">Held / Changes</div>
      <div class="kpi-val">${(s.heldPosts || 0) + (s.changesRequested || 0)}</div>
      <div class="kpi-sub">${s.heldPosts || 0} held, ${s.changesRequested || 0} changes</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Comments &amp; SEO</div>
      <div class="kpi-val">${s.seoDone || 0}/${s.seoTotal || 0}</div>
      <div class="kpi-sub">${s.pendingComments || 0} pending replies</div>
    </div>
  `;

  renderSpotlight();

  const totalActionable = Math.max(1, s.totalDrafts || 1);
  const reviewedCount = (s.readyToPost || 0) + (s.publishedPosts || 0) + (s.heldPosts || 0) + (s.changesRequested || 0);
  const pct = Math.min(100, Math.round((reviewedCount / totalActionable) * 100));
  document.getElementById('sprintPct').textContent = `${pct}% reviewed`;
  document.getElementById('sprintBar').style.width = `${pct}%`;
  document.getElementById('sprintMeta').innerHTML = `
    <span>Pending Review: <strong>${s.pendingApproval || 0}</strong></span>
    <span>Approved: <strong>${s.readyToPost || 0}</strong></span>
    <span>Held / Changes: <strong>${(s.heldPosts || 0) + (s.changesRequested || 0)}</strong></span>
    <span>Published: <strong>${s.publishedPosts || 0}</strong></span>
    <span>SEO Done: <strong>${s.seoDone || 0}/${s.seoTotal || 0}</strong></span>
  `;

  const items = [];
  const pendingPosterPosts = (STATE.posts || []).filter(p => p.status === 'pending' && p.image);
  if (pendingPosterPosts.length > 0) {
    items.push({
      kind: 'warn',
      text: `${pendingPosterPosts[0].id} (${pendingPosterPosts[0].platform}, goes out ${pendingPosterPosts[0].goes_out}) has a poster ready for your approval.`
    });
  }
  if ((s.pendingApproval || 0) > 0) {
    items.push({ kind: 'warn', text: `${s.pendingApproval} post(s) are Pending Approval in Posts Queue.` });
  }
  if ((s.changesRequested || 0) > 0) {
    items.push({ kind: 'danger', text: `${s.changesRequested} post(s) have Changes Requested and are safely held.` });
  }
  if ((s.readyToPost || 0) > 0) {
    items.push({ kind: 'ok', text: `${s.readyToPost} post(s) are Owner Approved (copy in 1 tap or wait for channel release).` });
  }
  if ((s.pendingComments || 0) > 0) {
    items.push({ kind: 'warn', text: `${s.pendingComments} incoming comment(s) waiting for your reply.` });
  } else {
    items.push({ kind: 'ok', text: 'No unanswered comments logged right now.' });
  }
  const blockedSeo = ((STATE.seo && STATE.seo.board && STATE.seo.board.cards) || []).filter(c => c.status === 'blocked');
  for (const c of blockedSeo) {
    items.push({ kind: 'danger', text: `SEO ${c.id} blocked: ${c.blocker || c.title}` });
  }

  document.getElementById('simpleBriefList').innerHTML = items.map(it => `
    <li class="brief-item">
      <span class="brief-dot ${it.kind === 'warn' ? 'warn' : it.kind === 'danger' ? 'danger' : ''}"></span>
      <span>${escapeHtml(it.text)}</span>
    </li>
  `).join('');

  const runs = STATE.runlog || [];
  document.getElementById('runList').innerHTML = runs.length ? runs.map(r => `
    <div class="run-row">
      <div>
        <strong>${escapeHtml(r.routine)}</strong>
        <div class="muted small">${escapeHtml(r.period)} | ${escapeHtml((r.notes || '').slice(0, 72))}</div>
      </div>
      <span class="pill ${r.status === 'ok' ? 'pill-emerald' : 'pill-gold'}">${escapeHtml(r.status)}</span>
    </div>
  `).join('') : '<div class="muted small">No run records yet.</div>';
}

function renderSpotlight() {
  const container = document.getElementById('spotlightSection');
  const posts = STATE.posts || [];
  const pendingWithPoster = posts.filter(p => p.status === 'pending' && p.image);
  const latestWithPoster = posts.filter(p => p.image);
  const fallbackPending = posts.filter(p => p.status === 'pending');

  const spotlightList = pendingWithPoster.length
    ? pendingWithPoster.slice(0, 2)
    : latestWithPoster.length
      ? latestWithPoster.slice(0, 2)
      : fallbackPending.slice(0, 2);

  if (!spotlightList.length) {
    container.style.display = 'none';
    return;
  }
  container.style.display = '';

  container.innerHTML = `
    <div class="card-head">
      <div>
        <h3>Spotlight: Latest Staged Posters &amp; Priority Approvals</h3>
        <div class="muted small">Inspect artwork and approve or hold directly from the brief</div>
      </div>
      <button class="btn btn-outline btn-sm" data-action="open-queue">Open Full Queue</button>
    </div>
    <div class="spotlight-grid">
      ${spotlightList.map(p => {
        const sm = getPostStatusMeta(p.status);
        const artUrl = p.image ? `/${escapeHtml(p.image)}` : null;
        return `
          <div class="spotlight-item">
            ${artUrl
              ? `<img class="spotlight-thumb" src="${artUrl}" alt="${escapeHtml(p.id)} poster" data-action="zoom-poster" data-id="${escapeHtml(p.id)}" title="Click to zoom poster" />`
              : ''
            }
            <div class="spotlight-content">
              <div class="post-tags">
                <span class="pill pill-brand">${escapeHtml(p.id)}</span>
                <span class="pill pill-accent">${escapeHtml(p.platform.toUpperCase())}</span>
                <span class="pill ${sm.pill}">${escapeHtml(sm.label)}</span>
              </div>
              <div class="muted small">Goes out: <strong>${escapeHtml(p.goes_out || p.queueDate)}</strong> | ${escapeHtml(p.file)}</div>
              <div class="spotlight-excerpt">${escapeHtml(p.body)}</div>
              <div class="action-row">
                ${p.status !== 'published'
                  ? `<button class="btn btn-approve btn-sm ${p.status === 'approved' ? 'is-active' : ''}" data-action="decide" data-decision="approved" data-id="${escapeHtml(p.id)}">Approve</button>
                     <button class="btn btn-hold btn-sm ${p.status === 'held' ? 'is-active' : ''}" data-action="decide" data-decision="held" data-id="${escapeHtml(p.id)}">Hold</button>`
                  : ''
                }
                <button class="btn btn-outline btn-sm" data-action="inspect-in-queue" data-id="${escapeHtml(p.id)}">Review</button>
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function parseScriptSegments(raw) {
  if (!raw || !raw.includes('|')) return null;
  const parts = raw.split('|').map(s => s.trim()).filter(Boolean);
  const kvs = [];
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx > 0 && idx < 24) {
      kvs.push({ key: part.slice(0, idx).trim(), val: part.slice(idx + 1).trim() });
    } else {
      kvs.push({ key: 'Note', val: part });
    }
  }
  return kvs.length >= 2 ? kvs : null;
}

function renderPostFilters() {
  const posts = STATE.posts || [];
  const statusDefs = [
    { key: 'all', label: 'All', count: posts.length },
    { key: 'pending', label: 'Pending Review', count: posts.filter(p => p.status === 'pending').length },
    { key: 'approved', label: 'Approved', count: posts.filter(p => p.status === 'approved').length },
    { key: 'changes_requested', label: 'Changes Requested', count: posts.filter(p => p.status === 'changes_requested').length },
    { key: 'held', label: 'Held', count: posts.filter(p => p.status === 'held').length },
    { key: 'published', label: 'Posted', count: posts.filter(p => p.status === 'published').length }
  ];

  document.getElementById('statusFilters').innerHTML = statusDefs.map(d => `
    <button class="chip ${filterStatus === d.key ? 'active' : ''}" data-st="${d.key}">
      ${escapeHtml(d.label)} (${d.count})
    </button>
  `).join('');

  const platDefs = ['all', 'instagram', 'facebook', 'youtube', 'tiktok', 'linkedin'];
  document.getElementById('platformFilters').innerHTML = platDefs.map(pl => {
    const count = pl === 'all' ? posts.length : posts.filter(p => p.platform === pl).length;
    const label = pl === 'all' ? 'All Platforms' : pl.charAt(0).toUpperCase() + pl.slice(1);
    return `
      <button class="chip ${filterPlat === pl ? 'active' : ''}" data-plat="${pl}">
        ${escapeHtml(label)} (${count})
      </button>
    `;
  }).join('');

  document.querySelectorAll('#formatFilters .chip').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.fmt === filterFormat);
  });
}

function matchesFormat(p) {
  if (filterFormat === 'all') return true;
  if (filterFormat === 'poster') return Boolean(p.image) || p.format === 'poster' || p.format === 'poster-static';
  if (filterFormat === 'video') return p.format === 'reel' || p.format === 'short' || Boolean(p.reel_script);
  if (filterFormat === 'brief') return p.format === 'poster-carousel' || Boolean(p.creative_brief);
  return true;
}

function renderPosts() {
  renderPostFilters();
  const q = searchQuery.trim().toLowerCase();
  const list = (STATE.posts || []).filter(p => {
    if (filterPlat !== 'all' && p.platform !== filterPlat) return false;
    if (filterStatus !== 'all' && p.status !== filterStatus) return false;
    if (!matchesFormat(p)) return false;
    if (q) {
      const hay = `${p.id} ${p.platform} ${p.body} ${p.material} ${p.source} ${p.creative_brief || ''} ${p.goes_out}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const el = document.getElementById('postList');
  if (!list.length) {
    el.innerHTML = '<div class="empty-state">No posts match these filters. Try clearing filters or click "+ New Post".</div>';
    return;
  }

  el.innerHTML = list.map(p => {
    const isEditing = editingPostId === p.id;
    const isRequestingChanges = changeRequestPostId === p.id;
    const sm = getPostStatusMeta(p.status);
    const platChannel = (STATE.channels || []).find(c => c.id === p.platform);
    const openUrl = platChannel ? platChannel.profile_url : '#';

    const formatMap = {
      poster: 'POSTER',
      'poster-static': 'STATIC POSTER',
      'poster-carousel': 'CAROUSEL BRIEF',
      short: 'YT SHORT',
      reel: 'REEL VIDEO',
      post: 'TEXT POST'
    };
    const formatText = formatMap[p.format] || String(p.format || 'POST').toUpperCase();
    const artUrl = p.image ? `/${escapeHtml(p.image)}` : null;
    const pngName = p.image ? p.image.split('/').pop().replace(/\.svg$/i, '.png') : `${p.id}.png`;

    const posterCol = artUrl
      ? `<div class="poster-column">
           <div class="poster-frame" data-action="zoom-poster" data-id="${escapeHtml(p.id)}" title="Click to inspect full resolution">
             <img class="poster-preview" src="${artUrl}" alt="${escapeHtml(p.id)} poster" />
           </div>
           <div class="poster-actions">
             <button class="btn btn-outline btn-sm" data-action="zoom-poster" data-id="${escapeHtml(p.id)}">Zoom Poster</button>
             <button class="btn btn-outline btn-sm" data-action="download-png" data-url="${artUrl}" data-filename="${escapeHtml(pngName)}">Download PNG</button>
           </div>
         </div>`
      : '';

    const briefBlock = p.creative_brief
      ? `<div class="brief-callout">
           <div class="brief-callout-title">Visual / Carousel Creative Brief</div>
           <div>${escapeHtml(p.creative_brief)}</div>
         </div>`
      : (p.imageNote
          ? `<div class="brief-callout">
               <div class="brief-callout-title">Artwork Reference</div>
               <div>${escapeHtml(p.imageNote)}</div>
             </div>`
          : '');

    let scriptBlock = '';
    if (p.reel_script) {
      const kvs = parseScriptSegments(p.reel_script);
      scriptBlock = `
        <div class="script-box">
          <div class="script-label">${p.format === 'short' ? 'YouTube Short Script' : 'Reel Video Script'}</div>
          ${kvs
            ? `<div class="script-grid">${kvs.map(kv => `<div class="script-kv"><strong>${escapeHtml(kv.key)}:</strong> ${escapeHtml(kv.val)}</div>`).join('')}</div>`
            : `<div>${escapeHtml(p.reel_script)}</div>`
          }
        </div>
      `;
    }

    const changeBanner = (p.status === 'changes_requested' && p.approval && p.approval.note)
      ? `<div class="change-request-banner">
           <strong>Changes Requested (${escapeHtml(formatDateTimeShort(p.approval.decided_at))}):</strong>
           ${escapeHtml(p.approval.note)}
         </div>`
      : '';

    const changePanel = isRequestingChanges
      ? `<div class="change-request-panel">
           <div class="field">
             <span>What should social-media-employee change on ${escapeHtml(p.id)}?</span>
             <div class="quick-reasons">
               ${QUICK_CHANGE_REASONS.map(r => `<button type="button" class="reason-chip" data-action="pick-reason" data-id="${escapeHtml(p.id)}" data-reason="${escapeHtml(r)}">${escapeHtml(r)}</button>`).join('')}
             </div>
             <textarea id="chg-${escapeHtml(p.id)}" rows="2" placeholder="Describe the revision needed...">${escapeHtml((p.approval && p.approval.note) || '')}</textarea>
           </div>
           <div class="action-row">
             <button class="btn btn-changes btn-sm" data-action="submit-changes" data-id="${escapeHtml(p.id)}">Save Change Request &amp; Hold Post</button>
             <button class="btn btn-ghost btn-sm" data-action="cancel-changes">Cancel</button>
           </div>
         </div>`
      : '';

    const decisionTimestamp = (p.approval && p.approval.decided_at && p.status !== 'pending')
      ? `<span class="muted small">Decided ${escapeHtml(formatDateTimeShort(p.approval.decided_at))}</span>`
      : '';

    return `
      <article class="post-card status-${escapeHtml(p.status)}" id="post-card-${escapeHtml(p.id)}">
        <div class="post-top">
          <div class="post-tags">
            <span class="pill pill-brand">${escapeHtml(p.id)}</span>
            <span class="pill pill-accent">${escapeHtml(p.platform.toUpperCase())}</span>
            <span class="pill pill-neutral">${escapeHtml(formatText)}</span>
            ${p.pillar ? `<span class="pill pill-neutral">${escapeHtml(p.pillar)}</span>` : ''}
            <span class="pill pill-neutral">${escapeHtml(p.framework)}</span>
          </div>
          <div class="post-meta-right">
            <span class="pill ${sm.pill}">${escapeHtml(sm.label)}</span>
          </div>
        </div>

        <div class="post-grid ${artUrl ? 'has-media' : ''}">
          ${posterCol}
          <div class="content-column">
            <div class="submeta-line">
              <span><strong>Goes out:</strong> ${escapeHtml(p.goes_out || 'Unscheduled')}</span>
              ${p.peak_window ? `<span><strong>Window:</strong> ${escapeHtml(p.peak_window)}</span>` : ''}
              <span><strong>Length:</strong> ${p.characters} chars</span>
              <span><strong>File:</strong> ${escapeHtml(p.file)}</span>
            </div>

            ${changeBanner}
            ${briefBlock}
            ${scriptBlock}

            ${isEditing
              ? `<textarea class="post-editor" id="edit-${escapeHtml(p.id)}">${escapeHtml(p.body)}</textarea>`
              : `<div class="post-body-box">${escapeHtml(p.body)}</div>`
            }

            ${p.source ? `<div class="small muted">Source: <a href="${escapeHtml(p.source)}" target="_blank" rel="noopener">${escapeHtml(p.source)}</a>${p.voice_check ? ` | Voice check: ${escapeHtml(p.voice_check)}` : ''}</div>` : ''}

            ${changePanel}

            ${isEditing
              ? `<div class="action-row">
                   <button class="btn btn-primary" data-action="save-edit" data-id="${escapeHtml(p.id)}" data-approve="false">Save Text</button>
                   <button class="btn btn-approve" data-action="save-edit" data-id="${escapeHtml(p.id)}" data-approve="true">Save &amp; Approve</button>
                   <button class="btn btn-ghost" data-action="cancel-edit">Cancel</button>
                 </div>`
              : `<div class="approval-bar">
                   ${p.status !== 'published'
                     ? `<div class="decision-group">
                          <button class="btn btn-approve ${p.status === 'approved' ? 'is-active' : ''}" data-action="decide" data-decision="approved" data-id="${escapeHtml(p.id)}">
                            ${p.status === 'approved' ? '✓ Approved' : 'Approve'}
                          </button>
                          <button class="btn btn-hold ${p.status === 'held' ? 'is-active' : ''}" data-action="decide" data-decision="held" data-id="${escapeHtml(p.id)}">
                            ${p.status === 'held' ? 'Held' : 'Hold'}
                          </button>
                          <button class="btn btn-changes ${p.status === 'changes_requested' ? 'is-active' : ''}" data-action="open-changes" data-id="${escapeHtml(p.id)}">
                            Request Changes
                          </button>
                          ${p.status !== 'pending' ? `<button class="btn btn-ghost btn-sm" data-action="decide" data-decision="pending" data-id="${escapeHtml(p.id)}" title="Return to Pending Review">Reset</button>` : ''}
                          ${decisionTimestamp}
                        </div>`
                     : `<div class="decision-group">
                          <span class="pill pill-accent">Published</span>
                          ${p.permalink ? `<a class="btn btn-outline btn-sm" href="${escapeHtml(p.permalink)}" target="_blank" rel="noopener">View Live Post</a>` : ''}
                        </div>`
                   }

                   <div class="action-row">
                     ${p.status === 'approved' && p.platform !== 'linkedin'
                       ? `<button class="btn btn-primary btn-sm" data-action="publish-direct" data-id="${escapeHtml(p.id)}" title="Publish directly via platform API (no Metricool needed)">Publish Now</button>`
                       : ''
                     }
                     <button class="btn btn-outline btn-sm" data-action="copy-post" data-id="${escapeHtml(p.id)}">Copy Caption</button>
                     ${p.reel_script ? `<button class="btn btn-outline btn-sm" data-action="copy-script" data-id="${escapeHtml(p.id)}">Copy Script</button>` : ''}
                     ${p.status !== 'published' ? `<button class="btn btn-outline btn-sm" data-action="start-edit" data-id="${escapeHtml(p.id)}">Edit</button>` : ''}
                     <a class="btn btn-outline btn-sm" href="${escapeHtml(openUrl)}" target="_blank" rel="noopener">Open ${escapeHtml(p.platform)}</a>
                     ${p.status !== 'published' ? `<button class="btn btn-outline btn-sm" data-action="open-publish" data-id="${escapeHtml(p.id)}">Mark Posted</button>` : ''}
                   </div>
                 </div>`
            }
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function downloadPosterPng(svgUrl, filename) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const w = img.naturalWidth || 1080;
    const h = img.naturalHeight || 1080;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast(`Poster PNG downloaded (${w}x${h})`);
  };
  img.onerror = () => showToast('Failed to render PNG');
  img.src = svgUrl;
}

function openPosterLightbox(post) {
  if (!post || !post.image) return;
  const artUrl = `/${post.image}`;
  const pngName = post.image.split('/').pop().replace(/\.svg$/i, '.png');
  posterLightboxTarget = { url: artUrl, filename: pngName };
  document.getElementById('posterModalTitle').textContent = `${post.id} (${post.platform.toUpperCase()}) Poster`;
  document.getElementById('posterModalImg').src = artUrl;
  document.getElementById('posterModal').classList.add('open');
}

function renderComments() {
  const list = STATE.comments || [];
  const el = document.getElementById('commentList');
  if (!list.length) {
    el.innerHTML = '<div class="empty-state">No comments logged yet. Click "+ Log Comment" to track and reply to any comment.</div>';
    return;
  }
  el.innerHTML = list.map(c => `
    <div class="comment-card">
      <div class="post-top">
        <div class="post-tags">
          <span class="pill pill-accent">${escapeHtml((c.platform || '').toUpperCase())}</span>
          <span class="pill ${c.status === 'answered' ? 'pill-emerald' : 'pill-gold'}">${escapeHtml(c.status || 'new')}</span>
          <strong>${escapeHtml(c.author || 'Follower')}</strong>
        </div>
        <span class="muted small">${escapeHtml(c.captured_on || '')}</span>
      </div>
      <div class="post-body-box" style="margin-bottom:10px;"><strong>Comment:</strong> ${escapeHtml(c.text)}</div>
      <label class="field" style="margin-bottom:10px;">
        <span>Reply Draft</span>
        <textarea id="reply-${escapeHtml(c.inbound_id)}" rows="2">${escapeHtml(c.suggested_reply || '')}</textarea>
      </label>
      <div class="action-row">
        <button class="btn btn-primary btn-sm" data-action="copy-reply" data-id="${escapeHtml(c.inbound_id)}">Copy Reply</button>
        ${c.link ? `<a class="btn btn-outline btn-sm" href="${escapeHtml(c.link)}" target="_blank" rel="noopener">Open Thread</a>` : ''}
        ${c.status !== 'answered'
          ? `<button class="btn btn-outline btn-sm" data-action="mark-answered" data-id="${escapeHtml(c.inbound_id)}">Mark Replied</button>`
          : ''
        }
      </div>
    </div>
  `).join('');
}

function renderConnectionsPanel() {
  const panel = document.getElementById('connectionsPanel');
  if (!panel) return;
  const conn = CONNECTIONS;
  if (!conn) {
    panel.innerHTML = `
      <div class="conn-card">
        <div class="card-head">
          <h3>Cloud Approvals &amp; Connectors</h3>
          <span class="pill pill-neutral">Checking...</span>
        </div>
        <div class="muted small">Open SETUP-CONNECTIONS.md in C:\\AgentOps\\dashboard for the step-by-step Vercel Environment Variable guide.</div>
      </div>
    `;
    return;
  }

  const renderCard = (block, extra) => `
    <div class="conn-card">
      <div class="card-head">
        <h3>${escapeHtml(block.label)}</h3>
        <span class="pill ${block.configured ? 'pill-emerald' : 'pill-gold'}">${block.configured ? 'Connected' : 'Setup Needed'}</span>
      </div>
      <div class="env-list">
        ${(block.vars || []).map(v => `
          <div class="env-row">
            <div>
              <div class="env-name">${escapeHtml(v.name)}</div>
              <div class="muted small">${escapeHtml(v.purpose)}</div>
            </div>
            <span class="pill ${v.present ? 'pill-emerald' : 'pill-danger'}">${v.present ? 'Set' : 'Missing'}</span>
          </div>
        `).join('')}
      </div>
      <div class="muted small">${extra}</div>
    </div>
  `;

  panel.innerHTML =
    renderCard(
      conn.cloud_approvals,
      'Set these in Vercel Settings -> Environment Variables, then redeploy. Mobile approvals and direct publish receipts commit to GitHub.'
    ) +
    (conn.direct_meta
      ? renderCard(
          conn.direct_meta,
          'Direct Meta Graph API v21.0 publishing for Instagram and Facebook with no Metricool needed.'
        )
      : '') +
    (conn.direct_video
      ? renderCard(
          conn.direct_video,
          'Direct TikTok Content Posting API v2 and YouTube Data API v3 (YouTube requires an MP4/MOV video).'
        )
      : '') +
    renderCard(
      conn.publisher_hub,
      'Optional backup only. Leave empty if you are publishing directly through the Meta/TikTok/YouTube APIs above.'
    );
}

function renderAccounts() {
  renderConnectionsPanel();
  const el = document.getElementById('accountGrid');
  const platConn = (CONNECTIONS && CONNECTIONS.platforms) || {};
  el.innerHTML = (STATE.channels || []).map(ch => {
    const platPosts = (STATE.posts || []).filter(p => p.platform === ch.id);
    const pendingCount = platPosts.filter(p => p.status === 'pending').length;
    const approvedCount = platPosts.filter(p => p.status === 'approved').length;
    const isReadOnly = ch.read_only === 'always';
    const pc = platConn[ch.id] || null;
    const connBadge = isReadOnly
      ? '<span class="pill pill-gold">Read-Only</span>'
      : pc && pc.connected
        ? `<span class="pill pill-emerald">${escapeHtml(pc.mode)}</span>`
        : '<span class="pill pill-danger">Not Connected</span>';
    return `
      <div class="account-card">
        <div class="card-head">
          <h3>${escapeHtml(ch.name)}</h3>
          ${connBadge}
        </div>
        <div class="account-meta">
          <div><strong>Default Time:</strong> ${escapeHtml(ch.default_time || 'n/a')}</div>
          <div><strong>Allow List:</strong> ${ch.allow_list.length ? escapeHtml(ch.allow_list.join(', ')) : 'Empty (Draft-Only Queue Mode)'}</div>
          <div><strong>Queue:</strong> ${platPosts.length} total (${pendingCount} pending, ${approvedCount} approved)</div>
          ${(!isReadOnly && pc && pc.env_names && pc.env_names.length)
            ? `<div><strong>Direct Env Vars:</strong> ${escapeHtml(pc.env_names.join(', '))}</div>`
            : ''
          }
        </div>
        <div class="action-row">
          <a class="btn btn-primary btn-sm" href="${escapeHtml(ch.profile_url)}" target="_blank" rel="noopener">Open Profile</a>
          <button class="btn btn-outline btn-sm" data-action="jump-platform" data-plat="${escapeHtml(ch.id)}">View Posts</button>
        </div>
      </div>
    `;
  }).join('');
}

function renderSeo() {
  const briefText = (STATE.seo && STATE.seo.brief) ? STATE.seo.brief : 'No SEO brief found yet.';
  document.getElementById('seoBriefText').textContent = briefText;
  const cards = (STATE.seo && STATE.seo.board && STATE.seo.board.cards) || [];
  const el = document.getElementById('seoList');
  if (!cards.length) {
    el.innerHTML = '<div class="empty-state">No SEO cards found in C:\\AgentOps\\seo-employee\\board\\board.json.</div>';
    return;
  }
  el.innerHTML = cards.map(c => {
    const pillClass = c.done || c.status === 'done'
      ? 'pill-emerald'
      : c.status === 'blocked' ? 'pill-danger' : 'pill-gold';
    return `
      <div class="seo-card">
        <div class="post-top">
          <div class="post-tags">
            <span class="pill pill-neutral">${escapeHtml(c.id)}</span>
            <span class="pill ${pillClass}">${escapeHtml(c.status)}</span>
            <span class="pill pill-neutral">${escapeHtml(c.owner || '')}</span>
          </div>
          <span class="muted small">${escapeHtml(c.type || '')} ${c.due ? '| Due ' + escapeHtml(c.due) : ''}</span>
        </div>
        <h3 style="margin:0 0 6px;font-size:15px;">${escapeHtml(c.title)}</h3>
        ${c.keyword ? `<div class="small muted" style="margin-bottom:6px;">Keyword: <strong>${escapeHtml(c.keyword)}</strong></div>` : ''}
        ${c.blocker ? `<div class="small" style="color:var(--danger);margin-bottom:8px;"><strong>Blocker:</strong> ${escapeHtml(c.blocker)}</div>` : ''}
        <div class="small muted" style="margin-bottom:12px;">Done when: ${escapeHtml(c.definition_of_done || '')}</div>
        ${(c.notes && c.notes.length) ? `<div class="small" style="margin-bottom:10px;background:var(--surface-muted);padding:8px 10px;border-radius:8px;border:1px solid var(--border);">${c.notes.map(n => escapeHtml(n)).join('<br>')}</div>` : ''}
        <div class="action-row">
          ${!(c.done || c.status === 'done')
            ? `<button class="btn btn-primary btn-sm" data-action="seo-done" data-id="${escapeHtml(c.id)}">Mark Done</button>`
            : `<button class="btn btn-outline btn-sm" data-action="seo-reopen" data-id="${escapeHtml(c.id)}">Reopen</button>`
          }
          <button class="btn btn-outline btn-sm" data-action="seo-note" data-id="${escapeHtml(c.id)}">+ Add Note</button>
        </div>
      </div>
    `;
  }).join('');
}

async function handleDecision(id, decision, note = '') {
  const p = (STATE.posts || []).find(x => x.id === id);
  if (!p) return;
  try {
    changeRequestPostId = null;
    const res = await apiPost('/api/posts/decision', { file: p.file, id: p.id, decision, note });
    if (res && res.waitingForPin) return;
    const suffix = STATE && STATE.cloudMode && STATE.githubConnected ? ' (saved to GitHub)' : '';
    const msgMap = {
      approved: `${p.id} approved by owner${suffix}`,
      held: `${p.id} put on hold${suffix}`,
      changes_requested: `Change request saved and ${p.id} held${suffix}`,
      pending: `${p.id} reset to pending review${suffix}`
    };
    showToast(msgMap[decision] || 'Updated');
  } catch (e) {
    showToast(e.message);
  }
}

document.addEventListener('click', async (ev) => {
  const navBtn = ev.target.closest('.nav-btn, .mnav-btn');
  if (navBtn) {
    switchTab(navBtn.dataset.tab);
    return;
  }

  const kpiJump = ev.target.closest('[data-jump-status]');
  if (kpiJump) {
    filterStatus = kpiJump.dataset.jumpStatus;
    filterPlat = 'all';
    filterFormat = 'all';
    switchTab('posts');
    renderPosts();
    return;
  }

  const stChip = ev.target.closest('#statusFilters .chip');
  if (stChip) {
    filterStatus = stChip.dataset.st;
    renderPosts();
    return;
  }

  const plChip = ev.target.closest('#platformFilters .chip');
  if (plChip) {
    filterPlat = plChip.dataset.plat;
    renderPosts();
    return;
  }

  const fmtChip = ev.target.closest('#formatFilters .chip');
  if (fmtChip) {
    filterFormat = fmtChip.dataset.fmt;
    renderPosts();
    return;
  }

  const closeBtn = ev.target.closest('[data-close]');
  if (closeBtn) {
    document.getElementById(closeBtn.dataset.close).classList.remove('open');
    return;
  }

  const actEl = ev.target.closest('[data-action]');
  if (!actEl) return;
  const action = actEl.dataset.action;
  const id = actEl.dataset.id;

  if (action === 'open-queue') {
    switchTab('posts');
  } else if (action === 'inspect-in-queue') {
    filterStatus = 'all';
    filterPlat = 'all';
    filterFormat = 'all';
    searchQuery = '';
    document.getElementById('postSearchInput').value = '';
    switchTab('posts');
    renderPosts();
    const card = document.getElementById(`post-card-${id}`);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } else if (action === 'zoom-poster') {
    const p = (STATE.posts || []).find(x => x.id === id);
    openPosterLightbox(p);
  } else if (action === 'download-png') {
    downloadPosterPng(actEl.dataset.url, actEl.dataset.filename);
  } else if (action === 'decide') {
    await handleDecision(id, actEl.dataset.decision);
  } else if (action === 'open-changes') {
    changeRequestPostId = changeRequestPostId === id ? null : id;
    editingPostId = null;
    renderPosts();
  } else if (action === 'cancel-changes') {
    changeRequestPostId = null;
    renderPosts();
  } else if (action === 'pick-reason') {
    const ta = document.getElementById(`chg-${id}`);
    if (ta) {
      const reason = actEl.dataset.reason;
      ta.value = ta.value.trim() ? `${ta.value.trim()}; ${reason}` : reason;
      ta.focus();
    }
  } else if (action === 'submit-changes') {
    const ta = document.getElementById(`chg-${id}`);
    const note = ta ? ta.value.trim() : '';
    if (!note) {
      showToast('Please enter what should be changed');
      return;
    }
    await handleDecision(id, 'changes_requested', note);
  } else if (action === 'copy-post') {
    const p = (STATE.posts || []).find(x => x.id === id);
    if (p) copyText(p.body);
  } else if (action === 'copy-script') {
    const p = (STATE.posts || []).find(x => x.id === id);
    if (p && p.reel_script) copyText(p.reel_script);
  } else if (action === 'start-edit') {
    editingPostId = id;
    changeRequestPostId = null;
    renderPosts();
  } else if (action === 'cancel-edit') {
    editingPostId = null;
    renderPosts();
  } else if (action === 'save-edit') {
    const p = (STATE.posts || []).find(x => x.id === id);
    const ta = document.getElementById(`edit-${id}`);
    if (!p || !ta) return;
    const approveAfterSave = actEl.dataset.approve === 'true';
    try {
      editingPostId = null;
      await apiPost('/api/posts/update', {
        file: p.file,
        id: p.id,
        body: ta.value,
        approveAfterSave
      });
      showToast(approveAfterSave ? 'Caption saved and approved' : 'Caption updated');
    } catch (e) {
      showToast(e.message);
    }
  } else if (action === 'publish-direct') {
    const p = (STATE.posts || []).find(x => x.id === id);
    if (!p) return;
    if (STATE.cloudMode) {
      const savedPin = sessionStorage.getItem(OWNER_PIN_SESSION_KEY);
      if (!savedPin) {
        pendingPinAction = { kind: 'publish', post: p };
        document.getElementById('ownerPinInput').value = '';
        document.getElementById('pinModal').classList.add('open');
        return;
      }
      try {
        await submitDirectPublish(p, savedPin);
        showToast(`${p.id} published directly to ${p.platform}!`);
      } catch (e) {
        showToast(e.message);
      }
    } else {
      try {
        await submitDirectPublish(p, '');
        showToast(`${p.id} published directly to ${p.platform}!`);
      } catch (e) {
        showToast(e.message);
      }
    }
  } else if (action === 'open-publish') {
    publishTarget = (STATE.posts || []).find(x => x.id === id);
    document.getElementById('pubPermalink').value = '';
    document.getElementById('publishModal').classList.add('open');
  } else if (action === 'copy-reply') {
    const ta = document.getElementById(`reply-${id}`);
    if (ta) copyText(ta.value);
  } else if (action === 'mark-answered') {
    const ta = document.getElementById(`reply-${id}`);
    try {
      await apiPost('/api/comments/update', { inbound_id: id, status: 'answered', suggested_reply: ta ? ta.value : '' });
      showToast('Marked as replied');
    } catch (e) {
      showToast(e.message);
    }
  } else if (action === 'jump-platform') {
    filterPlat = actEl.dataset.plat;
    switchTab('posts');
    renderPosts();
  } else if (action === 'seo-done') {
    try {
      await apiPost('/api/seo/update', { id, done: true, status: 'done' });
      showToast(`SEO ${id} marked done`);
    } catch (e) {
      showToast(e.message);
    }
  } else if (action === 'seo-reopen') {
    try {
      await apiPost('/api/seo/update', { id, done: false, status: 'todo' });
      showToast(`SEO ${id} reopened`);
    } catch (e) {
      showToast(e.message);
    }
  } else if (action === 'seo-note') {
    const note = prompt(`Add note for SEO ${id}:`);
    if (!note || !note.trim()) return;
    try {
      await apiPost('/api/seo/update', { id, note });
      showToast('Note saved');
    } catch (e) {
      showToast(e.message);
    }
  }
});

document.getElementById('postSearchInput').addEventListener('input', (ev) => {
  searchQuery = ev.target.value || '';
  renderPosts();
});

document.getElementById('posterModalDownloadBtn').addEventListener('click', () => {
  if (posterLightboxTarget) {
    downloadPosterPng(posterLightboxTarget.url, posterLightboxTarget.filename);
  }
});

document.getElementById('newPostBtn').addEventListener('click', () => {
  document.getElementById('npTime').value = `${STATE ? STATE.today : ''} 18:00`;
  document.getElementById('npBody').value = '';
  document.getElementById('npApproveNow').checked = false;
  document.getElementById('newPostModal').classList.add('open');
});

document.getElementById('saveNewPostBtn').addEventListener('click', async () => {
  const body = document.getElementById('npBody').value.trim();
  if (!body) return showToast('Write post text first');
  try {
    await apiPost('/api/posts/create', {
      platform: document.getElementById('npPlatform').value,
      pillar: document.getElementById('npPillar').value,
      goes_out: document.getElementById('npTime').value.trim(),
      approveNow: document.getElementById('npApproveNow').checked,
      body
    });
    document.getElementById('newPostModal').classList.remove('open');
    switchTab('posts');
    showToast('Draft added to queue');
  } catch (e) {
    showToast(e.message);
  }
});

document.getElementById('confirmPublishBtn').addEventListener('click', async () => {
  if (!publishTarget) return;
  try {
    await apiPost('/api/posts/mark-published', {
      id: publishTarget.id,
      platform: publishTarget.platform,
      destination: publishTarget.destination,
      permalink: document.getElementById('pubPermalink').value.trim() || null,
      first_line: publishTarget.body.split('\n')[0] || '',
      body_chars: publishTarget.characters
    });
    document.getElementById('publishModal').classList.remove('open');
    showToast('Marked as published');
  } catch (e) {
    showToast(e.message);
  }
});

document.getElementById('addCommentBtn').addEventListener('click', () => {
  document.getElementById('cmAuthor').value = '';
  document.getElementById('cmText').value = '';
  document.getElementById('cmReply').value = '';
  document.getElementById('cmLink').value = '';
  document.getElementById('commentModal').classList.add('open');
});

document.getElementById('saveCommentBtn').addEventListener('click', async () => {
  const text = document.getElementById('cmText').value.trim();
  if (!text) return showToast('Enter comment text');
  try {
    await apiPost('/api/comments/add', {
      platform: document.getElementById('cmPlatform').value,
      author: document.getElementById('cmAuthor').value.trim(),
      text,
      suggested_reply: document.getElementById('cmReply').value.trim(),
      link: document.getElementById('cmLink').value.trim()
    });
    document.getElementById('commentModal').classList.remove('open');
    showToast('Comment logged');
  } catch (e) {
    showToast(e.message);
  }
});

async function handleSyncClick() {
  try {
    const res = await apiPost('/api/sync', {});
    showToast(`Synced ${res.postsCount} posts & ${res.artworkCount} artwork file(s)`);
  } catch (e) {
    showToast(e.message);
  }
}

document.getElementById('syncBtn').addEventListener('click', handleSyncClick);
document.getElementById('topSyncBtn').addEventListener('click', handleSyncClick);

document.getElementById('confirmPinBtn').addEventListener('click', async () => {
  const pin = document.getElementById('ownerPinInput').value.trim();
  if (!pin) return showToast('Enter your Owner PIN');
  const action = pendingPinAction;
  pendingPinAction = null;
  document.getElementById('pinModal').classList.remove('open');
  if (!action) return;
  try {
    sessionStorage.setItem(OWNER_PIN_SESSION_KEY, pin);
    if (action.kind === 'publish') {
      await submitDirectPublish(action.post, pin);
      showToast(`${action.post.id} published directly to ${action.post.platform}!`);
    } else {
      await submitVercelDecision(action, pin);
      showToast(`${action.id} saved to GitHub (${action.decision})`);
    }
  } catch (e) {
    showToast(e.message);
  }
});

document.getElementById('recheckConnBtn').addEventListener('click', async () => {
  await loadConnections();
  renderAccounts();
  showToast('Connections re-checked');
});

document.getElementById('refreshBtn').addEventListener('click', async () => {
  await loadState();
  showToast('Refreshed');
});

loadState();
