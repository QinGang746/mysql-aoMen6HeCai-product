// 校验线上同步 SQL 里的默认值 JSON 与本地 conf_insight_default 快照一致。
// 用法：node scripts/verify_default_snapshot_sql.mjs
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

const sqlFile = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, '..', 'mysql-aoMen6HeCai', '2.1-DB-Init数据库SQL', 'lottery_21-系统版阈值默认值-整合版.sql');
const sql = fs.readFileSync(sqlFile, 'utf8');
const m = sql.match(/VALUES \(1, '([\s\S]*?)', NULL\)/);
if (!m) throw new Error('SQL 中未找到默认值 JSON');
const sqlPayload = JSON.parse(m[1]);

const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true,
});
try {
  const [rows] = await conn.query(`SELECT payload_json FROM conf_insight_default WHERE id = 1`);
  if (!rows.length) throw new Error('本地 conf_insight_default 为空');
  const dbPayload = JSON.parse(rows[0].payload_json);

  const canonical = (x) => JSON.stringify(x, Object.keys(x).sort());
  const same = JSON.stringify(sqlPayload) === JSON.stringify(dbPayload);
  console.log(`rules: sql=${sqlPayload.rules.length}, db=${dbPayload.rules.length}`);
  console.log(`sensitivity: sql=${sqlPayload.sensitivity}, db=${dbPayload.sensitivity}`);
  console.log(`payload string identical: ${same}`);
  if (!same) {
    const a = new Map(sqlPayload.rules.map((r) => [r.key, r]));
    const b = new Map(dbPayload.rules.map((r) => [r.key, r]));
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      if (JSON.stringify(a.get(key)) !== JSON.stringify(b.get(key))) {
        console.log(`diff ${key}: sql=${JSON.stringify(a.get(key))} db=${JSON.stringify(b.get(key))}`);
      }
    }
    process.exitCode = 1;
  }
  for (const key of ['omission.number', 'omission.color', 'consensus.cold', 'turning.deviation.cliff', 'compound.omission']) {
    const r = sqlPayload.rules.find((x) => x.key === key);
    console.log(`${key}=${r?.threshold} enabled=${r?.enabled}`);
  }
} finally {
  await conn.end();
}
