// 对比「自动采集·日期导航」与「预测数据(录入)·日期导航」同一天计数差异，并给分类明细。
// 用法：node scripts/check_daynav_diff.mjs [date]
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
const date = process.argv[2] ?? '2026-11-26';
const env = {};
for (const l of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const conn = await mysql.createConnection({ host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true });
const [bySheet] = await conn.query(
  `SELECT COALESCE(i.source_sheet, p.source_sheet) s, COUNT(*) n
     FROM prediction_record p LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
    WHERE p.deleted_at IS NULL AND p.draw_date = ? AND (i.id IS NULL OR i.plat_status = 1)
    GROUP BY COALESCE(i.source_sheet, p.source_sheet)`, [date]);
await conn.end();
const B = 'http://127.0.0.1:3000';
const l = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'Ab123456' }) });
const c = (l.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
const get = async (u) => (await fetch(B + u, { headers: { cookie: c } })).json();
const af = await get('/api/system/autofetch/daynav');
const groups = ['8-9肖', '4-6-7肖', '其它预测'];
const entry = {};
for (const g of groups) entry[g] = await get(`/api/admin/predictions?date=${date}&group=${encodeURIComponent(g)}`);
console.log(`日期 ${date}`);
console.log('自动采集·日期导航 计数 =', af.counts?.[date]);
for (const g of groups) console.log(`预测数据·分组[${g}] 导航计数 =`, entry[g].counts?.[date], ' tabCounts =', JSON.stringify(entry[g].tabCounts));
console.log('分类明细:');
for (const r of bySheet) console.log(`  ${r.s}: ${r.n}`);
console.log('明细合计 =', bySheet.reduce((a, r) => a + Number(r.n), 0));