import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const auth = await requireApiAuth(['admin.draws']);
    if (!auth.ok) return auth.res;
    const stat = (await query<any>(
      'SELECT COUNT(*) total, MIN(draw_date) earliest, MAX(draw_date) latest, COUNT(DISTINCT draw_year) years FROM draw_history',
    ))[0] ?? { total: 0, earliest: null, latest: null, years: 0 };
    const byYear = await query<any>(
      `SELECT draw_year y, COUNT(*) n, MIN(draw_date) earliest, MAX(draw_date) latest
       FROM draw_history GROUP BY draw_year ORDER BY draw_year DESC`,
    );
    const recent = await query<any>(
      `SELECT id, draw_year, issue_number, draw_date, week_day, numbers, zodiacs, colors, wuxings,
              special_number, special_zodiac, special_color, special_wuxing
       FROM draw_history ORDER BY draw_date DESC, issue_number DESC LIMIT 10`,
    );
    return json({ ...stat, total: Number(stat.total), years: Number(stat.years), byYear, recent });
  } catch (e) { return errorJson(e); }
}
