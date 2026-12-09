import { query } from '@/lib/db';
import { intParam, json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 特码统计：号码/生肖/波色/五行 的出现次数与当前遗漏期数
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['dashboard.home']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const year = sp.get('year');
    const recent = intParam(sp.get('recent'), 0, 0, 5000); // 0=不限制，否则取最近N期
    const base = ['status = 1'];
    const params: any[] = [];
    if (year) { base.push('draw_year = ?'); params.push(year); }
    const w = base.join(' AND ');
    const limitSql = recent ? `ORDER BY draw_date DESC, id DESC LIMIT ${recent}` : '';
    const src = `(SELECT *, ROW_NUMBER() OVER (ORDER BY draw_date DESC, id DESC) rn
                  FROM draw_history WHERE ${w} ${limitSql}) t`;
    const dim = async (col: string) =>
      query(`SELECT ${col} AS value, COUNT(*) cnt, MIN(rn) - 1 AS omit FROM ${src} GROUP BY ${col} ORDER BY cnt DESC`, params);
    const [[{ total }], number, zodiac, color, wuxing] = await Promise.all([
      query(`SELECT COUNT(*) total FROM ${src}`, params),
      dim('special_number'), dim('special_zodiac'), dim('special_color'), dim('special_wuxing'),
    ]);
    const years = await query('SELECT DISTINCT draw_year FROM draw_history ORDER BY draw_year DESC');
    return json({ total, number, zodiac, color, wuxing, years: years.map((r: any) => r.draw_year) });
  } catch (e) { return errorJson(e); }
}
