import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export async function GET() {
  try {
    const auth = await requireApiAuth(['dashboard.home', 'admin.sync', 'history.draws']);
    if (!auth.ok) return auth.res;
    const rows = await query(
      `SELECT id, draw_year, issue_number, draw_date, week_day, lunar_year, numbers, zodiacs, colors, wuxings,
              special_number, special_zodiac, special_color, special_wuxing
       FROM draw_history WHERE status = 1 ORDER BY draw_date DESC, id DESC LIMIT 10`);
    return json({ latest: rows[0] ?? null, recent: rows });
  } catch (e) { return errorJson(e); }
}
