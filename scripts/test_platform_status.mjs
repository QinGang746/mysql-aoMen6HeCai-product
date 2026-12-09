// 测试：平台状态=停用 后，各展示接口是否立即隐藏该平台（临时改库→查询→恢复，只动 plat_status 一列）。
// 用法：node scripts/test_platform_status.mjs   （需本地 dev 服务在 3000）
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
const env = {};
for (const l of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const conn = await mysql.createConnection({ host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true });

const [pickRows] = await conn.query(
  `SELECT i.id, i.plat_name, i.plat_predict_name, i.plat_status,
          (SELECT MAX(p2.draw_date) FROM prediction_record p2 WHERE p2.platform_id = i.id AND p2.deleted_at IS NULL) draw_date
     FROM platform_info i
    WHERE i.deleted_at IS NULL AND i.plat_status = 1
      AND EXISTS (SELECT 1 FROM prediction_record p WHERE p.platform_id = i.id AND p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中'))
    ORDER BY i.id LIMIT 1`);
const pick = pickRows[0];
if (!pick) { console.log('无可用测试平台'); process.exit(0); }
const { id, plat_name, plat_predict_name, draw_date } = pick;
console.log(`测试平台: ${plat_name} / ${plat_predict_name} (id=${id}) 日期=${draw_date}`);

const BASE = 'http://127.0.0.1:3000';
const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'Ab123456' }) });
const cookies = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
const get = async (u) => { const r = await fetch(BASE + u, { headers: { cookie: cookies } }); return r.json().catch(() => ({})); };
const has = (d) => JSON.stringify(d ?? {}).includes(plat_predict_name);

const endpoints = [
  ['预测数据(录入)', `/api/admin/predictions?date=${draw_date}`],
  ['生肖提取器', `/api/platform/extract?date=${draw_date}`],
  ['重点关注', `/api/platform/focus?tab=ride&date=${draw_date}`],
  ['平台优劣', `/api/platform/rank`],
  ['手动采集历史', `/api/system/autofetch/daydata?date=${draw_date}`],
  ['录入下拉选项', `/api/admin/predictions/options`],
  ['采集监控', `/api/system/autofetch/monitor`],
];
const before = {};
for (const [name, u] of endpoints) before[name] = has(await get(u));

await conn.query(`UPDATE platform_info SET plat_status = 0 WHERE id = ?`, [id]);
const after = {};
for (const [name, u] of endpoints) after[name] = has(await get(u));
await conn.query(`UPDATE platform_info SET plat_status = 1 WHERE id = ?`, [id]); // 恢复
await conn.end();

console.log('\n| 接口 | 启用时展示 | 停用后展示 | 是否立即隐藏 |');
console.log('|---|---|---|---|');
for (const [name] of endpoints) {
  const hid = before[name] && !after[name];
  console.log(`| ${name} | ${before[name] ? '是' : '否'} | ${after[name] ? '是' : '否'} | ${hid ? '✅ 隐藏' : (before[name] ? '❌ 仍展示' : '—(本就不展示)')} |`);
}
console.log('\n(已恢复 plat_status=1)');