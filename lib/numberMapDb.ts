import { query } from '@/lib/db';
import { cached } from '@/lib/cache';
import { numberMapOf, pad2, type NumberMeta } from '@/lib/lotteryMap';

// 优先读取落库的号码对照（conf_number_map）；迁移 14 未执行时回退到内置规则；1h TTL（一年才变一次）
export function loadNumberMap(lunarYear: number): Promise<NumberMeta[]> {
  return cached(`numberMap:${lunarYear}`, 3_600_000, () => loadNumberMapRaw(lunarYear));
}
async function loadNumberMapRaw(lunarYear: number): Promise<NumberMeta[]> {
  try {
    const rows = await query<{ num: number; zodiac: string; color: string; wuxing: string | null }>(
      `SELECT num, zodiac, color, wuxing
         FROM conf_number_map
        WHERE lunar_year = ?
        ORDER BY num`,
      [lunarYear],
    );
    if (rows.length === 49) {
      return rows.map((r) => ({
        number: Number(r.num),
        label: pad2(Number(r.num)),
        zodiac: r.zodiac,
        color: r.color,
        wuxing: r.wuxing ?? undefined,
      }));
    }
  } catch {
    // 未执行迁移时使用内置规则，不影响页面
  }
  return numberMapOf(lunarYear);
}
