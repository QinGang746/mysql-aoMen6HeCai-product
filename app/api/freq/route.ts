import { query } from '@/lib/db';
import { buildFreq } from '@/lib/freq';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 频率统计 / 首页概览：基于已开奖(status=1)的特码
// year：具体年份 / 'latest'=库中最新一年 / 'all' 或不传=全部（首页概览依赖「不传=全部」）
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['dashboard.home', 'history.freq']);
    if (!auth.ok) return auth.res;
    const yp = new URL(req.url).searchParams.get('year') ?? '';
    const all = await query<any>(
      `SELECT draw_year, draw_date, issue_number, special_number, special_zodiac, special_color, special_wuxing
       FROM draw_history WHERE status = 1 ORDER BY draw_date DESC, id DESC`);
    const years: number[] = [...new Set<number>(all.map((r) => r.draw_year))];
    const curYear = years[0];
    const year = yp === 'latest' ? curYear : Number(yp) || 0;
    const curRows = all.filter((r) => r.draw_year === curYear);
    const cur = buildFreq(curRows);
    const main = year === curYear ? cur : buildFreq(year ? all.filter((r) => r.draw_year === year) : all);
    return json({
      ...main, year: year || null, years,
      cur: { year: curYear, total: cur.total, zodFreq: cur.zodFreq, zodGap: cur.zodGap },
    });
  } catch (e) { return errorJson(e); }
}
