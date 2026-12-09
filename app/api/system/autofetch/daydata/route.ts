// 手动采集：所选日期已入库的预测记录（未拉取时右侧展示历史已获取数据）。
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.autofetch.monitor']);
  if (!auth.ok) return auth.res;
  const date = req.nextUrl.searchParams.get('date') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: '日期格式不正确' }, { status: 400, headers: NO_STORE });
  const rows = await query<any>(
    `SELECT p.id, p.platform_id, COALESCE(i.plat_name, p.platform_name) platform_name, COALESCE(i.plat_predict_name, p.channel_name) channel_name,
            p.predict_type, COALESCE(i.source_sheet, p.source_sheet) source_sheet, p.issue_number,
            p.prediction_content, p.killed_content, p.hit_result, p.source_file
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.draw_date = ? AND (i.id IS NULL OR i.plat_status = 1)
      ORDER BY platform_name, channel_name, p.id`,
    [date],
  );
  const [issue] = await query<{ i: string }>(
    `SELECT issue_number i FROM draw_history WHERE status=1 AND draw_date=? LIMIT 1`, [date],
  );
  return NextResponse.json({ date, issue: issue?.i ?? null, rows }, { headers: NO_STORE });
}