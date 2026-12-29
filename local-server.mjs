import http from 'http';
import fs from 'fs';
import path from 'path';
import {
  PORT,
  SOC_ROOT,
  PUBLIC_DIR,
  getLanIps,
  getOverviewPayload,
  setPostDecision,
  updateQueueEntry,
  createNewDraft,
  markPostPublished,
  addComment,
  updateComment,
  updateSeoCard,
  syncSnapshot
} from './lib/hub-store.mjs';
import { buildConnectionsReport } from './api/connections.js';
import { getDirectPlatformRequirements, publishDirect } from './lib/publishers.mjs';

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 2e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/state') {
      return sendJson(res, 200, getOverviewPayload());
    }

    if (req.method === 'GET' && url.pathname === '/api/connections') {
      return sendJson(res, 200, buildConnectionsReport());
    }

    if (req.method === 'POST' && url.pathname === '/api/publish') {
      const { id, platform, caption, image, destination } = await parseBody(req);
      if (!id || !platform) return sendJson(res, 400, { error: 'Post id and platform required' });
      const reqs = getDirectPlatformRequirements(platform);
      if (!reqs.ready) {
        return sendJson(res, 400, {
          error: `Direct publishing for ${platform} is not connected yet. Missing: ${reqs.envNames.join(', ') || reqs.note}`,
          missingEnv: reqs.envNames
        });
      }
      const result = await publishDirect({ platform, caption, image });
      markPostPublished({
        id,
        platform,
        destination: destination || platform,
        permalink: result.permalink || null,
        first_line: String(caption || '').split('\n')[0] || '',
        body_chars: String(caption || '').length
      });
      return sendJson(res, 200, {
        ok: true,
        record: {
          id,
          platform,
          route: 'direct-api',
          external_id: result.externalId || null,
          permalink: result.permalink || null,
          published_at: new Date().toISOString()
        },
        state: getOverviewPayload()
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/sync') {
      const result = syncSnapshot();
      return sendJson(res, 200, { ok: true, ...result, state: getOverviewPayload() });
    }

    if (req.method === 'POST' && url.pathname === '/api/posts/decision') {
      const { file, id, decision, note } = await parseBody(req);
      setPostDecision({ file, id, decision, note });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }

    if (req.method === 'POST' && url.pathname === '/api/posts/update') {
      const { file, id, held, body, approveAfterSave } = await parseBody(req);
      updateQueueEntry(file, id, { held, body, approveAfterSave });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }

    if (req.method === 'POST' && url.pathname === '/api/posts/mark-published') {
      const { id, platform, destination, permalink, first_line, body_chars } = await parseBody(req);
      markPostPublished({ id, platform, destination, permalink, first_line, body_chars });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }

    if (req.method === 'POST' && url.pathname === '/api/posts/create') {
      const payload = await parseBody(req);
      if (!payload.body || !payload.platform) {
        return sendJson(res, 400, { error: 'Platform and body required' });
      }
      const created = createNewDraft(payload);
      return sendJson(res, 200, { ok: true, created, state: getOverviewPayload() });
    }

    if (req.method === 'POST' && url.pathname === '/api/comments/add') {
      const { platform, author, text, suggested_reply, link } = await parseBody(req);
      if (!platform || !text) {
        return sendJson(res, 400, { error: 'Platform and comment text required' });
      }
      addComment({ platform, author, text, suggested_reply, link });
      return sendJson(res, 200, { ok: true, state: getOverviewPayload() });
    }

    if (req.method === 'POST' && url.pathname === '/api/comments/update') {
      const { inbound_id, status, suggested_reply } = await parseBody(req);
      if (!inbound_id) return sendJson(res, 400, { error: 'inbound_id required' });
      updateComment({ inbound_id, status, suggested_reply });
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
      const socArtPath = path.join(SOC_ROOT, 'artwork', safeName);
      const pubArtPath = path.join(PUBLIC_DIR, 'artwork', safeName);
      const artPath = fs.existsSync(socArtPath) ? socArtPath : pubArtPath;
      if (!fs.existsSync(artPath)) return sendJson(res, 404, { error: 'Artwork not found' });
      const ext = path.extname(artPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      return fs.createReadStream(artPath).pipe(res);
    }

    let filePath = path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Quran Academee Growth Hub running:');
  console.log(`  PC:     http://localhost:${PORT}`);
  for (const ip of getLanIps()) {
    console.log(`  Mobile: http://${ip}:${PORT}`);
  }
});
