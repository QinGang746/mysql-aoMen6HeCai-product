// 一次性清洗 prediction_record.killed_content（与 lib/predictionClean.ts 同口径）。
// 用法：node scripts/clean_prediction_killed.mjs [--apply]
// 默认 dry-run；--apply 时先备份被修改行到 backups/ 再事务更新。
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
const Z = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];
const COLORS = ['红波', '蓝波', '绿波'];
const sizeOf = (s) => (/大/.test(s) ? '大' : /小/.test(s) ? '小' : null);
const parityOf = (s) => (/单/.test(s) ? '单' : /双/.test(s) ? '双' : null);
const jiaYeOf = (s) => (/野兽|野/.test(s) ? '野兽' : /家禽|家/.test(s) ? '家禽' : null);

function expectedKilled(type, content, killed) {
  const c = String(content ?? '').trim();
  const k = String(killed ?? '').trim();
  const done = (expected) => ({ status: k === expected ? 'ok' : 'fix', expected });
  if (type === '大小') { const v = sizeOf(c); if (!v) return { status: 'invalid' }; return done(v === '大' ? '小' : '大'); }
  if (type === '单双') { const v = parityOf(c); if (!v) return { status: 'invalid' }; return done(v === '单' ? '双' : '单'); }
  if (type === '家野') { const v = jiaYeOf(c); if (!v) return { status: 'invalid' }; return done(v === '家禽' ? '野兽' : '家禽'); }
  if (type === '波色') {
    const picked = COLORS.filter((col) => c.includes(col) || c.split(/[、,，\s]+/).includes(col.slice(0, 1)));
    if (!picked.length) return { status: 'invalid' };
    return done(COLORS.filter((col) => !picked.includes(col)).join('、'));
  }
  const m = type.match(/^(9|8|7|6|4|2)肖$/) || type.match(/^杀(4|2)肖$/);
  if (m) {
    const n = Number(m[1]);
    const zs = [...c].filter((ch) => Z.includes(ch));
    if (zs.length !== n) return { status: 'invalid' };
    return done(Z.filter((z) => !zs.includes(z)).join(''));
  }
  return { status: 'invalid' };
}

const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true,
});
try {
  const [rows] = await conn.query(
    `SELECT id, predict_type t, prediction_content c, killed_content k FROM prediction_record WHERE deleted_at IS NULL`,
  );
  const changes = [];
  const byType = {};
  const invalidByType = {};
  for (const r of rows) {
    const x = expectedKilled(r.t, r.c, r.k);
    if (x.status === 'invalid') invalidByType[r.t] = (invalidByType[r.t] ?? 0) + 1;
    else if (x.status === 'fix') {
      changes.push({ id: Number(r.id), t: r.t, old: r.k, next: x.expected });
      byType[r.t] = (byType[r.t] ?? 0) + 1;
    }
  }
  console.log('scanned', rows.length, 'fixable', changes.length, 'byType', byType, 'invalid', invalidByType);

  if (!process.argv.includes('--apply')) {
    console.log('dry-run only; add --apply to write');
    process.exit(0);
  }
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const backup = path.join(root, 'backups', `prediction-killed-clean-${stamp}.json`);
  fs.writeFileSync(backup, JSON.stringify(changes, null, 2), 'utf8');
  console.log('backup', backup);

  await conn.beginTransaction();
  for (const ch of changes) {
    await conn.query('UPDATE prediction_record SET killed_content = ? WHERE id = ?', [ch.next, ch.id]);
  }
  await conn.commit();
  console.log('updated', changes.length);
} catch (e) {
  try { await conn.rollback(); } catch { /* ignore */ }
  throw e;
} finally {
  await conn.end();
}
