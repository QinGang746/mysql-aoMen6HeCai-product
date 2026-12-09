import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export async function GET() {
  try {
    const auth = await requireApiAuth();
    if (!auth.ok) return auth.res;
    const rows = await query(
      `SELECT l.lunar_year, l.spring_festival, l.ganzhi, COUNT(d.id) draws
       FROM lunar_calendar l LEFT JOIN draw_history d ON d.lunar_year = l.lunar_year
       GROUP BY l.lunar_year, l.spring_festival, l.ganzhi ORDER BY l.lunar_year DESC`);
    return json({ rows });
  } catch (e) { return errorJson(e); }
}
