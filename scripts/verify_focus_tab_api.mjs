// 端到端验证重点推荐页内 Tab 权限（临时插入一个超管会话，验证后删除）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = path.resolve(import.meta.dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}

const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4',
});
const q = async (sql, p = []) => (await conn.query(sql, p))[0];

const token = crypto.randomBytes(32).toString('base64url');
const hash = crypto.createHash('sha256').update(token).digest('hex');
let uid = 0;

async function api(pathname, cookie) {
  const r = await fetch(`http://127.0.0.1:3000${pathname}`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: r.status, json, text };
}

try {
  const [admin] = await q(`SELECT id, username FROM conf_user_account
                            WHERE role='super_admin' AND status=1 AND deleted_at IS NULL ORDER BY id LIMIT 1`);
  if (!admin) throw new Error('没有可用的超级管理员账号');
  uid = admin.id;
  await q(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, last_seen_at, expires_at)
     VALUES (?, ?, '127.0.0.1', 'claude-tab-verify', 'desktop', NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
    [uid, hash],
  );
  const cookie = `lottery_session=${token}`;
  console.log('test user:', admin.username, 'id=', uid);

  const me = await api('/api/auth/me', cookie);
  const perms = me.json?.permissions ?? [];
  console.log('/api/auth/me:', me.status, 'tab perms:', perms.filter((x) => x.startsWith('platform.focus')));

  const menu = await api('/api/config/menus', cookie);
  const focus = menu.json?.groups?.flatMap((g) => g.children).find((c) => c.code === 'platform.focus');
  console.log('/api/config/menus focus tabs:', menu.status, (focus?.tabs ?? []).map((t) => t.code));
  const pred = menu.json?.groups?.flatMap((g) => g.children).find((c) => c.code === 'admin.predictions');
  console.log('/api/config/menus prediction actions:', menu.status, (pred?.actions ?? []).map((a) => a.code));

  for (const tab of ['stats', 'ride', 'view']) {
    const r = await api(`/api/platform/focus?tab=${tab}&date=2026-11-16`, cookie);
    const d = r.json ?? {};
    console.log(`/api/platform/focus?tab=${tab}:`, r.status,
      'date=', d.date, 'drawCount=', d.drawCount,
      'board=', Array.isArray(d.board) ? d.board.length : undefined,
      'channels=', Array.isArray(d.channels) ? d.channels.length : undefined);
  }

  const view = await api('/api/platform/focus/view?date=2026-11-16', cookie);
  console.log('/api/platform/focus/view:', view.status, 'platforms=', view.json?.platforms?.length);

  // 无会话应 401
  const anon = await api('/api/platform/focus?tab=stats&date=2026-11-16', '');
  console.log('anon focus:', anon.status, anon.json?.code);
} finally {
  await q(`DELETE FROM conf_user_session WHERE token_hash = ?`, [hash]);
  const [left] = await q(`SELECT COUNT(*) n FROM conf_user_session WHERE token_hash = ?`, [hash]);
  console.log('cleanup session rows:', Number(left.n));
  await conn.end();
}
