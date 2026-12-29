const GRAPH_VERSION = 'v21.0';
const DEFAULT_PUBLIC_BASE = 'https://raw.githubusercontent.com/luqmnkn/Quran-Academee-Growth-Hub/main/public';

export function hasEnv(name) {
  return Boolean(process.env[name] && String(process.env[name]).trim().length > 0);
}

export function resolvePublicMediaUrl(imagePathOrUrl) {
  if (!imagePathOrUrl) return null;
  const raw = String(imagePathOrUrl).trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const clean = raw.replace(/^\/+/, '');
  const base = (process.env.PUBLIC_MEDIA_BASE_URL || DEFAULT_PUBLIC_BASE).replace(/\/+$/, '');
  return `${base}/${clean}`;
}

export function getDirectPlatformRequirements(platform) {
  const p = String(platform || '').toLowerCase();
  if (p === 'instagram') {
    return {
      envNames: ['META_ACCESS_TOKEN', 'INSTAGRAM_BUSINESS_ACCOUNT_ID'],
      ready: hasEnv('META_ACCESS_TOKEN') && hasEnv('INSTAGRAM_BUSINESS_ACCOUNT_ID'),
      note: 'Requires a public PNG or JPEG image URL and an Instagram Business/Creator account linked to a Facebook Page.'
    };
  }
  if (p === 'facebook') {
    return {
      envNames: ['META_ACCESS_TOKEN', 'FACEBOOK_PAGE_ID'],
      ready: hasEnv('META_ACCESS_TOKEN') && hasEnv('FACEBOOK_PAGE_ID'),
      note: 'Requires a Meta Page Access Token with pages_manage_posts permission.'
    };
  }
  if (p === 'tiktok') {
    return {
      envNames: ['TIKTOK_ACCESS_TOKEN'],
      ready: hasEnv('TIKTOK_ACCESS_TOKEN'),
      note: 'Uses TikTok Content Posting API v2 with a public image or video URL.'
    };
  }
  if (p === 'youtube') {
    return {
      envNames: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN'],
      ready:
        hasEnv('GOOGLE_OAUTH_CLIENT_ID') &&
        hasEnv('GOOGLE_OAUTH_CLIENT_SECRET') &&
        hasEnv('YOUTUBE_REFRESH_TOKEN'),
      note: 'YouTube Data API v3 requires an MP4/MOV video file for Shorts or videos.'
    };
  }
  if (p === 'linkedin') {
    return {
      envNames: [],
      ready: false,
      note: 'LinkedIn stays Read-Only / Manual for account safety.'
    };
  }
  return {
    envNames: [],
    ready: false,
    note: `Unsupported platform: ${p}`
  };
}

async function publishToFacebook({ caption, imageUrl }) {
  const token = process.env.META_ACCESS_TOKEN;
  const pageId = process.env.FACEBOOK_PAGE_ID;
  if (!token || !pageId) {
    throw new Error('Missing META_ACCESS_TOKEN or FACEBOOK_PAGE_ID in Environment Variables.');
  }

  let endpoint = `https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/feed`;
  const params = new URLSearchParams({ access_token: token });

  if (imageUrl) {
    if (/\.svg(\?|$)/i.test(imageUrl)) {
      throw new Error('Facebook requires a PNG or JPG image, not SVG.');
    }
    endpoint = `https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/photos`;
    params.set('url', imageUrl);
    if (caption) params.set('caption', caption);
  } else {
    if (!caption) throw new Error('Facebook text post requires a caption.');
    params.set('message', caption);
  }

  const res = await fetch(endpoint, { method: 'POST', body: params });
  const data = await res.json();
  if (!res.ok || data.error) {
    const msg = (data.error && data.error.message) || `Facebook API error (${res.status})`;
    throw new Error(msg);
  }

  const postId = data.post_id || data.id || null;
  return {
    externalId: postId,
    permalink: postId ? `https://www.facebook.com/${postId}` : null
  };
}

async function publishToInstagram({ caption, imageUrl }) {
  const token = process.env.META_ACCESS_TOKEN;
  const igUserId = process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
  if (!token || !igUserId) {
    throw new Error('Missing META_ACCESS_TOKEN or INSTAGRAM_BUSINESS_ACCOUNT_ID in Environment Variables.');
  }
  if (!imageUrl) {
    throw new Error('Instagram requires a public PNG or JPG image URL.');
  }
  if (/\.svg(\?|$)/i.test(imageUrl)) {
    throw new Error('Instagram does not accept SVG images. Convert the poster to PNG first.');
  }

  const createParams = new URLSearchParams({
    image_url: imageUrl,
    caption: caption || '',
    access_token: token
  });

  const createRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${igUserId}/media`, {
    method: 'POST',
    body: createParams
  });
  const createData = await createRes.json();
  if (!createRes.ok || !createData.id) {
    const msg = (createData.error && createData.error.message) || `Instagram media container error (${createRes.status})`;
    throw new Error(msg);
  }

  const publishParams = new URLSearchParams({
    creation_id: createData.id,
    access_token: token
  });

  const pubRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${igUserId}/media_publish`, {
    method: 'POST',
    body: publishParams
  });
  const pubData = await pubRes.json();
  if (!pubRes.ok || !pubData.id) {
    const msg = (pubData.error && pubData.error.message) || `Instagram publish error (${pubRes.status})`;
    throw new Error(msg);
  }

  let permalink = null;
  try {
    const infoRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${pubData.id}?fields=permalink&access_token=${encodeURIComponent(token)}`
    );
    const infoData = await infoRes.json();
    if (infoData && infoData.permalink) permalink = infoData.permalink;
  } catch {}

  return {
    externalId: pubData.id,
    permalink
  };
}

async function publishToTikTok({ caption, imageUrl }) {
  const token = process.env.TIKTOK_ACCESS_TOKEN;
  if (!token) {
    throw new Error('Missing TIKTOK_ACCESS_TOKEN in Environment Variables.');
  }
  if (!imageUrl) {
    throw new Error('TikTok direct posting requires a public photo or video URL.');
  }
  if (/\.svg(\?|$)/i.test(imageUrl)) {
    throw new Error('TikTok does not accept SVG images. Use PNG/JPG or MP4.');
  }

  const payload = {
    post_info: {
      title: String(caption || '').slice(0, 150),
      description: String(caption || '').slice(0, 2200),
      privacy_level: 'PUBLIC_TO_EVERYONE',
      disable_comment: false
    },
    source_info: {
      source: 'PULL_FROM_URL',
      photo_cover_index: 0,
      photo_images: [imageUrl]
    },
    post_mode: 'DIRECT_POST',
    media_type: 'PHOTO'
  };

  const res = await fetch('https://open.tiktokapis.com/v2/post/publish/content/init/', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8'
    },
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  if (!res.ok || (data.error && data.error.code && data.error.code !== 'ok')) {
    const msg = (data.error && data.error.message) || `TikTok API error (${res.status})`;
    throw new Error(msg);
  }

  return {
    externalId: (data.data && data.data.publish_id) || null,
    permalink: null
  };
}

async function publishToYouTube() {
  const ready =
    hasEnv('GOOGLE_OAUTH_CLIENT_ID') &&
    hasEnv('GOOGLE_OAUTH_CLIENT_SECRET') &&
    hasEnv('YOUTUBE_REFRESH_TOKEN');
  if (!ready) {
    throw new Error('Missing GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, or YOUTUBE_REFRESH_TOKEN in Environment Variables.');
  }
  throw new Error('YouTube direct upload requires an MP4/MOV video file URL. Copy the caption/script or attach a rendered Short video first.');
}

export async function publishDirect({ platform, caption, image }) {
  const plat = String(platform || '').toLowerCase();
  const imageUrl = resolvePublicMediaUrl(image);

  if (plat === 'linkedin') {
    throw new Error('LinkedIn is kept Read-Only / Manual for account safety.');
  }
  if (plat === 'facebook') {
    return publishToFacebook({ caption, imageUrl });
  }
  if (plat === 'instagram') {
    return publishToInstagram({ caption, imageUrl });
  }
  if (plat === 'tiktok') {
    return publishToTikTok({ caption, imageUrl });
  }
  if (plat === 'youtube') {
    return publishToYouTube({ caption, imageUrl });
  }
  throw new Error(`Direct publishing is not supported for platform: ${plat}`);
}
