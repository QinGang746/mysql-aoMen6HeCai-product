// 只读验证：临时锁定（locked_until）应显示为「锁定」，并进入状态=3筛选/统计
// 临时账号和会话在脚本结束时删除
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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
const q = async (sql, params = []) => (await conn.query(sql, params))[0];

const username = '__lock_status_verify__';
const base = 'http://127.0.0.1:3000';
let sessionId = 0;
let userId = 0;
const result = {};

async function get(pathname, token) {
  const r = await fetch(base + pathname, {
    headers: { cookie: `lottery_session=${token}` },
    signal: AbortSignal.timeout(30000),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

try {
  const superRows = await q(`SELECT id FROM conf_user_account WHERE role='super_admin' AND status=1 AND deleted_at IS NULL ORDER BY id LIMIT 1`);
  if (!superRows[0]) throw new Error('no super admin');

  await conn.query(`DELETE FROM conf_user_session WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [username]);
  await conn.query(`DELETE FROM conf_user_account WHERE username = ?`, [username]);
  const [u] = await conn.query(
    `INSERT INTO conf_user_account (username, password_hash, role, status, is_builtin, nickname, register_source, login_fail_count, locked_until)
     VALUES (?, NULL, 'user', 1, 0, '临时锁定验证', 'system', 5, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
    [username],
  );
  userId = Number(u.insertId);

  const token = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const [s] = await conn.query(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, expires_at)
     VALUES (?, ?, '127.0.0.1', 'lock-status-verify', 'desktop', DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
    [superRows[0].id, hash],
  );
  sessionId = Number(s.insertId);

  const locked = await get('/api/config/users?status=3', token);
  const normal = await get('/api/config/users?status=1', token);
  const all = await get('/api/config/users', token);
  const hit = (d) => (d.body?.rows || []).find((r) => r.id === userId) || null;

  result.lockedFilter = { status: locked.status, row: hit(locked) };
  result.normalFilter = { status: normal.status, row: hit(normal) };
  result.all = { status: all.status, row: hit(all), counts: all.body?.counts };
} catch (e) {
  result.error = String(e?.message || e);
} finally {
  if (sessionId) await conn.query(`DELETE FROM conf_user_session WHERE id = ?`, [sessionId]);
  if (userId) await conn.query(`DELETE FROM conf_user_account WHERE id = ?`, [userId]);
  await conn.end();
}

console.log(JSON.stringify(result, null, 2));
