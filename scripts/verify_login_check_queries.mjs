// 验证登录检查接口里的 SQL（只读）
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
const q = async (sql, p = []) => (await conn.query(sql, p))[0];

try {
  const summaryQueries = {
    today: `SELECT SUM(result='SUCCESS') success, SUM(result='FAIL') fail, COUNT(*) total FROM conf_user_login_log WHERE created_at >= CURDATE() AND created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)`,
    last7d: `SELECT SUM(result='SUCCESS') success, SUM(result='FAIL') fail, COUNT(*) total FROM conf_user_login_log WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)`,
    last24h: `SELECT SUM(result='FAIL') fail, COUNT(DISTINCT CASE WHEN result='FAIL' THEN ip END) ips, COUNT(DISTINCT CASE WHEN result='FAIL' THEN username END) users FROM conf_user_login_log WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`,
    sessions: `SELECT COUNT(*) total, SUM(revoked_at IS NULL AND expires_at > NOW()) online, SUM(revoked_at IS NULL AND expires_at > NOW() AND last_seen_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)) active_now, SUM(revoked_at IS NULL AND expires_at > NOW() AND last_seen_at < DATE_SUB(NOW(), INTERVAL 2 HOUR)) idle, SUM(revoked_at IS NULL AND expires_at <= NOW()) expired_unrevoked FROM conf_user_session`,
    accounts: `SELECT COUNT(*) total, SUM(status=1) normal, SUM(status=0) disabled, SUM(status=2) pending, SUM(status=3 OR (locked_until IS NOT NULL AND locked_until > NOW())) locked, SUM(password_hash IS NULL) no_password, SUM(must_change_pwd=1) must_change FROM conf_user_account WHERE deleted_at IS NULL`,
    multiSessions: `SELECT u.username, s.device_type, COUNT(*) n FROM conf_user_session s JOIN conf_user_account u ON u.id = s.user_id WHERE s.revoked_at IS NULL AND s.expires_at > NOW() GROUP BY s.user_id, s.device_type HAVING COUNT(*) > 1 ORDER BY n DESC LIMIT 10`,
    highFailUsers: `SELECT username, COUNT(*) n FROM conf_user_login_log WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR) GROUP BY username HAVING COUNT(*) >= 5 ORDER BY n DESC LIMIT 10`,
    highFailIps: `SELECT ip, COUNT(*) n FROM conf_user_login_log WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR) AND ip IS NOT NULL AND ip <> '' GROUP BY ip HAVING COUNT(*) >= 10 ORDER BY n DESC LIMIT 10`,
    lockedAccounts: `SELECT id, username, status, locked_until FROM conf_user_account WHERE deleted_at IS NULL AND (status=3 OR (locked_until IS NOT NULL AND locked_until > NOW())) ORDER BY locked_until DESC LIMIT 10`,
    deviceUnknown: `SELECT COUNT(*) n FROM conf_user_login_log WHERE device_type IS NULL OR device_type = ''`,
  };
  console.log('== summary ==');
  for (const [k, sql] of Object.entries(summaryQueries)) console.log(k, JSON.stringify(await q(sql)));

  console.log('\n== accounts ==');
  const accWhere = 'a.deleted_at IS NULL';
  console.log('count', JSON.stringify(await q(`SELECT COUNT(*) total FROM conf_user_account a WHERE ${accWhere}`)));
  const accRows = await q(
    `SELECT a.id, a.username, a.nickname, a.role, a.status, a.is_builtin, a.must_change_pwd,
            (a.password_hash IS NOT NULL) AS has_password, a.last_login_at, a.last_login_ip,
            a.login_fail_count, a.locked_until,
            (a.locked_until IS NOT NULL AND a.locked_until > NOW()) AS is_locked, a.remark, a.created_at,
            (SELECT COUNT(*) FROM conf_user_session s WHERE s.user_id = a.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_sessions
       FROM conf_user_account a WHERE ${accWhere}
      ORDER BY FIELD(a.role, 'super_admin', 'admin', 'user'), a.id LIMIT ? OFFSET ?`, [20, 0]);
  console.log('rows', accRows.length, JSON.stringify(accRows[0]));

  console.log('\n== logs ==');
  console.log('count', JSON.stringify(await q(`SELECT COUNT(*) total FROM conf_user_login_log WHERE 1=1`)));
  const logRows = await q(
    `SELECT id, user_id, username, ip, device_type, result, reason, session_id, duration_ms, user_agent, created_at
       FROM conf_user_login_log WHERE 1=1 ORDER BY id DESC LIMIT ? OFFSET ?`, [20, 0]);
  console.log('rows', logRows.length, JSON.stringify(logRows[0]));

  for (const state of ['active', 'history']) {
    console.log(`\n== sessions (${state}) ==`);
    const cond = state === 'history'
      ? '(s.revoked_at IS NOT NULL OR s.expires_at <= NOW())'
      : '(s.revoked_at IS NULL AND s.expires_at > NOW())';
    console.log('count', JSON.stringify(await q(`SELECT COUNT(*) total FROM conf_user_session s JOIN conf_user_account u ON u.id = s.user_id WHERE ${cond}`)));
    const rows = await q(
      `SELECT s.id, s.user_id, u.username, u.nickname, u.role, s.device_type, s.ip,
              s.created_at, s.last_seen_at, s.expires_at, s.revoked_at, s.revoke_reason,
              CASE WHEN s.revoked_at IS NOT NULL THEN 'revoked'
                   WHEN s.expires_at <= NOW() THEN 'expired'
                   WHEN s.expires_at <= DATE_ADD(NOW(), INTERVAL 24 HOUR) THEN 'expiring'
                   WHEN s.last_seen_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR) THEN 'active'
                   ELSE 'idle' END AS state
         FROM conf_user_session s JOIN conf_user_account u ON u.id = s.user_id
        WHERE ${cond} ORDER BY s.id DESC LIMIT ? OFFSET ?`, [20, 0]);
    console.log('rows', rows.length, JSON.stringify(rows[0]));
  }

  console.log('\n== account detail (id=1) ==');
  const acc = await q(
    `SELECT a.id, a.username, a.nickname, a.role, a.status, a.is_builtin, a.must_change_pwd,
            (a.password_hash IS NOT NULL) AS has_password, a.last_login_at, a.last_login_ip,
            a.login_fail_count, a.locked_until,
            (a.locked_until IS NOT NULL AND a.locked_until > NOW()) AS is_locked, a.remark, a.created_at,
            (SELECT COUNT(*) FROM conf_user_session s WHERE s.user_id = a.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_sessions
       FROM conf_user_account a WHERE a.id = ? AND a.deleted_at IS NULL LIMIT 1`, [1]);
  console.log('account', JSON.stringify(acc[0]));
  console.log('logs', (await q(`SELECT id, user_id, username, ip, device_type, result, reason, session_id, duration_ms, user_agent, created_at FROM conf_user_login_log WHERE user_id = ? OR username = ? ORDER BY id DESC LIMIT 10`, [1, acc[0].username])).length);
  console.log('sessions', (await q(`SELECT s.id, s.device_type, s.ip, s.created_at, s.last_seen_at, s.expires_at, s.revoked_at, s.revoke_reason, CASE WHEN s.revoked_at IS NOT NULL THEN 'revoked' WHEN s.expires_at <= NOW() THEN 'expired' WHEN s.expires_at <= DATE_ADD(NOW(), INTERVAL 24 HOUR) THEN 'expiring' WHEN s.last_seen_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR) THEN 'active' ELSE 'idle' END AS state FROM conf_user_session s WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 10`, [1])).length);
} finally {
  await conn.end();
}
