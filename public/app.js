let STATE = null;
let currentTab = 'brief';
let filterPlat = 'all';
let filterStatus = 'all';
let editingPostId = null;
let publishTarget = null;

const TAB_TITLES = {
  brief: ['Daily Brief', '1-Week Organic Growth Sprint'],
  posts: ['Posts Queue', 'Approve, edit, copy in 1 tap, and mark published'],
  comments: ['Comments & Replies', 'Track every comment and send warm replies'],
  accounts: ['5 Social Accounts', 'Instagram, Facebook, YouTube, TikTok & LinkedIn'],
  seo: ['SEO Tasks', 'Live tasks and morning brief from seo-employee']
};

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2400);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

const CLOUD_KEY = 'qa_growth_hub_cloud_state_v1';

async function apiPost(url, body) {
  if (STATE && STATE.cloudMode) {
    applyCloudMutation(url, body);
    localStorage.setItem(CLOUD_KEY, JSON.stringify(STATE));
    renderAll();
    return { ok: true, state: STATE };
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
    renderAll();
  }
  return data;
}

function applyCloudMutation(url, body) {
  if (url === '/api/posts/update') {
    const p = (STATE.posts || []).find(x => x.id === body.id);
    if (p) {
      if (typeof body.held === 'boolean') { p.held = body.held; p.status = body.held ? 'held' : 'approved'; }
      if (typeof body.body === 'string') { p.body = body.body; p.characters = body.body.length; }
    }
  } else if (url === '/api/posts/mark-published') {
    const p = (STATE.posts || []).find(x => x.id === body.id);
    if (p) { p.status = 'published'; p.permalink = body.permalink || null; }
  } else if (url === '/api/posts/create') {
    STATE.posts = STATE.posts || [];
    STATE.posts.unshift({
      id: 'CLOUD-' + Date.now().toString().slice(-5),
      file: 'cloud',
      platform: body.platform,
      destination: body.platform + '-quranacademee1',
      goes_out: body.goes_out || STATE.today + ' 18:00',
      format: 'post',
      framework: 'short-note',
      pillar: body.pillar || 'p-1',
      characters: body.body.length,
      held: false,
      status: 'approved',
      body: body.body
    });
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
    if (c) { c.status = body.status || 'answered'; if (typeof body.suggested_reply === 'string') c.suggested_reply = body.suggested_reply; }
  } else if (url === '/api/seo/update') {
    const c = ((STATE.seo && STATE.seo.board && STATE.seo.board.cards) || []).find(x => x.id === body.id);
    if (c) {
      if (typeof body.status === 'string') c.status = body.status;
      if (typeof body.done === 'boolean') c.done = body.done;
      if (body.note) { c.notes = c.notes || []; c.notes.push(`${STATE.today} (mobile): ${body.note}`); }
    }
  }
  const posts = STATE.posts || [];
  const comments = STATE.comments || [];
  const cards = (STATE.seo && STATE.seo.board && STATE.seo.board.cards) || [];
  STATE.stats = {
    ...STATE.stats,
    totalDrafts: posts.length,
    readyToPost: posts.filter(p => p.status === 'approved').length,
    heldPosts: posts.filter(p => p.status === 'held').length,
    publishedPosts: posts.filter(p => p.status === 'published').length,
    pendingComments: comments.filter(c => c.status === 'new').length,
    answeredComments: comments.filter(c => c.status === 'answered').length,
    seoTotal: cards.length,
    seoDone: cards.filter(c => c.done || c.status === 'done').length,
    seoBlocked: cards.filter(c => c.status === 'blocked').length
  };
}

async function loadState() {
  try {
    const res = await fetch('/api/state');
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) throw new Error('no-api');
    STATE = await res.json();
  } catch {
    const res = await fetch('/data-snapshot.json');
    STATE = await res.json();
    STATE.cloudMode = true;
  }
  if (STATE && STATE.cloudMode) {
    try {
      const saved = localStorage.getItem(CLOUD_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.today === STATE.today) STATE = parsed;
      }
    } catch {}
  }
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
  const s = STATE.stats;
  document.getElementById('badgePosts').textContent = s.readyToPost;
  document.getElementById('badgeComments').textContent = s.pendingComments;
  document.getElementById('badgeSeo').textContent = s.seoTotal - s.seoDone;
  document.getElementById('todayDatePill').textContent = STATE.today;
  document.getElementById('mobileUrlText').textContent = STATE.lanUrls[0] || STATE.localUrl;

  renderBrief();
  renderPosts();
  renderComments();
  renderAccounts();
  renderSeo();
}

function renderBrief() {
  const s = STATE.stats;
  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Ready to Post</div>
      <div class="kpi-val">${s.readyToPost}</div>
      <div class="kpi-sub">${s.publishedPosts} posted so far</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pending Replies</div>
      <div class="kpi-val">${s.pendingComments}</div>
      <div class="kpi-sub">${s.answeredComments} answered</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">SEO Tasks</div>
      <div class="kpi-val">${s.seoDone}/${s.seoTotal}</div>
      <div class="kpi-sub">${s.seoBlocked} blocked</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Calendar Seeded</div>
      <div class="kpi-val">${s.calendarSeeded}</div>
      <div class="kpi-sub">5 accounts tracked</div>
    </div>
  `;

  const weeklyTarget = 10;
  const doneUnits = s.publishedPosts + s.seoDone + s.answeredComments;
  const pct = Math.min(100, Math.round((doneUnits / weeklyTarget) * 100));
  document.getElementById('sprintPct').textContent = `${pct}%`;
  document.getElementById('sprintBar').style.width = `${pct}%`;
  document.getElementById('sprintMeta').innerHTML = `
    <span>Posts Published: <strong>${s.publishedPosts}</strong></span>
    <span>Drafts Ready: <strong>${s.readyToPost}</strong></span>
    <span>SEO Completed: <strong>${s.seoDone}/${s.seoTotal}</strong></span>
    <span>Mobile URL: <strong>${escapeHtml(STATE.lanUrls[0] || STATE.localUrl)}</strong></span>
  `;

  const items = [];
  if (s.readyToPost > 0) {
    items.push({ kind: 'ok', text: `${s.readyToPost} post(s) approved & ready in Posts Queue. Copy in 1 tap and mark published.` });
  }
  if (s.pendingComments > 0) {
    items.push({ kind: 'warn', text: `${s.pendingComments} incoming comment(s) waiting for your reply.` });
  } else {
    items.push({ kind: 'ok', text: 'No unanswered comments logged right now.' });
  }
  const blockedSeo = (STATE.seo.board.cards || []).filter(c => c.status === 'blocked');
  for (const c of blockedSeo) {
    items.push({ kind: 'danger', text: `SEO ${c.id} blocked: ${c.blocker || c.title}` });
  }
  const nextSeo = (STATE.seo.board.cards || []).filter(c => !c.done && c.status !== 'blocked');
  for (const c of nextSeo.slice(0, 2)) {
    items.push({ kind: 'warn', text: `SEO ${c.id} (${c.status}): ${c.title}` });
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
        <div class="muted small">${escapeHtml(r.period)} | ${escapeHtml((r.notes || '').slice(0, 60))}</div>
      </div>
      <span class="pill ${r.status === 'ok' ? 'pill-emerald' : 'pill-gold'}">${escapeHtml(r.status)}</span>
    </div>
  `).join('') : '<div class="muted small">No run records yet.</div>';
}

function renderPosts() {
  const list = (STATE.posts || []).filter(p => {
    if (filterPlat !== 'all' && p.platform !== filterPlat) return false;
    if (filterStatus !== 'all' && p.status !== filterStatus) return false;
    return true;
  });

  const el = document.getElementById('postList');
  if (!list.length) {
    el.innerHTML = '<div class="empty-state">No posts match this filter. Click "+ New Post" to add one.</div>';
    return;
  }

  el.innerHTML = list.map(p => {
    const isEditing = editingPostId === p.id;
    const statusPill = p.status === 'published'
      ? '<span class="pill pill-emerald">Published</span>'
      : p.held
        ? '<span class="pill pill-danger">Held</span>'
        : '<span class="pill pill-gold">Approved / Ready</span>';
    const platChannel = (STATE.channels || []).find(c => c.id === p.platform);
    const openUrl = platChannel ? platChannel.profile_url : '#';

    const formatLabel = p.format === 'poster'
      ? '<span class="pill pill-emerald">POSTER / PIC</span>'
      : p.format === 'short'
        ? '<span class="pill pill-gold">YT SHORT</span>'
        : p.format === 'reel'
          ? '<span class="pill pill-gold">REEL VIDEO</span>'
          : '<span class="pill pill-neutral">POST</span>';
    const artFile = p.image ? p.image.split('/').pop() : null;
    const posterBlock = artFile
      ? `<div class="poster-preview-wrap">
           <img class="poster-preview" src="/artwork/${escapeHtml(artFile)}" alt="${escapeHtml(p.platform)} poster" />
           <button class="btn btn-outline" onclick="downloadPosterPng('/artwork/${escapeHtml(artFile)}','${escapeHtml(artFile.replace(/\.svg$/i, '.png'))}')">Download Poster PNG</button>
         </div>`
      : '';
    const scriptBlock = p.reel_script
      ? `<div class="script-box">
           <div class="script-label">${p.format === 'short' ? 'YouTube Short Script' : 'Reel Video Script'}</div>
           <div>${escapeHtml(p.reel_script)}</div>
         </div>`
      : '';

    return `
      <div class="post-card">
        <div class="post-top">
          <div class="post-tags">
            <span class="pill pill-emerald">${escapeHtml(p.platform.toUpperCase())}</span>
            ${formatLabel}
            ${statusPill}
            <span class="pill pill-neutral">${escapeHtml(p.pillar || 'general')}</span>
            <span class="pill pill-neutral">${escapeHtml(p.framework)}</span>
          </div>
          <div class="muted small">${escapeHtml(p.goes_out)} | ${p.characters} chars</div>
        </div>

        ${posterBlock}
        ${scriptBlock}

        ${isEditing
          ? `<textarea class="post-editor" id="edit-${escapeHtml(p.id)}">${escapeHtml(p.body)}</textarea>`
          : `<div class="post-body-box">${escapeHtml(p.body)}</div>`
        }

        <div class="action-row">
          ${isEditing
            ? `<button class="btn btn-primary" onclick="saveEdit('${escapeHtml(p.file)}','${escapeHtml(p.id)}')">Save Text</button>
               <button class="btn btn-ghost" onclick="cancelEdit()">Cancel</button>`
            : `<button class="btn btn-primary" onclick="copyPost('${escapeHtml(p.id)}')">Copy Caption</button>
               ${p.reel_script ? `<button class="btn btn-outline" onclick="copyScript('${escapeHtml(p.id)}')">Copy Script</button>` : ''}
               <a class="btn btn-outline" href="${escapeHtml(openUrl)}" target="_blank" rel="noopener">Open ${escapeHtml(p.platform)}</a>
               ${p.status !== 'published'
                 ? `<button class="btn ${p.held ? 'btn-primary' : 'btn-warn'}" onclick="toggleHold('${escapeHtml(p.file)}','${escapeHtml(p.id)}',${!p.held})">${p.held ? 'Approve Post' : 'Hold Post'}</button>
                    <button class="btn btn-outline" onclick="startEdit('${escapeHtml(p.id)}')">Edit</button>
                    <button class="btn btn-outline" onclick="openPublishModal('${escapeHtml(p.id)}')">Mark Posted</button>`
                 : (p.permalink ? `<a class="btn btn-outline" href="${escapeHtml(p.permalink)}" target="_blank">View Live</a>` : '')
               }`
          }
        </div>
      </div>
    `;
  }).join('');
}

window.copyPost = (id) => {
  const p = (STATE.posts || []).find(x => x.id === id);
  if (p) copyText(p.body);
};

window.copyScript = (id) => {
  const p = (STATE.posts || []).find(x => x.id === id);
  if (p && p.reel_script) copyText(p.reel_script);
};

window.downloadPosterPng = (svgUrl, filename) => {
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
};

window.startEdit = (id) => { editingPostId = id; renderPosts(); };
window.cancelEdit = () => { editingPostId = null; renderPosts(); };

window.saveEdit = async (file, id) => {
  const ta = document.getElementById(`edit-${id}`);
  if (!ta) return;
  try {
    editingPostId = null;
    await apiPost('/api/posts/update', { file, id, body: ta.value });
    showToast('Post updated');
  } catch (e) { showToast(e.message); }
};

window.toggleHold = async (file, id, held) => {
  try {
    await apiPost('/api/posts/update', { file, id, held });
    showToast(held ? 'Post put on Hold' : 'Post Approved');
  } catch (e) { showToast(e.message); }
};

window.openPublishModal = (id) => {
  publishTarget = (STATE.posts || []).find(x => x.id === id);
  document.getElementById('pubPermalink').value = '';
  document.getElementById('publishModal').classList.add('open');
};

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
          <span class="pill pill-emerald">${escapeHtml((c.platform || '').toUpperCase())}</span>
          <span class="pill ${c.status === 'answered' ? 'pill-emerald' : 'pill-gold'}">${escapeHtml(c.status || 'new')}</span>
          <strong>${escapeHtml(c.author || 'Follower')}</strong>
        </div>
        <span class="muted small">${escapeHtml(c.captured_on || '')}</span>
      </div>
      <div class="post-body-box"><strong>Comment:</strong> ${escapeHtml(c.text)}</div>
      <label class="field" style="margin-bottom:10px;">
        <span>Reply Draft</span>
        <textarea id="reply-${escapeHtml(c.inbound_id)}" rows="2">${escapeHtml(c.suggested_reply || '')}</textarea>
      </label>
      <div class="action-row">
        <button class="btn btn-primary" onclick="copyReply('${escapeHtml(c.inbound_id)}')">Copy Reply</button>
        ${c.link ? `<a class="btn btn-outline" href="${escapeHtml(c.link)}" target="_blank">Open Thread</a>` : ''}
        ${c.status !== 'answered'
          ? `<button class="btn btn-outline" onclick="markAnswered('${escapeHtml(c.inbound_id)}')">Mark Replied</button>`
          : ''
        }
      </div>
    </div>
  `).join('');
}

window.copyReply = (id) => {
  const ta = document.getElementById(`reply-${id}`);
  if (ta) copyText(ta.value);
};

window.markAnswered = async (inbound_id) => {
  const ta = document.getElementById(`reply-${inbound_id}`);
  try {
    await apiPost('/api/comments/update', { inbound_id, status: 'answered', suggested_reply: ta ? ta.value : '' });
    showToast('Marked as replied');
  } catch (e) { showToast(e.message); }
};

function renderAccounts() {
  const el = document.getElementById('accountGrid');
  el.innerHTML = (STATE.channels || []).map(ch => {
    const count = (STATE.posts || []).filter(p => p.platform === ch.id).length;
    const isReadOnly = ch.read_only === 'always';
    return `
      <div class="account-card">
        <div class="card-head">
          <h3>${escapeHtml(ch.name)}</h3>
          <span class="pill ${isReadOnly ? 'pill-gold' : 'pill-emerald'}">${isReadOnly ? 'Read-Only' : 'Active'}</span>
        </div>
        <div class="account-meta">
          <div><strong>Default Time:</strong> ${escapeHtml(ch.default_time || 'n/a')}</div>
          <div><strong>Allow List:</strong> ${ch.allow_list.length ? escapeHtml(ch.allow_list.join(', ')) : 'Empty (Manual Queue Mode)'}</div>
          <div><strong>Drafts in Queue:</strong> ${count}</div>
        </div>
        <div class="action-row">
          <a class="btn btn-primary" href="${escapeHtml(ch.profile_url)}" target="_blank" rel="noopener">Open Profile</a>
          <button class="btn btn-outline" onclick="jumpToPlatform('${escapeHtml(ch.id)}')">View Posts</button>
        </div>
      </div>
    `;
  }).join('');
}

window.jumpToPlatform = (plat) => {
  filterPlat = plat;
  document.querySelectorAll('#platformFilters .chip').forEach(c => c.classList.toggle('active', c.dataset.plat === plat));
  switchTab('posts');
  renderPosts();
};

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
        ${(c.notes && c.notes.length) ? `<div class="small" style="margin-bottom:10px;background:var(--bg);padding:8px 10px;border-radius:8px;">${c.notes.map(n => escapeHtml(n)).join('<br>')}</div>` : ''}
        <div class="action-row">
          ${!(c.done || c.status === 'done')
            ? `<button class="btn btn-primary" onclick="markSeoDone('${escapeHtml(c.id)}')">Mark Done</button>`
            : `<button class="btn btn-outline" onclick="reopenSeo('${escapeHtml(c.id)}')">Reopen</button>`
          }
          <button class="btn btn-outline" onclick="addSeoNote('${escapeHtml(c.id)}')">+ Add Note</button>
        </div>
      </div>
    `;
  }).join('');
}

window.markSeoDone = async (id) => {
  try {
    await apiPost('/api/seo/update', { id, done: true, status: 'done' });
    showToast(`SEO ${id} marked done`);
  } catch (e) { showToast(e.message); }
};

window.reopenSeo = async (id) => {
  try {
    await apiPost('/api/seo/update', { id, done: false, status: 'todo' });
    showToast(`SEO ${id} reopened`);
  } catch (e) { showToast(e.message); }
};

window.addSeoNote = async (id) => {
  const note = prompt(`Add note for SEO ${id}:`);
  if (!note || !note.trim()) return;
  try {
    await apiPost('/api/seo/update', { id, note });
    showToast('Note saved');
  } catch (e) { showToast(e.message); }
};

document.querySelectorAll('.nav-btn, .mnav-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.querySelectorAll('#platformFilters .chip').forEach(btn => {
  btn.addEventListener('click', () => {
    filterPlat = btn.dataset.plat;
    document.querySelectorAll('#platformFilters .chip').forEach(b => b.classList.toggle('active', b === btn));
    renderPosts();
  });
});

document.querySelectorAll('#statusFilters .chip').forEach(btn => {
  btn.addEventListener('click', () => {
    filterStatus = btn.dataset.st;
    document.querySelectorAll('#statusFilters .chip').forEach(b => b.classList.toggle('active', b === btn));
    renderPosts();
  });
});

document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => document.getElementById(btn.dataset.close).classList.remove('open'));
});

document.getElementById('newPostBtn').addEventListener('click', () => {
  document.getElementById('npTime').value = `${STATE ? STATE.today : ''} 18:00`;
  document.getElementById('npBody').value = '';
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
      body
    });
    document.getElementById('newPostModal').classList.remove('open');
    switchTab('posts');
    showToast('Draft added to queue');
  } catch (e) { showToast(e.message); }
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
  } catch (e) { showToast(e.message); }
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
  } catch (e) { showToast(e.message); }
});

document.getElementById('refreshBtn').addEventListener('click', async () => {
  await loadState();
  showToast('Refreshed');
});

loadState();
