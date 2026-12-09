// 结算「待开奖」且该期已有开奖的预测（与 lib/fetch/ingest.ts 的 settlePendingRecords 同口径）。
// 用法：node --experimental-strip-types scripts/settle_pending_predictions.mjs [--apply]
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { deriveHit, inferKillKeys, killKey } from '../lib/hit.ts';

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
  const [hist] = await conn.query(
    `SELECT p.platform_id pid, p.predict_type t,
            SUM(p.hit_result = '命中' AND INSTR(p.prediction_content, d.special_zodiac) > 0) in_hit,
            SUM(p.hit_result = '命中' AND d.special_zodiac IS NOT NULL AND d.special_zodiac <> ''
                AND INSTR(p.prediction_content, d.special_zodiac) = 0) out_hit
       FROM prediction_record p
       JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
      WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中')
        AND p.predict_type IN ('9肖','8肖','7肖','6肖','4肖')
      GROUP BY p.platform_id, p.predict_type`,
  );
  const killKeys = inferKillKeys(hist);

  const [rows] = await conn.query(
    `SELECT p.id, p.platform_id pid, p.predict_type t, p.prediction_content c,
            d.special_zodiac z, d.special_number n, d.special_color col, d.special_wuxing wx
       FROM prediction_record p
       JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
      WHERE p.hit_result = '待开奖' AND p.deleted_at IS NULL`,
  );
  const changes = [];
  for (const r of rows) {
    const hit = deriveHit(r.t, r.c ?? '', {
      z: r.z == null ? null : String(r.z),
      n: r.n == null ? null : Number(r.n),
      color: r.col == null ? null : String(r.col),
      wuxing: r.wx == null ? null : String(r.wx),
    }, killKeys.has(killKey(r.pid, r.t)));
    if (hit) changes.push({ id: Number(r.id), to: hit, type: r.t });
  }
  const byType = {};
  for (const c of changes) byType[c.type] = (byType[c.type] ?? 0) + 1;
  console.log('pending-with-draw', rows.length, 'settleable', changes.length, 'byType', byType);
  if (!process.argv.includes('--apply')) {
    console.log('dry-run only; add --apply to write');
    process.exit(0);
  }
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const backup = path.join(root, 'backups', `prediction-settle-${stamp}.json`);
  fs.writeFileSync(backup, JSON.stringify(changes, null, 2), 'utf8');
  console.log('backup', backup);

  await conn.beginTransaction();
  for (const ch of changes) {
    await conn.query(`UPDATE prediction_record SET hit_result = ? WHERE id = ? AND hit_result = '待开奖'`, [ch.to, ch.id]);
  }
  await conn.commit();
  console.log('settled', changes.length);
} catch (e) {
  try { await conn.rollback(); } catch { /* ignore */ }
  throw e;
} finally {
  await conn.end();
}
