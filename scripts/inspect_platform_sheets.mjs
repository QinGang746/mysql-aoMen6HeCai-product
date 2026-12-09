// 只读：检查 platform_info 的来源 sheet 映射与重复情况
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
  `SELECT plat_type, plat_name, plat_predict_name, source_sheet
     FROM platform_info WHERE deleted_at IS NULL
    ORDER BY source_sheet, plat_name, plat_predict_name`,
);
const byName = new Map();
for (const r of rows) {
  const key = `${r.plat_name}\u0000${r.plat_predict_name}`;
  byName.set(key, [...(byName.get(key) ?? []), r]);
}
const duplicateNames = [...byName.values()].filter((x) => x.length > 1);
const emptySources = rows.filter((r) => !r.source_sheet);
console.log(JSON.stringify({
  total: rows.length,
  sourceCounts: Object.fromEntries([...new Set(rows.map((r) => r.source_sheet ?? ''))].map((s) => [
    s || '(empty)', rows.filter((r) => (r.source_sheet ?? '') === s).length,
  ])),
  duplicateNameChannels: duplicateNames,
  emptySources,
  rows,
}, null, 2));
await conn.end();
