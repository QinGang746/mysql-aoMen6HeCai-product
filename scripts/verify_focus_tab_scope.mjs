// 粒度验证：临时用户只授予「platform.focus + platform.focus.stats」，验证 ride/view 被拒；验证后彻底清理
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
const username = `__tab_scope_test_${Date.now()}`;
let uid = 0;

async function api(pathname, cookie) {
  const r = await fetch(`http://127.0.0.1:3000${pathname}`, { headers: cookie ? { Cookie: cookie } : {} });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: r.status, json };
}

try {
  const ins = await q(
    `INSERT INTO conf_user_account
       (username, password_hash, must_change_pwd, role, status, register_source, nickname)
     VALUES (?, NULL, 0, 'user', 1, 'admin', 'tab-scope-test')`,
    [username],
  );
  uid = Number(ins.insertId);

  await q(`INSERT INTO conf_user_menu_log (user_id, menu_code, action, operator_id) VALUES (?, '*', 'SAVE', NULL)`, [uid]);
  await q(
    `INSERT INTO conf_user_menu (user_id, menu_code, created_by) VALUES (?, 'platform.focus', NULL), (?, 'platform.focus.stats', NULL)`,
    [uid, uid],
  );
  await q(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, last_seen_at, expires_at)
     VALUES (?, ?, '127.0.0.1', 'claude-tab-scope', 'mobile', NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
    [uid, hash],
  );

  const cookie = `lottery_session=${token}`;
  const me = await api('/api/auth/me', cookie);
  const perms = (me.json?.permissions ?? []).filter((x) => x.startsWith('platform.focus'));
  console.log('temp user id:', uid);
  console.log('/api/auth/me:', me.status, 'focus perms:', perms);

  for (const tab of ['stats', 'ride', 'view']) {
    const r = await api(`/api/platform/focus?tab=${tab}&date=2026-11-16`, cookie);
    console.log(`/api/platform/focus?tab=${tab}:`, r.status, r.json?.code ?? 'OK');
  }
  const view = await api('/api/platform/focus/view?date=2026-11-16', cookie);
  console.log('/api/platform/focus/view:', view.status, view.json?.code ?? 'OK');
} finally {
  if (!uid) {
    const [found] = await q(`SELECT id FROM conf_user_account WHERE username = ? LIMIT 1`, [username]);
    if (found) uid = Number(found.id);
  }
  if (uid) {
    await q(`DELETE FROM conf_user_session WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_menu WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_menu_log WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_account WHERE id = ?`, [uid]);
    const [left] = await q(`SELECT COUNT(*) n FROM conf_user_account WHERE id = ?`, [uid]);
    console.log('cleanup temp user rows:', Number(left.n));
  }
  await conn.end();
}
