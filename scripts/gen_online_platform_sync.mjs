// 生成「线上平台数据清洗」SQL：读本地 platform_info，按【栏目】plat_predict_name 匹配生成 UPDATE，供线上执行。
// 只读本地库 + 写 .sql 文件；不连接/不写线上库。
// 用法：node scripts/gen_online_platform_sync.mjs
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const env = {};
for (const line of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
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
// 栏目名重名（跨平台）计数：重名者附加 plat_name 条件防串平台
const nameCount = {};
for (const r of rows) nameCount[r.plat_predict_name] = (nameCount[r.plat_predict_name] ?? 0) + 1;
const dupNames = Object.entries(nameCount).filter(([, n]) => n > 1).map(([k]) => k);

const SET_COLS = ['plat_name', 'plat_type', 'source_sheet', 'plat_url_name', 'plat_web_url', 'plat_status', 'plat_sort_no', 'api_enabled', 'api_method', 'api_content_label', 'api_per_page', 'fetch_tag'];

const guards = ['api_enabled', 'api_method', 'api_content_label', 'api_per_page', 'fetch_tag'].map((col) => {
  const def = {
    api_enabled: `TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '1启用接口采集'`,
    api_method: `VARCHAR(20) NULL COMMENT 'forum_api/topic_html'`,
    api_content_label: `VARCHAR(100) NULL COMMENT '正文匹配词'`,
    api_per_page: `INT UNSIGNED NOT NULL DEFAULT 30 COMMENT '单次拉取条数'`,
    fetch_tag: `VARCHAR(32) NULL COMMENT '自动采集能力标签'`,
  }[col];
  return `SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='platform_info' AND COLUMN_NAME='${col}');\nSET @s := IF(@c=0, 'ALTER TABLE platform_info ADD COLUMN ${col} ${def.replace(/'/g, "''")}', 'SELECT 1');\nPREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;`;
}).join('\n\n');

const updates = rows.map((r) => {
  const sets = SET_COLS.map((c) => `${c}=${esc(r[c])}`).join(', ');
  const where = `plat_predict_name=${esc(r.plat_predict_name)} AND deleted_at IS NULL`
    + (dupNames.includes(r.plat_predict_name) ? ` AND plat_name=${esc(r.plat_name)}` : '');
  return `UPDATE platform_info SET ${sets} WHERE ${where};`;
}).join('\n');

const out = `-- ==============================================================================
-- lottery_20 线上平台数据清洗：本地 platform_info → 线上，按【栏目】plat_predict_name 匹配
-- 生成时间：${new Date().toISOString()}
-- 来源：本地库 ${env.DB_NAME}（${rows.length} 个未删除栏目）
-- 同步字段：${SET_COLS.join(', ')}
-- 匹配规则：WHERE plat_predict_name = 栏目名 AND deleted_at IS NULL
--   ${dupNames.length ? `重名栏目 ${dupNames.length} 个（${dupNames.join('、')}）附加 plat_name 条件防串平台` : '无重名栏目'}
-- 注意：本文件只 UPDATE 匹配到的线上行；线上有而本地没有的栏目不动；本地有而线上没有的栏目不新建。
-- 执行：由人工在线上库执行（先跑 lottery_19 建 conf_* 表/菜单；本文件自带 api_*/fetch_tag 加列保护）。
-- 事务包裹，可先 BEGIN 后检查再 COMMIT；回滚用 ROLLBACK。
-- ==============================================================================
SET NAMES utf8mb4;
USE lottery;

-- 加列保护（线上若缺 api_*/fetch_tag 列先补）
${guards}

START TRANSACTION;

${updates}

COMMIT;

-- 验证：线上标签分布
SELECT fetch_tag, COUNT(*) n FROM platform_info WHERE deleted_at IS NULL GROUP BY fetch_tag ORDER BY n DESC;
`;

const dest = path.join(process.cwd(), '..', 'mysql-aoMen6HeCai', '2.1-DB-Init数据库SQL', 'lottery_20-线上平台数据清洗-按栏目名同步.sql');
fs.writeFileSync(dest, out, 'utf8');
console.log(`generated: ${dest}`);
console.log(`rows=${rows.length} dupNames=${dupNames.length}`);