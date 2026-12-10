/* 数据看板 PWA Service Worker
 * 只缓存静态资源与离线页；绝不缓存 /api 响应或登录后的 HTML，避免跨账号数据串用。
 * 升级部署时修改 CACHE 版本号即可清理旧缓存。
 */
const CACHE = 'dashboard-static-v2';
const OFFLINE = '/offline.html';
const PRECACHE = [OFFLINE, '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('dashboard-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isStaticAsset(pathname) {
  return pathname.startsWith('/_next/static/')
    || pathname.startsWith('/icons/')
    || /\.(?:css|js|mjs|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|otf)$/i.test(pathname);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // API 永远走网络，避免不同账号/权限下读到缓存数据
  if (url.pathname.startsWith('/api/')) return;

  // 页面导航：网络优先，离线时显示独立离线页
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match(OFFLINE).then((r) => r || new Response('当前离线，请检查网络。', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }))),
    );
    return;
  }

  if (!isStaticAsset(url.pathname)) return;

  // 静态资源：缓存优先，同时后台更新
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          void caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    }),
  );
});
