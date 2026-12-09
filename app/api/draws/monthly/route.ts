import { query } from '@/lib/db';
import { derive } from '@/lib/attrs';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 开奖历史：按年返回并按月份分组（月份新→旧，月内也新→旧，最新开奖在最上面），仅已开奖(status=1)；含号码球数据与由特码派生的各属性
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['history.draws']);
    if (!auth.ok) return auth.res;
    const years: number[] = (await query<any>('SELECT DISTINCT draw_year y FROM draw_history WHERE status = 1 ORDER BY y DESC')).map((r) => r.y);
    const year = Number(new URL(req.url).searchParams.get('year')) || years[0];
    const rows = await query<any>(
      `SELECT id, draw_date, issue_number, week_day, numbers, zodiacs, colors, wuxings,
              special_number, special_zodiac, special_color, special_wuxing
       FROM draw_history WHERE status = 1 AND draw_year = ? ORDER BY draw_date DESC, id DESC`, [year]);
    const byMonth = new Map<string, any[]>();
    for (const r of rows) {
      const ym = String(r.draw_date).slice(0, 7);
      byMonth.set(ym, [...(byMonth.get(ym) ?? []), { ...r, attr: derive(r) }]);
    }
    const months = [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([ym, rows]) => ({ ym, rows }));
    return json({ year, years, months });
  } catch (e) { return errorJson(e); }
}
