// 执行 2.1-DB-Init数据库SQL 下的指定 SQL 文件（幂等脚本使用）。
// 用法：node scripts/apply_sql_file.mjs lottery_12-平台信息菜单.sql
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const sqlName = process.argv[2];
if (!sqlName) {
  console.error('用法：node scripts/apply_sql_file.mjs <SQL 文件名>');
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}

const sqlFile = path.join(root, '..', 'mysql-aoMen6HeCai', '2.1-DB-Init数据库SQL', sqlName);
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
  console.log(`done: ${sqlName}`);
} finally {
  await conn.end();
}
