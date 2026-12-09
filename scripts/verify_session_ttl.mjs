// 验证登录会话有效期设置：GET/PUT 接口 + 新登录的 expires_at 使用动态值
// 临时用户、会话、登录日志、审计日志在脚本结束时删除
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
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

const base = 'http://127.0.0.1:3000';
const username = '__ttl_verify__';
const password = 'TtlVerify123!';
let sessionId = 0;
let userId = 0;
let superSessionId = 0;
const startedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
const result = {};

async function req(pathname, token, init = {}) {
  const r = await fetch(base + pathname, {
    ...init,
    headers: { ...(init.headers || {}), ...(token ? { cookie: `lottery_session=${token}` } : {}) },
    signal: AbortSignal.timeout(30000),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

try {
  const superRows = await q(`SELECT id FROM conf_user_account WHERE role='super_admin' AND status=1 AND deleted_at IS NULL ORDER BY id LIMIT 1`);
  if (!superRows[0]) throw new Error('no super admin');

  const superToken = crypto.randomBytes(24).toString('hex');
  const superHash = crypto.createHash('sha256').update(superToken).digest('hex');
  const [ss] = await conn.query(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, expires_at)
     VALUES (?, ?, '127.0.0.1', 'ttl-verify', 'desktop', DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
    [superRows[0].id, superHash],
  );
  superSessionId = Number(ss.insertId);

  const before = await req('/api/config/login-check/settings', superToken);
  const putOne = await req('/api/config/login-check/settings', superToken, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionTtlDays: 1 }),
  });
  const afterOne = await req('/api/config/login-check/settings', superToken);

  await conn.query(`DELETE FROM conf_user_session WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [username]);
  await conn.query(`DELETE FROM conf_user_login_log WHERE username = ?`, [username]);
  await conn.query(`DELETE FROM conf_user_account WHERE username = ?`, [username]);
  const hash = await bcrypt.hash(password, 10);
  const [u] = await conn.query(
    `INSERT INTO conf_user_account (username, password_hash, password_changed_at, role, status, is_builtin, nickname, register_source)
     VALUES (?, ?, NOW(), 'user', 1, 0, 'TTL 验证', 'system')`,
    [username, hash],
  );
  userId = Number(u.insertId);

  const login = await req('/api/auth/login', '', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, deviceType: 'desktop' }),
  });
  const session = (await q(
    `SELECT id, TIMESTAMPDIFF(SECOND, created_at, expires_at) AS ttl_seconds
       FROM conf_user_session WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1`,
    [userId],
  ))[0];
  sessionId = Number(session?.id || 0);

  result.before = { status: before.status, days: before.body?.sessionTtlDays };
  result.putOne = { status: putOne.status, days: putOne.body?.sessionTtlDays };
  result.afterOne = { status: afterOne.status, days: afterOne.body?.sessionTtlDays };
  result.login = { status: login.status, ttlSeconds: Number(session?.ttl_seconds || 0) };
} catch (e) {
  result.error = String(e?.message || e);
} finally {
  await conn.query(
    `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
     VALUES ('session_ttl_days', '7', NULL)
     ON DUPLICATE KEY UPDATE setting_value = '7', updated_by = NULL`,
  ).catch(() => {});
  if (sessionId) await conn.query(`DELETE FROM conf_user_session WHERE id = ?`, [sessionId]);
  if (userId) {
    await conn.query(`DELETE FROM conf_user_session WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM conf_user_login_log WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM conf_user_account WHERE id = ?`, [userId]);
  }
  if (superSessionId) await conn.query(`DELETE FROM conf_user_session WHERE id = ?`, [superSessionId]);
  await conn.query(`DELETE FROM conf_user_action_log WHERE action = 'SESSION_TTL' AND created_at >= ?`, [startedAt]).catch(() => {});
  await conn.end();
}

console.log(JSON.stringify(result, null, 2));
