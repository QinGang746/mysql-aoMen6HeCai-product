// 挑码工具：按农历年返回 49 个号码及其生肖/波色/五行/大小/单双/头尾属性。
// GET ?year=2026 —— 不传时取今天所属农历年（对照表未覆盖则回退最新开奖农历年）。
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { lunarYearOf, zodiacOfYear } from '@/lib/lotteryMap';
import { loadNumberMap } from '@/lib/numberMapDb';
import { toPickNumber } from '@/lib/picker';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(['admin.picker']);
  if (!auth.ok) return auth.res;

  const rows = await query<{ y: number }>(
    `SELECT DISTINCT lunar_year y FROM conf_number_map ORDER BY y`,
  );
  const years = rows.map((r) => Number(r.y)).filter((y) => Number.isFinite(y) && y > 0);
  if (!years.length) {
    return NextResponse.json({ error: '号码对照表为空，请先执行号码对照落库 SQL' }, { status: 404, headers: NO_STORE });
  }
  const [latest] = await query<{ ly: number }>(
    `SELECT lunar_year ly FROM draw_history WHERE status = 1 ORDER BY draw_date DESC, id DESC LIMIT 1`,
  );
  const latestLy = Number(latest?.ly) || 0;
  const currentYear = lunarYearOf(new Date().toISOString().slice(0, 10));
  const defaultYear = years.includes(currentYear)
    ? currentYear
    : latestLy && years.includes(latestLy)
      ? latestLy
      : (years.includes(2026) ? 2026 : years[years.length - 1]);
  const qYear = Number(req.nextUrl.searchParams.get('year'));
  const year = years.includes(qYear) ? qYear : defaultYear;

  const list = await loadNumberMap(year);
  return NextResponse.json({
    years,
    currentYear,
    defaultYear,
    year,
    yearZodiac: Object.fromEntries(years.map((y) => [y, zodiacOfYear(y)])),
    rows: list.map(toPickNumber),
  }, { headers: NO_STORE });
}
