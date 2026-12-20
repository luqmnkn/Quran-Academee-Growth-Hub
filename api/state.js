import fs from 'fs';
import path from 'path';

export default function handler(req, res) {
  const snapPath = path.join(process.cwd(), 'public', 'data-snapshot.json');
  if (!fs.existsSync(snapPath)) {
    return res.status(200).json({ today: new Date().toISOString().slice(0, 10), lanUrls: [], localUrl: '', stats: {}, channels: [], posts: [], comments: [], seo: { board: { cards: [] }, brief: '' }, runlog: [], cloudMode: true });
  }
  const data = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  data.cloudMode = true;
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(data);
}
