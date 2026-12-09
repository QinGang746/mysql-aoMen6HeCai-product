// 实测关键接口耗时（mobile 会话，不踢用户 pc 会话）。第一遍含冷编译，第二遍为稳态。
const B = 'http://127.0.0.1:3000';
const l = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'Ab123456', deviceType: 'mobile' }) });
const C = (l.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
const t = async (u) => { const t0 = Date.now(); const r = await fetch(B + u, { headers: { cookie: C } }); const txt = await r.text(); return { ms: Date.now() - t0, status: r.status, kb: Math.round(txt.length / 1024) }; };
const urls = [
  ['/api/auth/me', '/api/auth/me'],
  ['/api/config/menus', '/api/config/menus'],
  ['/api/admin/predictions', '/api/admin/predictions?date=2026-11-26'],
  ['/api/system/insights (main)', '/api/system/insights'],
  ['/insights/smart/signals', '/api/system/insights/smart/signals'],
  ['/decision/pattern', '/api/system/decision/pattern'],
  ['/decision/contrarian', '/api/system/decision/contrarian'],
  ['/decision/kill', '/api/system/decision/kill'],
  ['/platform/rank', '/api/platform/rank'],
  ['/platform/monthly', '/api/platform/monthly'],
  ['/platform/extract', '/api/platform/extract?date=2026-11-26'],
  ['/platform/focus?ride', '/api/platform/focus?tab=ride&date=2026-11-26'],
  ['/autofetch/sources', '/api/system/autofetch/sources'],
  ['/autofetch/monitor', '/api/system/autofetch/monitor'],
  ['/autofetch/daynav', '/api/system/autofetch/daynav'],
  ['/config/platforms', '/api/config/platforms?page=1&pageSize=20'],
];
console.log('--- pass1 (cold) ---');
for (const [n, u] of urls) { try { const r = await t(u); console.log(String(r.ms).padStart(6), 'ms', String(r.kb).padStart(5), 'KB', r.status, n); } catch (e) { console.log('ERR', n, e.message); } }
console.log('--- pass2 (warm) ---');
for (const [n, u] of urls) { try { const r = await t(u); console.log(String(r.ms).padStart(6), 'ms', String(r.kb).padStart(5), 'KB', r.status, n); } catch (e) { console.log('ERR', n, e.message); } }
