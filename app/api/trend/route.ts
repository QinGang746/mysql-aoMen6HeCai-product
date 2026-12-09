import { query } from '@/lib/db';
import { derive } from '@/lib/attrs';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 走势图数据：每期一个值的数组，顺序为 新→旧
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['history.trend']);
    if (!auth.ok) return auth.res;
    // year：具体年份 / 'latest'=库中最新一年 / 'all' 或不传=全部
    const yp = new URL(req.url).searchParams.get('year') ?? '';
    const years: number[] = (await query<any>('SELECT DISTINCT draw_year y FROM draw_history WHERE status = 1 ORDER BY y DESC')).map((r) => r.y);
    const year = yp === 'latest' ? years[0] : Number(yp) || 0;
    const params: any[] = [];
    let w = 'status = 1';
    if (year) { w += ' AND draw_year = ?'; params.push(year); }
    const rows = await query(
      `SELECT draw_date, issue_number, special_number, special_zodiac, special_color, special_wuxing
       FROM draw_history WHERE ${w} ORDER BY draw_date DESC, id DESC`, params);
    const tr: Record<string, any[]> = { labels: [], dates: [], dx: [], ds: [], bose: [], qs: [], wx: [], tou: [], wei: [], tema: [] };
    for (const r of rows) {
      const d = derive(r);
      tr.labels.push(`${r.issue_number}期`);
      tr.dates.push(r.draw_date);
      for (const k of ['dx', 'ds', 'bose', 'qs', 'wx', 'tou', 'wei', 'tema'] as const) tr[k].push(d[k]);
    }
    return json({ total: rows.length, trend: tr, year: year || null, years });
  } catch (e) { return errorJson(e); }
}
