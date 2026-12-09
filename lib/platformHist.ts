// 平台历史连势：按已结算记录重算每个平台的历史最长连中/连断，写回 platform_info。
// 口径与「重点关注·平台连势」一致：按 platform_id 汇总，draw_date + id 升序连续段。
import { pool, query } from './db';

export type HistRow = { pid: number | string; h: string };

export function maxHitMiss(rows: HistRow[]): Map<number, { hit: number; miss: number }> {
  const out = new Map<number, { hit: number; miss: number }>();
  let i = 0;
  while (i < rows.length) {
    const pid = Number(rows[i].pid);
    let maxHit = 0;
    let maxMiss = 0;
    let prev: boolean | null = null;
    let run = 0;
    for (; i < rows.length && Number(rows[i].pid) === pid; i++) {
      const hit = rows[i].h === '命中';
      run = prev !== null && hit === prev ? run + 1 : 1;
      if (hit) maxHit = Math.max(maxHit, run);
      else maxMiss = Math.max(maxMiss, run);
      prev = hit;
    }
    out.set(pid, { hit: maxHit, miss: maxMiss });
  }
  return out;
}

/** 重算并写回所有仍存在的平台；没有已结算记录的平台保持原值。 */
export async function recalcPlatformHist(): Promise<{ updated: number; total: number; noData: number; elapsedMs: number }> {
  const started = Date.now();
  const rows = await query<HistRow>(
    `SELECT platform_id pid, hit_result h
       FROM prediction_record
      WHERE deleted_at IS NULL AND platform_id IS NOT NULL
        AND hit_result IN ('命中','未命中')
      ORDER BY platform_id, draw_date, id`,
  );
  const stats = maxHitMiss(rows);
  const live = await query<{ id: number }>(`SELECT id FROM platform_info WHERE deleted_at IS NULL`);
  const liveIds = new Set(live.map((r) => Number(r.id)));

  let updated = 0;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const [pid, s] of stats) {
      if (!liveIds.has(pid)) continue;
      await conn.query(
        `UPDATE platform_info SET plat_hist_max_hit = ?, plat_hist_max_miss = ? WHERE id = ? AND deleted_at IS NULL`,
        [`最高${s.hit}连`, `最高${s.miss}断`, pid],
      );
      updated++;
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }

  return { updated, total: liveIds.size, noData: liveIds.size - updated, elapsedMs: Date.now() - started };
}
