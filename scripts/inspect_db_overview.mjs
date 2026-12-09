// 只读库概览：连接本地 MySQL lottery 库，盘点表/行数/关键业务数据。不打印凭据。
// 用法：node scripts/inspect_db_overview.mjs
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
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true,
});

try {
  const [[ver]] = await conn.query('SELECT VERSION() AS v, DATABASE() AS db, NOW() AS now');
  console.log(`MySQL ${ver.v} | db=${ver.db} | server time=${ver.now}`);

  const [tables] = await conn.query(
    `SELECT table_name AS t, table_rows AS approx_rows
     FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name`);
  console.log('\n== 表清单（approx_rows 为估算）==');
  for (const r of tables) console.log(`  ${r.t}  ~${r.approx_rows}`);

  // 精确行数（核心表）
  const core = ['draw_history', 'prediction_record', 'platform_info', 'conf_user_account',
    'conf_menu', 'conf_user_menu', 'conf_user_system_menu', 'conf_number_map',
    'conf_insight_rule', 'conf_system_setting', 'lunar_calendar'];
  console.log('\n== 核心表精确行数 ==');
  for (const t of core) {
    try {
      const [[{ n }]] = await conn.query(`SELECT COUNT(*) AS n FROM \`${t}\``);
      console.log(`  ${t}: ${n}`);
    } catch { console.log(`  ${t}: (不存在)`); }
  }

  const [[draw]] = await conn.query(
    `SELECT draw_year, issue_number, draw_date, lunar_year, numbers, zodiacs
     FROM draw_history ORDER BY draw_date DESC, issue_number DESC LIMIT 1`).then(r => [r[0]]);
  if (draw) console.log(`\n最新开奖: ${draw.draw_year}年第${draw.issue_number}期 ${draw.draw_date} 农历年${draw.lunar_year} 号码=${draw.numbers}`);

  const [roles] = await conn.query(
    `SELECT role, status, COUNT(*) AS n FROM conf_user_account WHERE deleted_at IS NULL GROUP BY role, status ORDER BY role, status`);
  console.log('\n== 账号（未删除）按角色/状态 ==');
  for (const r of roles) console.log(`  ${r.role} status=${r.status}: ${r.n}`);

  const [menus] = await conn.query(
    `SELECT menu_type, menu_scope, status, COUNT(*) AS n FROM conf_menu GROUP BY menu_type, menu_scope, status ORDER BY menu_type, menu_scope`);
  console.log('\n== conf_menu 按类型/scope/状态 ==');
  for (const r of menus) console.log(`  ${r.menu_type} ${r.menu_scope} status=${r.status}: ${r.n}`);

  const [[pred]] = await conn.query(
    `SELECT COUNT(*) AS total, SUM(deleted_at IS NULL) AS alive, MAX(draw_date) AS latest
     FROM prediction_record`).then(r => [r[0]]);
  console.log(`\n预测记录: 总${pred.total} 未删${pred.alive} 最新日期=${pred.latest}`);

  const [[plat]] = await conn.query(
    `SELECT COUNT(*) AS n, COUNT(DISTINCT plat_name) AS names FROM platform_info`).then(r => [r[0]]);
  console.log(`平台信息: ${plat.n} 行 / ${plat.names} 个平台名`);
} finally {
  await conn.end();
}