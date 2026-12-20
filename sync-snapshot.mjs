import fs from 'fs';
import path from 'path';

const DASH_DIR = 'C:/AgentOps/dashboard';
const SOC_ART = 'C:/AgentOps/social-media-employee/artwork';
const PUB_ART = path.join(DASH_DIR, 'public', 'artwork');

const res = await fetch('http://localhost:3456/api/state');
if (!res.ok) throw new Error('Start local dashboard server on port 3456 first');
const data = await res.json();
fs.writeFileSync(path.join(DASH_DIR, 'public', 'data-snapshot.json'), JSON.stringify(data, null, 2), 'utf8');

fs.mkdirSync(PUB_ART, { recursive: true });
if (fs.existsSync(SOC_ART)) {
  for (const f of fs.readdirSync(SOC_ART)) {
    const src = path.join(SOC_ART, f);
    if (fs.statSync(src).isFile() && /\.(svg|png|jpg|jpeg|webp)$/i.test(f)) {
      fs.copyFileSync(src, path.join(PUB_ART, f));
    }
  }
}
console.log('Synced live state & artwork into public/data-snapshot.json and public/artwork/ (ready for Vercel deploy)');
