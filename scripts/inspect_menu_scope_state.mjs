// 只读：查看菜单分组/敏感配置/非超管授权，用于菜单敏感级别改造前后核对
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
const q = async (sql, params = []) => (await conn.query(sql, params))[0];

const hasScope = (await q(
  `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'conf_menu' AND COLUMN_NAME = 'menu_scope'`,
))[0].n > 0;

const result = {
  hasMenuScope: hasScope,
  menu: await q(
    `SELECT code, parent_code, title, menu_type, sort_order, status,
            ${hasScope ? 'menu_scope' : "'business' AS menu_scope"}
       FROM conf_menu
      WHERE code IN ('group.config','group.system','config.loginCheck','config.permissions')
         OR parent_code IN ('group.config','group.system','config.loginCheck')
      ORDER BY sort_order, id`,
  ),
  nonSuperLoginCheckGrants: await q(
    `SELECT u.username, u.role, um.menu_code
       FROM conf_user_menu um
       JOIN conf_user_account u ON u.id = um.user_id
      WHERE u.role <> 'super_admin'
        AND (um.menu_code = 'config.loginCheck' OR um.menu_code LIKE 'config.loginCheck.%')
      ORDER BY u.username, um.menu_code`,
  ),
};

console.log(JSON.stringify(result, null, 2));
await conn.end();
