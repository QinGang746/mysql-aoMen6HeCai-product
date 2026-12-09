// 登录检查页设计前的补充查看：菜单、账号、活跃会话、近期日志（只读）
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
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true,
});
const q = async (sql, params = []) => (await conn.query(sql, params))[0];

const maskIp = (ip) => {
  if (!ip) return null;
  if (ip.includes(':')) return ip.replace(/:[0-9a-f]+$/i, ':***');
  return ip.replace(/\.\d+$/, '.***');
};

const result = {
  menu: await q(`SELECT code, parent_code, title, path, menu_type, sort_order, status, mobile_visible
                   FROM conf_menu ORDER BY sort_order, id`),
  accounts: await q(`SELECT id, username, nickname, role, status, is_builtin, register_source,
                            last_login_at, last_login_ip, login_fail_count, locked_until,
                            (password_hash IS NOT NULL) has_password, must_change_pwd, deleted_at, created_at
                       FROM conf_user_account ORDER BY id`),
  sessions: (await q(`SELECT s.id, s.user_id, u.username, u.role, s.device_type, s.ip,
                             s.created_at, s.last_seen_at, s.expires_at, s.revoked_at, s.revoke_reason
                        FROM conf_user_session s JOIN conf_user_account u ON u.id = s.user_id
                       ORDER BY s.id DESC LIMIT 40`)).map((r) => ({ ...r, ip: maskIp(r.ip) })),
  loginLogs: (await q(`SELECT id, user_id, username, ip, device_type, result, reason, session_id, duration_ms, created_at
                         FROM conf_user_login_log ORDER BY id DESC LIMIT 60`)).map((r) => ({ ...r, ip: maskIp(r.ip) })),
};

console.log(JSON.stringify(result, null, 2));
await conn.end();
