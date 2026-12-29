import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  DASH_DIR,
  SOC_ROOT,
  APPROVALS_PATH,
  readApprovals,
  readTextSafe,
  writeFileAtomic,
  parseQueuePosts
} from '../lib/hub-store.mjs';

function runGitPull() {
  try {
    const out = execSync('git pull --ff-only origin main', {
      cwd: DASH_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { ok: true, output: out.trim() };
  } catch (err) {
    return { ok: false, output: (err.stderr || err.message || '').trim() };
  }
}

function syncHoldBox(file, entryId, held) {
  const full = path.join(SOC_ROOT, 'queue', path.basename(file));
  if (!fs.existsSync(full)) return { changed: false, reason: 'queue file missing' };
  const txt = readTextSafe(full);
  const sections = txt.split(/(?=^## )/m);
  let found = false;
  let changed = false;

  const updated = sections.map(sec => {
    if (!sec.startsWith('## ')) return sec;
    if (!sec.includes(`- id: ${entryId}\n`) && !sec.includes(`- id: ${entryId}\r\n`)) return sec;
    found = true;
    const targetBox = held ? '- [x] hold this one' : '- [ ] hold this one';
    if (sec.includes(targetBox)) return sec;
    changed = true;
    return sec.replace(/^- \[[ xX]\] hold this one/m, targetBox);
  });

  if (!found) return { changed: false, reason: 'entry not found' };
  if (changed) writeFileAtomic(full, updated.join(''));
  return { changed, reason: changed ? (held ? 'marked held' : 'unheld') : 'already matches' };
}

const pull = runGitPull();
console.log(pull.ok ? `git pull: ${pull.output}` : `git pull skipped/failed: ${pull.output}`);

const approvals = readApprovals();
const posts = parseQueuePosts();
const byId = new Map(posts.map(p => [p.id, p]));

let changedCount = 0;
const approvedReady = [];
const heldList = [];

for (const [id, rec] of Object.entries(approvals.decisions || {})) {
  const post = byId.get(id);
  const file = (rec && rec.file) || (post && post.file);
  if (!file) {
    console.log(`- ${id}: skipped (no queue file matched)`);
    continue;
  }
  const held = rec.status === 'held' || rec.status === 'changes_requested';
  const res = syncHoldBox(file, id, held);
  if (res.changed) {
    changedCount++;
    console.log(`- ${id} (${file}): ${res.reason} [${rec.status}]`);
  }
  if (rec.status === 'approved') approvedReady.push(`${id} (${file})`);
  if (held) heldList.push(`${id} (${rec.status})`);
}

console.log(`Approvals file: ${APPROVALS_PATH}`);
console.log(`Updated queue files: ${changedCount}`);
console.log(`Owner-approved (ready for publishing once channel is released & connected): ${approvedReady.length ? approvedReady.join(', ') : 'none'}`);
console.log(`Held / changes requested: ${heldList.length ? heldList.join(', ') : 'none'}`);
