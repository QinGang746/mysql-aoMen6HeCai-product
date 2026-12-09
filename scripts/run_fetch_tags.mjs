// 通过真实 API 触发「一键打标」（与页面按钮同代码路径）：登录 → POST /api/system/autofetch/sources/tag。
// 用法：node scripts/run_fetch_tags.mjs   （需本地 dev 服务在 3000 端口运行）
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'Ab123456' }),
});
if (!login.ok) { console.error('login failed', login.status, await login.text()); process.exit(1); }
const cookies = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
const r = await fetch(`${BASE}/api/system/autofetch/sources/tag`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie: cookies }, body: '{}',
});
const d = await r.json().catch(() => ({}));
if (!r.ok) { console.error('tag failed', r.status, d); process.exit(1); }
console.log('打标完成：total', d.total);
console.log(JSON.stringify(d.counts, null, 2));