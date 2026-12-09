// 生成 lottery_12 用的 platform_info.source_sheet 回填 SQL（本地数据作为映射源）
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.resolve(root, '..', 'mysql-aoMen6HeCai', '2.1-DB-Init数据库SQL');
const target = path.join(dir, 'lottery_12-权限规则修正与系统授权.sql');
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
     FROM platform_info
    WHERE deleted_at IS NULL AND source_sheet IS NOT NULL AND source_sheet <> ''
    ORDER BY FIELD(source_sheet,'9肖-精选版','9肖-普通版01','9肖-普通版02','4肖6肖7肖','其它预测'),
             plat_name, plat_predict_name`,
);
await conn.end();

const quote = (v) => `'${String(v).replace(/'/g, "''")}'`;
const lines = rows.map((r, i) => {
  const prefix = i === 0 ? '  SELECT' : '  SELECT';
  const union = i === rows.length - 1 ? '' : ' UNION ALL';
  return `${prefix} ${quote(r.plat_type)} AS plat_type, ${quote(r.plat_name)} AS plat_name, ${quote(r.plat_predict_name)} AS plat_predict_name, ${quote(r.source_sheet)} AS source_sheet${union}`;
});

const block = `
-- ============================================================
-- 3. 洗数据：回填 platform_info.source_sheet
--    线上库来源 sheet 为空；本地库已分类。按平台类型 + 平台名称 + 栏目名称匹配，
--    只回填 NULL / 空字符串，不覆盖已有分类。
-- ============================================================
UPDATE platform_info p
JOIN (
${lines.join('\n')}
) v ON v.plat_type = p.plat_type
   AND v.plat_name = p.plat_name
   AND v.plat_predict_name = p.plat_predict_name
SET p.source_sheet = v.source_sheet
WHERE p.deleted_at IS NULL
  AND (p.source_sheet IS NULL OR p.source_sheet = '');

SELECT source_sheet, COUNT(*) AS n
FROM platform_info
WHERE deleted_at IS NULL
GROUP BY source_sheet
ORDER BY source_sheet;
`;

let sql = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n');
// 幂等：先移除旧的洗数据段，再追加
const marker = '-- ============================================================\n-- 3. 洗数据：回填 platform_info.source_sheet';
const at = sql.indexOf(marker);
if (at >= 0) sql = sql.slice(0, at).trimEnd() + '\n';
sql = sql.trimEnd() + '\n' + block;
fs.writeFileSync(target, sql, 'utf8');
console.log(JSON.stringify({ target, rows: rows.length, bytes: Buffer.byteLength(sql, 'utf8') }, null, 2));
