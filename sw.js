/* 즉문즉설 service worker — app shell offline cache + optional user-requested audio cache (jm-audio-v1).
 * 오디오는 사용자가 저장을 누르거나(자동 저장 포함) 받은 회차만 캐시되며, 캐시는 앱 셸 업데이트 때 지워지지 않습니다.
 * 캐시된 회차는 <audio>의 Range 요청에도 206 Partial Content로 응답해 오프라인 탐색(seek)을 지원합니다.
 */
const VERSION = 'jeukmun-v1.0.2';
const SHELL_CACHE = 'jm-shell-' + VERSION;
const IMG_CACHE = 'jm-img-v1';
const AUDIO_CACHE = 'jm-audio-v1';

const CORE = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './episodes.json',
  './manifest.webmanifest',
  './assets/fonts/Pretendard.subset.woff2',
  './assets/fonts/GowunBatang-Regular.subset.woff2',
  './assets/fonts/GowunBatang-Bold.subset.woff2',
  './assets/icons/favicon-64.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-512-maskable.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((k) => {
      if (k.startsWith('jm-shell-') && k !== SHELL_CACHE) return caches.delete(k);
      return null;
    }))).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'CLEAR_AUDIO') event.waitUntil(caches.delete(AUDIO_CACHE));
});

function isAudioHost(host) {
  return host === 'traffic.libsyn.com' || host === 'content.libsyn.com';
}

function parseRange(header, size) {
  // returns {start, end} or null
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') {
    const suffix = parseInt(m[2], 10);
    if (!suffix) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === '' ? size - 1 : parseInt(m[2], 10);
  }
  if (isNaN(start) || isNaN(end) || start > end || start >= size) return { invalid: true };
  end = Math.min(end, size - 1);
  return { start, end };
}

async function serveAudio(request) {
  const cache = await caches.open(AUDIO_CACHE);
  let cached = null;
  try { cached = await cache.match(request.url); } catch (e) {}
  if (!cached) {
    // 아직 저장되지 않은 회차: Libsyn 302 리다이렉트를 그대로 넘기면 Chrome 미디어 스택이
    // Range 요청(탐색)을 ERR_ABORTED로 끊는 경우가 있어, 최종 응답을 깨끗한 Response로 다시 감싸 돌려준다.
    try {
      const range = request.headers.get('range');
      const opt = { mode: 'cors', credentials: 'omit', cache: 'no-store' };
      if (range) opt.headers = { Range: range };
      const res = await fetch(request.url, opt);
      const h = new Headers();
      ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'access-control-allow-origin', 'access-control-expose-headers'].forEach((k) => {
        const v = res.headers.get(k);
        if (v) h.set(k, v);
      });
      if (!h.has('access-control-allow-origin')) h.set('Access-Control-Allow-Origin', '*');
      if (!h.has('access-control-expose-headers')) h.set('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
      if (!h.has('accept-ranges')) h.set('Accept-Ranges', 'bytes');
      if (res.status === 200 || res.status === 206) {
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
      }
      return res;
    } catch (e) {
      return new Response('회차가 오프라인 저장되지 않았어요.', { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  }
  const blob = await cached.blob();
  const size = blob.size;
  const baseHeaders = {
    'Content-Type': 'audio/mpeg',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    // <audio crossOrigin="anonymous"> 로 재생하는 페이지가 캐시 응답도 CORS 허용으로 받도록
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
  };
  const rangeHeader = request.headers.get('range');
  if (rangeHeader) {
    const r = parseRange(rangeHeader, size);
    if (!r) return new Response(blob, { status: 200, headers: Object.assign({ 'Content-Length': String(size) }, baseHeaders) });
    if (r.invalid) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    const slice = blob.slice(r.start, r.end + 1, 'audio/mpeg');
    return new Response(slice, {
      status: 206,
      statusText: 'Partial Content',
      headers: Object.assign({
        'Content-Length': String(slice.size),
        'Content-Range': 'bytes ' + r.start + '-' + r.end + '/' + size
      }, baseHeaders)
    });
  }
  return new Response(blob, { status: 200, headers: Object.assign({ 'Content-Length': String(size) }, baseHeaders) });
}

async function networkFirst(request, cacheKey, timeoutMs) {
  const cache = await caches.open(SHELL_CACHE);
  const key = cacheKey || request;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 4000);
    const res = await fetch(request, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res && res.ok) cache.put(key, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    throw e;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok && new URL(request.url).origin === self.location.origin) {
    cache.put(request, res.clone()).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  if (isAudioHost(url.hostname)) {
    event.respondWith(serveAudio(req));
    return;
  }
  if (url.hostname === 'static.libsyn.com') {
    event.respondWith((async () => {
      const cache = await caches.open(IMG_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
        return res;
      } catch (e) {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;

  const path = url.pathname;
  if (path.endsWith('/episodes.json')) {
    event.respondWith(networkFirst(req, './episodes.json', 4500).catch(() => caches.match('./episodes.json')));
    return;
  }
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch (e) {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match('./index.html')) || (await cache.match('./')) || new Response('오프라인', { status: 503 });
      }
    })());
    return;
  }
  event.respondWith(cacheFirst(req).catch(() => caches.match(req, { ignoreSearch: true })));
});
