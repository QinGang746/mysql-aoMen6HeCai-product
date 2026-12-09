// 手动采集·增量辅助：返回指定日期区间内「已有预测数据」的栏目（platform_info.id）。
// 前端开启「仅补未获取」时，用全部启用栏目 - 本接口返回的栏目 = 本次需要拉取的栏目。
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(['system.autofetch.execute']);
  if (!auth.ok) return auth.res;
  const sp = req.nextUrl.searchParams;
  const from = sp.get('dateFrom') ?? '';
  const to = sp.get('dateTo') ?? from;
  if (!isDate(from) || !isDate(to)) {
    return NextResponse.json({ error: '日期格式不正确' }, { status: 400, headers: NO_STORE });
  }
  const rows = await query<{ pid: number }>(
    `SELECT DISTINCT p.platform_id pid
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
      WHERE p.deleted_at IS NULL
        AND p.platform_id IS NOT NULL
        AND p.draw_date >= ? AND p.draw_date <= ?
        AND (i.id IS NULL OR i.plat_status = 1)`,
    [from, to],
  );
  return NextResponse.json({
    dateFrom: from, dateTo: to,
    covered: rows.map((r) => Number(r.pid)),
  }, { headers: NO_STORE });
}
