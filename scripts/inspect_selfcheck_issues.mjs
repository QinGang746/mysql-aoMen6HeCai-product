// 自检辅助：只读检查草稿暂存过期、孤儿预测、未来日期预测的分布。不打印凭据。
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
const q = async (sql) => (await conn.query(sql))[0];
try {
  console.log('== conf_entry_check_stage ==');
  console.log(await q(`SELECT COUNT(*) total,
    SUM(expires_at IS NULL) null_expiry,
    SUM(expires_at < NOW()) expired,
    MIN(created_at) min_created, MAX(created_at) max_created,
    MIN(expires_at) min_exp, MAX(expires_at) max_exp FROM conf_entry_check_stage`));

  console.log('\n== 孤儿预测 platform_id ==');
  console.log(await q(`SELECT COUNT(*) n, COUNT(DISTINCT p.platform_id) pids,
    MIN(p.draw_date) min_d, MAX(p.draw_date) max_d,
    SUM(p.deleted_at IS NOT NULL) deleted
    FROM prediction_record p
    WHERE NOT EXISTS (SELECT 1 FROM platform_info i WHERE i.id = p.platform_id)`));
  console.log(await q(`SELECT p.platform_id, p.platform_name, COUNT(*) n, MIN(p.draw_date) min_d, MAX(p.draw_date) max_d
    FROM prediction_record p WHERE NOT EXISTS (SELECT 1 FROM platform_info i WHERE i.id = p.platform_id)
    GROUP BY p.platform_id, p.platform_name ORDER BY n DESC LIMIT 10`));

  console.log('\n== 未来日期预测 ==');
  console.log(await q(`SELECT source_file, COUNT(*) n, MIN(draw_date) min_d, MAX(draw_date) max_d,
    MIN(created_at) min_c, MAX(created_at) max_c
    FROM prediction_record WHERE draw_date > CURDATE() AND deleted_at IS NULL
    GROUP BY source_file`));
  console.log(await q(`SELECT import_batch, COUNT(*) n FROM prediction_record
    WHERE draw_date > CURDATE() AND deleted_at IS NULL GROUP BY import_batch LIMIT 10`));
  console.log(await q(`SELECT draw_date, COUNT(*) n FROM prediction_record
    WHERE draw_date > CURDATE() AND deleted_at IS NULL GROUP BY draw_date ORDER BY draw_date`));

  console.log('\n== 索引/锁 ==');
  console.log(await q(`SELECT IS_USED_LOCK('autofetch_save_v2') l1, IS_USED_LOCK('entrycheck_v2') l2, IS_USED_LOCK('autofetch') old1, IS_USED_LOCK('entrycheck') old2`));
} finally {
  await conn.end();
}
