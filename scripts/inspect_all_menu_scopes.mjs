// 只读：列出 conf_menu 的全部页面及有效敏感级别，便于核对默认授权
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
const [rows] = await conn.query(
  `SELECT m.code, m.parent_code, m.title, m.menu_type, m.menu_scope, m.status,
          (SELECT p.menu_scope FROM conf_menu p WHERE p.code = m.parent_code) parent_scope,
          (SELECT p.parent_code FROM conf_menu p WHERE p.code = m.parent_code) grand_parent
     FROM conf_menu m
    WHERE m.menu_type IN ('group','item')
    ORDER BY m.sort_order, m.id`,
);
const byCode = new Map(rows.map((r) => [r.code, r]));
const effective = (code, depth = 0) => {
  const r = byCode.get(code);
  if (!r || depth > 10) return 'business';
  let parent = 'business';
  if (r.parent_code) parent = effective(r.parent_code, depth + 1);
  return r.menu_scope === 'system' || parent === 'system' ? 'system' : 'business';
};
console.log(JSON.stringify(rows.map((r) => ({
  code: r.code, parent: r.parent_code, title: r.title, type: r.menu_type,
  raw: r.menu_scope, effective: effective(r.code), status: r.status,
})), null, 2));
await conn.end();
