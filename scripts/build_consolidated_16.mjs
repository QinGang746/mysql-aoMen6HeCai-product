// 构建整合版 lottery_16：自动采集 DDL(原16) + 线上平台清洗(现查本地库生成,原17) + 孤儿权限行停用(原22)。
// 只读本地库 + 写 .sql 文件；不写库。用法：node scripts/build_consolidated_16.mjs
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = path.join(process.cwd(), '..', 'mysql-aoMen6HeCai', '2.1-DB-Init数据库SQL');
const env = {};
for (const line of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const strip = (s) => s.split(/\r?\n/).filter((l) => !/^\s*(SET NAMES|USE lottery)/i.test(l)).join('\n');

const part1 = strip(fs.readFileSync(path.join(root, 'lottery_16-自动采集-全量整合.sql'), 'utf8'));
const part3 = strip(fs.readFileSync(path.join(root, 'lottery_22-停用命中结算孤儿权限行.sql'), 'utf8'));

const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4',
});
const [rows] = await conn.query(
  `SELECT plat_name, plat_predict_name, plat_type, source_sheet, plat_url_name, plat_web_url,
          plat_status, plat_sort_no, api_enabled, api_method, api_content_label, api_per_page, fetch_tag
     FROM platform_info WHERE deleted_at IS NULL ORDER BY plat_name, plat_predict_name`,
);
await conn.end();

const esc = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
};
const nameCount = {};
for (const r of rows) nameCount[r.plat_predict_name] = (nameCount[r.plat_predict_name] ?? 0) + 1;
const dupNames = Object.entries(nameCount).filter(([, n]) => n > 1).map(([k]) => k);
const SET_COLS = ['plat_name', 'plat_type', 'source_sheet', 'plat_url_name', 'plat_web_url', 'plat_status', 'plat_sort_no', 'api_enabled', 'api_method', 'api_content_label', 'api_per_page', 'fetch_tag'];
const updates = rows.map((r) => {
  const sets = SET_COLS.map((c) => `${c}=${esc(r[c])}`).join(', ');
  const where = `plat_predict_name=${esc(r.plat_predict_name)} AND deleted_at IS NULL`
    + (dupNames.includes(r.plat_predict_name) ? ` AND plat_name=${esc(r.plat_name)}` : '');
  return `UPDATE platform_info SET ${sets} WHERE ${where};`;
}).join('\n');

const out = `-- ==============================================================================
-- lottery_16 自动采集与数据清洗·全量整合（整合 原16-自动采集全量整合 + 原17-线上平台清洗 + 原22-孤儿权限行停用）
-- 生成时间：${new Date().toISOString()}（平台清洗段为当前本地库快照，${rows.length} 个未删除栏目）
-- 用途：线上环境一次性升级 = 建表/菜单/字段 + 平台数据按栏目名同步 + 停用孤儿权限行。
-- 幂等：建表 IF NOT EXISTS；菜单 ON DUPLICATE；加列 information_schema 条件；UPDATE 可重复执行。
-- 匹配规则：平台清洗按 plat_predict_name(栏目名)；${dupNames.length ? `重名栏目 ${dupNames.length} 个（${dupNames.join('、')}）附加 plat_name 防串平台` : '无重名栏目'}。
-- 注意：只 UPDATE 匹配到的线上行；线上独有栏目不动、本地独有栏目不新建。事务包裹可回滚。
-- ==============================================================================
SET NAMES utf8mb4;
USE lottery;

-- ------------------------------------------------------------------------------
-- 第一部分：自动采集 建表/菜单/调度设置 + platform_info 接口字段 + fetch_tag（原 lottery_16 整合）
-- ------------------------------------------------------------------------------
${part1}

-- ------------------------------------------------------------------------------
-- 第二部分：线上平台数据清洗（本地快照 → 线上，按栏目名匹配；原 lottery_17）
-- ------------------------------------------------------------------------------
START TRANSACTION;

${updates}

COMMIT;

-- ------------------------------------------------------------------------------
-- 第三部分：停用「命中结算」孤儿权限行（原 lottery_22）
-- ------------------------------------------------------------------------------
${part3}

-- 验证：线上标签分布
SELECT fetch_tag, COUNT(*) n FROM platform_info WHERE deleted_at IS NULL GROUP BY fetch_tag ORDER BY n DESC;
`;

const dest = path.join(root, 'lottery_16-自动采集与数据清洗-全量整合.sql');
fs.writeFileSync(dest, out, 'utf8');
console.log('generated:', dest);
console.log('rows=', rows.length, 'dupNames=', dupNames.length, 'bytes=', out.length);