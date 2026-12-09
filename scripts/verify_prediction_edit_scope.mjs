// 粒度验证：预测数据「Excel 导入」与「增删改」两个操作权限相互独立；验证后彻底清理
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

async function makeUser(tag, { canImport, canEdit }) {
  const username = `__pred_scope_${tag}_${Date.now()}`;
  const ins = await q(
    `INSERT INTO conf_user_account
       (username, password_hash, must_change_pwd, role, status, register_source, nickname)
     VALUES (?, NULL, 0, 'user', 1, 'admin', ?)`,
    [username, `pred-scope-${tag}`],
  );
  const uid = Number(ins.insertId);
  created.push(uid);
  await q(`INSERT INTO conf_user_menu_log (user_id, menu_code, action, operator_id) VALUES (?, '*', 'SAVE', NULL)`, [uid]);
  const codes = ['admin.predictions'];
  if (canImport) codes.push('admin.predictions.import');
  if (canEdit) codes.push('admin.predictions.edit');
  await q(
    `INSERT INTO conf_user_menu (user_id, menu_code, created_by) VALUES ?`,
    [codes.map((c) => [uid, c, null])],
  );
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await q(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, last_seen_at, expires_at)
     VALUES (?, ?, '127.0.0.1', 'claude-pred-scope', 'mobile', NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
    [uid, hash],
  );
  return { uid, cookie: `lottery_session=${token}` };
}

try {
  const cases = [
    ['只读', { canImport: false, canEdit: false }],
    ['仅导入', { canImport: true, canEdit: false }],
    ['仅增删改', { canImport: false, canEdit: true }],
    ['导入+增删改', { canImport: true, canEdit: true }],
  ];
  for (const [name, flags] of cases) {
    const u = await makeUser(name, flags);
    const me = await api('/api/auth/me', u.cookie);
    const perms = (me.json?.permissions ?? []).filter((x) => x.startsWith('admin.predictions'));
    const get = await api('/api/admin/predictions?date=2026-11-16', u.cookie);
    const post = await api('/api/admin/predictions', u.cookie, 'POST', {});
    const put = await api('/api/admin/predictions', u.cookie, 'PUT', {});
    const del = await api('/api/admin/predictions', u.cookie, 'DELETE');
    const imp = await api('/api/admin/predictions/import', u.cookie, 'POST', { records: [] });
    console.log(name, 'perms=', perms, 'GET=', get.status, 'POST=', post.status,
      'PUT=', put.status, 'DELETE=', del.status, 'IMPORT=', imp.status);
  }
} finally {
  for (const uid of created) {
    await q(`DELETE FROM conf_user_session WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_menu WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_menu_log WHERE user_id = ?`, [uid]);
    await q(`DELETE FROM conf_user_account WHERE id = ?`, [uid]);
  }
  const [left] = await q(`SELECT COUNT(*) n FROM conf_user_account WHERE username LIKE '__pred_scope_%'`);
  console.log('cleanup temp users remaining:', Number(left.n));
  await conn.end();
}
