// 一次性查看登录相关表结构与数据规模（只读，不打印密码/哈希/token）
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = path.resolve(import.meta.dirname, '..');
const envFile = path.join(root, '.env.local');
const env = {};
for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}

const conn = await mysql.createConnection({
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
  dateStrings: true,
});

async function q(sql, params = []) {
  const [rows] = await conn.query(sql, params);
  return rows;
}

const out = (title, data) => {
  console.log(`\n===== ${title} =====`);
  console.log(typeof data === 'string' ? data : JSON.stringify(data, null, 2));
};

try {
  out('库信息', await q('SELECT DATABASE() db, VERSION() version, NOW() now'));

  const tables = await q("SHOW TABLES LIKE 'conf_%'");
  out('conf_* 表', tables.map((r) => Object.values(r)[0]));

  for (const t of ['conf_user_account', 'conf_user_login_log', 'conf_user_session', 'conf_menu', 'conf_user_menu', 'conf_user_menu_log']) {
    try {
      const [row] = await q(`SHOW CREATE TABLE \`${t}\``);
      out(`表结构 ${t}`, row['Create Table']);
    } catch (e) {
      out(`表结构 ${t}`, `不存在或读取失败：${e.message}`);
    }
  }

  out('账号统计', await q(`
    SELECT COUNT(*) total,
           SUM(deleted_at IS NULL) active_rows,
           SUM(deleted_at IS NOT NULL) deleted,
           SUM(deleted_at IS NULL AND status = 0) status_disabled,
           SUM(deleted_at IS NULL AND status = 1) status_normal,
           SUM(deleted_at IS NULL AND status = 2) status_pending,
           SUM(deleted_at IS NULL AND status = 3) status_locked,
           SUM(deleted_at IS NULL AND locked_until IS NOT NULL AND locked_until > NOW()) actually_locked,
           SUM(deleted_at IS NULL AND password_hash IS NULL) no_password,
           SUM(deleted_at IS NULL AND must_change_pwd = 1) must_change_pwd
    FROM conf_user_account`));

  out('账号角色分布', await q(`SELECT role, COUNT(*) n FROM conf_user_account WHERE deleted_at IS NULL GROUP BY role`));

  out('登录日志规模', await q(`SELECT COUNT(*) total, MIN(created_at) earliest, MAX(created_at) latest FROM conf_user_login_log`));

  out('登录结果分布', await q(`
    SELECT result, COUNT(*) n, ROUND(COUNT(*) * 100 / SUM(COUNT(*)) OVER (), 2) pct
    FROM conf_user_login_log GROUP BY result`));

  out('失败原因分布', await q(`
    SELECT IFNULL(reason,'(null)') reason, COUNT(*) n
    FROM conf_user_login_log WHERE result = 'FAIL'
    GROUP BY reason ORDER BY n DESC`));

  out('设备类型分布', await q(`
    SELECT IFNULL(device_type,'(null)') device_type, result, COUNT(*) n
    FROM conf_user_login_log GROUP BY device_type, result ORDER BY n DESC`));

  out('近 7 天每日登录', await q(`
    SELECT DATE(created_at) d,
           SUM(result='SUCCESS') ok,
           SUM(result='FAIL') fail,
           COUNT(*) total
    FROM conf_user_login_log
    WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
    GROUP BY DATE(created_at) ORDER BY d`));

  out('失败最多的登录名（近 30 天）', await q(`
    SELECT username, COUNT(*) n
    FROM conf_user_login_log
    WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
    GROUP BY username ORDER BY n DESC LIMIT 10`));

  out('失败最多的 IP（近 30 天，末段打码）', (await q(`
    SELECT ip, COUNT(*) n
    FROM conf_user_login_log
    WHERE result='FAIL' AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) AND ip IS NOT NULL
    GROUP BY ip ORDER BY n DESC LIMIT 10`)).map((r) => ({ ...r, ip: String(r.ip).replace(/\.\d+$/, '.***') })));

  out('会话统计', await q(`
    SELECT COUNT(*) total,
           SUM(revoked_at IS NULL AND expires_at > NOW() AND last_seen_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)) active_now,
           SUM(revoked_at IS NULL AND expires_at > NOW()) not_expired,
           SUM(revoked_at IS NOT NULL) revoked,
           SUM(revoked_at IS NULL AND expires_at <= NOW()) expired_unrevoked
    FROM conf_user_session`));

  out('活跃会话按设备', await q(`
    SELECT device_type, COUNT(*) n
    FROM conf_user_session
    WHERE revoked_at IS NULL AND expires_at > NOW()
    GROUP BY device_type`));

  out('多活跃会话账号 Top', await q(`
    SELECT u.username, s.device_type, COUNT(*) n
    FROM conf_user_session s JOIN conf_user_account u ON u.id = s.user_id
    WHERE s.revoked_at IS NULL AND s.expires_at > NOW()
    GROUP BY u.username, s.device_type
    HAVING n > 1 ORDER BY n DESC LIMIT 10`));

  out('撤销原因分布', await q(`
    SELECT IFNULL(revoke_reason,'(null)') revoke_reason, COUNT(*) n
    FROM conf_user_session GROUP BY revoke_reason ORDER BY n DESC`));

  out('近期登录日志（脱敏：不取 UA/IP 全量）', (await q(`
    SELECT id, username, device_type, result, reason, duration_ms, created_at,
           CONCAT(SUBSTRING_INDEX(ip,'.',1),'.',SUBSTRING_INDEX(SUBSTRING_INDEX(ip,'.',2),'.',-1),'.***.***') ip_masked
    FROM conf_user_login_log ORDER BY id DESC LIMIT 15`)));

  out('在线会话示例（脱敏）', (await q(`
    SELECT s.id, u.username, u.role, s.device_type, s.created_at, s.last_seen_at, s.expires_at, s.revoked_at, s.revoke_reason,
           CONCAT(SUBSTRING_INDEX(s.ip,'.',1),'.',SUBSTRING_INDEX(SUBSTRING_INDEX(s.ip,'.',2),'.',-1),'.***.***') ip_masked
    FROM conf_user_session s JOIN conf_user_account u ON u.id = s.user_id
    ORDER BY s.id DESC LIMIT 15`)));

  out('菜单现状（配置管理分组）', await q(`
    SELECT code, parent_code, title, path, menu_type, sort_order, status, mobile_visible
    FROM conf_menu ORDER BY sort_order, id`));
} finally {
  await conn.end();
}
