// 只读验证：管理员 / 普通用户未手工配置时的默认权限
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
const base = 'http://127.0.0.1:3000';
let superSessionId = 0;
const tempIds = [];

async function get(pathname, token) {
  const r = await fetch(base + pathname, { headers: { cookie: `lottery_session=${token}` }, signal: AbortSignal.timeout(30000) });
  return { status: r.status, body: await r.json().catch(() => null) };
}

const result = {};
try {
  const superRows = await q(`SELECT id FROM conf_user_account WHERE role='super_admin' AND status=1 AND deleted_at IS NULL ORDER BY id LIMIT 1`);
  if (!superRows[0]) throw new Error('no super admin');
  const token = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const [ss] = await conn.query(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, expires_at)
     VALUES (?, ?, '127.0.0.1', 'default-grants-verify', 'desktop', DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
    [superRows[0].id, hash],
  );
  superSessionId = Number(ss.insertId);

  for (const [role, name] of [['admin', '__default_admin_verify__'], ['user', '__default_user_verify__']]) {
    await conn.query(`DELETE FROM conf_user_session WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [name]);
    await conn.query(`DELETE FROM conf_user_menu_log WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [name]);
    await conn.query(`DELETE FROM conf_user_menu WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [name]);
    await conn.query(`DELETE FROM conf_user_system_menu WHERE user_id IN (SELECT id FROM conf_user_account WHERE username = ?)`, [name]);
    await conn.query(`DELETE FROM conf_user_account WHERE username = ?`, [name]);
    const [u] = await conn.query(
      `INSERT INTO conf_user_account (username, password_hash, role, status, is_builtin, nickname, register_source)
       VALUES (?, NULL, ?, 1, 0, ?, 'system')`,
      [name, role, `默认权限验证-${role}`],
    );
    const id = Number(u.insertId);
    tempIds.push(id);
    const gr = await get(`/api/config/users/${id}/menus`, token);
    const codes = gr.body?.menuCodes || [];
    result[role] = {
      status: gr.status,
      count: codes.length,
      hasDashboard: codes.includes('dashboard.home'),
      hasConfigPermissions: codes.includes('config.permissions'),
      hasConfigUsers: codes.includes('config.users'),
      hasAdminPredictions: codes.includes('admin.predictions'),
      hasLoginCheck: codes.includes('config.loginCheck'),
      codes,
    };
  }
} catch (e) {
  result.error = String(e?.message || e);
} finally {
  if (superSessionId) await conn.query(`DELETE FROM conf_user_session WHERE id = ?`, [superSessionId]);
  for (const id of tempIds) {
    await conn.query(`DELETE FROM conf_user_session WHERE user_id = ?`, [id]);
    await conn.query(`DELETE FROM conf_user_menu_log WHERE user_id = ?`, [id]);
    await conn.query(`DELETE FROM conf_user_menu WHERE user_id = ?`, [id]);
    await conn.query(`DELETE FROM conf_user_system_menu WHERE user_id = ?`, [id]);
    await conn.query(`DELETE FROM conf_user_account WHERE id = ?`, [id]);
  }
  await conn.end();
}
console.log(JSON.stringify(result, null, 2));
