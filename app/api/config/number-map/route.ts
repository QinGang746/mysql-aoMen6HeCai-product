import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { lunarYearOf, pad2, zodiacOfYear } from '@/lib/lotteryMap';

export const runtime = 'nodejs';

type MapRow = { lunar_year: number; num: number; zodiac: string; color: string; wuxing: string | null };

export async function GET() {
  try {
    const auth = await requireApiAuth(['config.numberMap']);
    if (!auth.ok) return auth.res;

    const rows = await query<MapRow>(
      `SELECT lunar_year, num, zodiac, color, wuxing
         FROM conf_number_map
        ORDER BY lunar_year, num`,
    );
    if (!rows.length) return json({ error: '号码对照表为空，请先执行 lottery_14-号码对照落库.sql' }, 404);

    const years = [...new Set(rows.map((r) => Number(r.lunar_year)))].sort((a, b) => a - b);
    const latest = await query<{ ly: number }>(
      `SELECT lunar_year ly FROM draw_history WHERE status = 1 ORDER BY draw_date DESC, id DESC LIMIT 1`,
    );
    // “今年” = 今天所属农历年；对照表尚未覆盖今年时，退回最新开奖所在农历年
    const currentYear = lunarYearOf(new Date().toISOString().slice(0, 10));
    const latestLy = Number(latest[0]?.ly) || 0;
    const defaultYear = years.includes(currentYear)
      ? currentYear
      : latestLy && years.includes(latestLy)
        ? latestLy
        : (years.includes(2026) ? 2026 : years[years.length - 1]);

    return json({
      years,
      currentYear,
      defaultYear,
      yearZodiac: Object.fromEntries(years.map((y) => [y, zodiacOfYear(y)])),
      rows: rows.map((r) => ({
        year: Number(r.lunar_year),
        number: Number(r.num),
        label: pad2(Number(r.num)),
        zodiac: r.zodiac,
        color: r.color,
        wuxing: r.wuxing ?? '',
      })),
    });
  } catch (e) {
    return errorJson(e);
  }
}
