import { syncSnapshot } from './lib/hub-store.mjs';

const result = syncSnapshot();
console.log(
  `Synced ${result.postsCount} posts and ${result.artworkCount} artwork file(s) into public/data-snapshot.json and public/artwork/ at ${result.synced_at}`
);
