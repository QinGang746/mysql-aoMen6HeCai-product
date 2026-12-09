// 验证权限被取消后立即生效（不刷新浏览器、不等待缓存）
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
const created = [];

async function api(pathname, cookie, method = 'GET', body) {
  const r = await fetch(`http://127.0.0.1:3000${pathname}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: r.status, json };
}

async function makeUser(tag, codes) {
  const username = `__revoke_test_${tag}_${Date.now()}`;
  const ins = await q(
    `INSERT INTO conf_user_account
       (username, password_hash, must_change_pwd, role, status, register_source, nickname)
     VALUES (?, NULL, 0, 'user', 1, 'admin', ?)`,
    [username, `revoke-test-${tag}`],
  );
  const uid = Number(ins.insertId);
  created.push(uid);
  await q(`INSERT INTO conf_user_menu_log (user_id, menu_code, action, operator_id) VALUES (?, '*', 'SAVE', NULL)`, [uid]);
  await q(
    `INSERT INTO conf_user_menu (user_id, menu_code, created_by) VALUES ?`,
    [codes.map((c) => [uid, c, null])],
  );
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await q(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, last_seen_at, expires_at)
     VALUES (?, ?, '127.0.0.1', 'claude-revoke-test', 'mobile', NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
    [uid, hash],
  );
  return { uid, cookie: `lottery_session=${token}` };
}

try {
  // 1) 预测数据：先有 edit，接口通过；直接删除 edit 授权后应立即 403
  const a = await makeUser('pred-edit', ['admin.predictions', 'admin.predictions.edit']);
  const beforeEdit = await api('/api/admin/predictions', a.cookie, 'POST', {});
  await q(`DELETE FROM conf_user_menu WHERE user_id = ? AND menu_code = 'admin.predictions.edit'`, [a.uid]);
  const afterEdit = await api('/api/admin/predictions', a.cookie, 'POST', {});
  console.log('prediction edit: before=', beforeEdit.status, 'after revoke=', afterEdit.status);

  // 2) 重点推荐 Tab：先有 stats，接口通过；直接删除 stats 授权后应立即 403
  const b = await makeUser('focus-stats', ['platform.focus', 'platform.focus.stats']);
  const beforeTab = await api('/api/platform/focus?tab=stats&date=2026-11-16', b.cookie);
  await q(`DELETE FROM conf_user_menu WHERE user_id = ? AND menu_code = 'platform.focus.stats'`, [b.uid]);
  const afterTab = await api('/api/platform/focus?tab=stats&date=2026-11-16', b.cookie);
  console.log('focus stats tab: before=', beforeTab.status, 'after revoke=', afterTab.status);
} finally {
  for (const uid of created) {
    await q(`DELETE FROM conf_user_session WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_menu WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_menu_log WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_account WHERE id = ?`, [uid]);
  }
  const [left] = await q(`SELECT COUNT(*) n FROM conf_user_account WHERE username LIKE '__revoke_test_%'`);
  console.log('cleanup temp users remaining:', Number(left.n));
  await conn.end();
}
