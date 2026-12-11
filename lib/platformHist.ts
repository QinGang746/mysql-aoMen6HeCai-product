// 平台历史连势：按已结算记录重算每个平台的历史最长连中/连断，写回 platform_info。
// 口径与「重点关注·平台连势」一致：按 platform_id 汇总，draw_date + id 升序连续段。
import { pool, query } from './db';
import { isPlaceholderContent } from './predictionValidate';
import { computeStreakStats, type StreakItem } from './streak';

export type HistRow = { pid: number | string; h: string; c?: string | null };

export function maxHitMiss(rows: HistRow[]): Map<number, { hit: number; miss: number }> {
  const out = new Map<number, { hit: number; miss: number }>();
  let i = 0;
  while (i < rows.length) {
    const pid = Number(rows[i].pid);
    const items: StreakItem[] = [];
    for (; i < rows.length && Number(rows[i].pid) === pid; i++) {
      const r = rows[i];
      const placeholder = isPlaceholderContent(r.c);
      items.push({
        hit: r.h === '命中',
        placeholder,
        pending: r.h === '待开奖' && !placeholder,
      });
    }
    const s = computeStreakStats(items);
    out.set(pid, { hit: s.maxHit, miss: s.maxMiss });
  }
  return out;
}

/** 重算并写回所有仍存在的平台；没有已结算记录的平台保持原值。 */
export async function recalcPlatformHist(): Promise<{ updated: number; total: number; noData: number; elapsedMs: number }> {
  const started = Date.now();
  const rows = await query<HistRow>(
    `SELECT platform_id pid, hit_result h, prediction_content c
       FROM prediction_record
      WHERE deleted_at IS NULL AND platform_id IS NOT NULL
        AND hit_result IN ('命中','未命中','待开奖')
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
