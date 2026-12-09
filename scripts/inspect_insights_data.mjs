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
  const [draws] = await conn.query(`SELECT COUNT(*) n, MIN(draw_date) minD, MAX(draw_date) maxD FROM draw_history WHERE status = 1`);
  console.log('draws', draws[0]);
  const [pred] = await conn.query(`SELECT COUNT(*) n, MIN(draw_date) minD, MAX(draw_date) maxD FROM prediction_record WHERE deleted_at IS NULL`);
  console.log('pred', pred[0]);
  const [settled] = await conn.query(`SELECT hit_result, COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL GROUP BY hit_result`);
  console.log('settled', settled);
  const [types] = await conn.query(`SELECT predict_type, COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL GROUP BY predict_type`);
  console.log('types', types);
  const [groups] = await conn.query(`SELECT code,title,parent_code,menu_type,sort_order,status FROM conf_menu WHERE menu_type='group' ORDER BY sort_order,id`);
  console.log('groups', groups);
  const [menus] = await conn.query(`SELECT code,parent_code,title,path,menu_type,sort_order,status,menu_scope FROM conf_menu WHERE parent_code IN ('group.history','group.overview','group.platform') ORDER BY parent_code,sort_order,id`);
  console.log('menus', menus);
  const [tbl] = await conn.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_name IN ('conf_insight_rule','conf_system_setting')`, [env.DB_NAME]);
  console.log('tables', tbl);
  if (tbl.some((t) => t.TABLE_NAME === 'conf_system_setting' || t.table_name === 'conf_system_setting')) {
    const [settings] = await conn.query(`SELECT * FROM conf_system_setting`);
    console.log('settings', settings);
  }
} finally { await conn.end(); }
