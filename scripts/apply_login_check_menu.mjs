// 执行 lottery_11 菜单/索引脚本（幂等）。仅从 .env.local 读取连接信息，不打印凭据。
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

const sqlFile = path.join(root, '..', 'mysql-aoMen6HeCai', '2.1-DB-Init数据库SQL', 'lottery_11-登录检查菜单.sql');
const sql = fs.readFileSync(sqlFile, 'utf8');

const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', multipleStatements: true,
});

try {
  const [results] = await conn.query(sql);
  const arr = Array.isArray(results) ? results : [results];
  arr.forEach((r, i) => {
    console.log(`statement ${i + 1}:`, r?.affectedRows !== undefined
      ? `affectedRows=${r.affectedRows}`
      : (Array.isArray(r) ? `rows=${r.length}` : 'ok'));
  });
  const [[menu]] = await conn.query(
    `SELECT code, parent_code, title, path, sort_order, status, mobile_visible
       FROM conf_menu WHERE code = 'config.loginCheck'`,
  );
  console.log('menu row:', menu ?? null);
} finally {
  await conn.end();
}
