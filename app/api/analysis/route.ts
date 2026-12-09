import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export const runtime = 'nodejs';

// 只读：新澳门六合彩已开奖记录（倒序，最新在前）。统计在前端完成，窗口由前端截取。
export async function GET() {
  try {
    const auth = await requireApiAuth(['history.freq', 'history.omission']);
    if (!auth.ok) return auth.res;
    const rows = await query(
      `SELECT draw_year, issue_number, draw_date, numbers, zodiacs, colors, wuxings
         FROM draw_history WHERE status = 1
        ORDER BY draw_date DESC, id DESC`);
    return json({ total: rows.length, draws: rows });
  } catch (e) { return errorJson(e); }
}
