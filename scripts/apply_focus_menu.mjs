// 新增二级菜单「重点推荐」（预测查看下方，幂等）。只写 conf_menu，不做任何授权（由权限配置页手工勾选）。
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = path.resolve(import.meta.dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4',
});
try {
  await conn.query(
    `INSERT INTO conf_menu (code, parent_code, title, path, menu_type, sort_order, status, mobile_visible)
     VALUES ('platform.focus','group.admin','重点推荐','/platform/focus','item',6,1,1)
     ON DUPLICATE KEY UPDATE parent_code=VALUES(parent_code), title=VALUES(title), path=VALUES(path),
       menu_type='item', sort_order=VALUES(sort_order), status=1, mobile_visible=VALUES(mobile_visible)`);
  const [rows] = await conn.query(
    "SELECT code,parent_code,title,path,sort_order,status FROM conf_menu WHERE parent_code='group.admin' ORDER BY sort_order");
  console.table(rows);
} finally {
  await conn.end();
}
