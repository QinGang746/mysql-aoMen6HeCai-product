import { query } from '@/lib/db';
import { derive } from '@/lib/attrs';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 历史记录：按年返回并按月份分组（月份新→旧，月内旧→新）；id 为全库按日期顺序的累计周期号
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth();
    if (!auth.ok) return auth.res;
    const years: number[] = (await query('SELECT DISTINCT draw_year y FROM draw_history WHERE status = 1 ORDER BY y DESC')).map((r: any) => r.y);
    const year = Number(new URL(req.url).searchParams.get('year')) || years[0];
    const rows = await query(
      `SELECT * FROM (
         SELECT status, draw_year, draw_date, issue_number, special_number, special_zodiac, special_color, special_wuxing,
                ROW_NUMBER() OVER (ORDER BY draw_date, id) seq
         FROM draw_history) t
       WHERE draw_year = ? AND status = 1 ORDER BY draw_date, seq`, [year]);
    const byMonth = new Map<string, any[]>();
    for (const r of rows) {
      const ym = String(r.draw_date).slice(0, 7);
      const list = byMonth.get(ym) ?? [];
      list.push({ id: r.seq, date: r.draw_date, qishu: r.issue_number, ...derive(r) });
      byMonth.set(ym, list);
    }
    const months = [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([ym, rows]) => ({ ym, rows }));
    return json({ year, years, months });
  } catch (e) { return errorJson(e); }
}
