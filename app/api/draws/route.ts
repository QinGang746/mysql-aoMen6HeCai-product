import { query } from '@/lib/db';
import { intParam, json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['history.draws']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const page = intParam(sp.get('page'), 1);
    const pageSize = intParam(sp.get('pageSize'), 20, 1, 100);
    const where: string[] = ['1=1'];
    const params: any[] = [];
    const eq = (key: string, col: string) => {
      const v = sp.get(key);
      if (v) { where.push(`${col} = ?`); params.push(v); }
    };
    eq('year', 'draw_year');
    eq('issue', 'issue_number');
    eq('number', 'special_number');
    eq('zodiac', 'special_zodiac');
    eq('color', 'special_color');
    eq('wuxing', 'special_wuxing');
    eq('status', 'status');
    const w = where.join(' AND ');
    const [{ total }] = await query(`SELECT COUNT(*) total FROM draw_history WHERE ${w}`, params);
    const rows = await query(
      `SELECT id, draw_year, issue_number, draw_date, week_day, lunar_year, numbers, zodiacs, colors, wuxings,
              special_number, special_zodiac, special_color, special_wuxing, status
       FROM draw_history WHERE ${w} ORDER BY draw_date DESC, id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    return json({ total, page, pageSize, rows });
  } catch (e) { return errorJson(e); }
}
