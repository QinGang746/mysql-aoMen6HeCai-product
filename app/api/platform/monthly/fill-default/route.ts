// 平台预测 · 按月批量补默认值：给「还没有录入预测」的启用平台补 content='不确定'。
// 当月只补到前天；历史月份补完整月；只为已有开奖的日期补，方便随后「更新结果」结算。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { cacheInvalidate } from '@/lib/cache';
import { addDays, localToday } from '@/lib/dates';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(['platform.monthly', 'admin.predictions.edit', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const month = String(b?.month ?? '').trim();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: '月份格式不正确' }, { status: 400, headers: NO_STORE });
  }
  const monthNo = Number(month.slice(5));
  if (monthNo < 1 || monthNo > 12) {
    return NextResponse.json({ error: '月份格式不正确' }, { status: 400, headers: NO_STORE });
  }
  const today = localToday();
  const curMonth = today.slice(0, 7);
  if (month > curMonth) {
    return NextResponse.json({ error: '不能为未来月份补默认值' }, { status: 400, headers: NO_STORE });
  }

  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(lastDay).padStart(2, '0')}`;
  const cutoff = month === curMonth ? addDays(today, -2) : monthEnd;
  const end = cutoff < monthEnd ? cutoff : monthEnd;
  if (end < monthStart) {
    return NextResponse.json({ ok: true, month, from: monthStart, to: null, days: 0, missing: 0, inserted: 0 }, { headers: NO_STORE });
  }

  const focus = b?.focus === true;
  const type = typeof b?.type === 'string' ? b.type.trim() : '';
  const keyword = String(b?.keyword ?? '').trim().slice(0, 100);
  const kw = keyword ? `%${keyword}%` : '';

  const draws = await query<any>(
    `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i FROM draw_history
      WHERE status = 1 AND draw_date >= ? AND draw_date <= ? ORDER BY draw_date, id`,
    [monthStart, end],
  );
  const dates = new Map<string, string>();
  for (const d of draws) if (!dates.has(d.d)) dates.set(d.d, d.i);
  if (!dates.size) {
    return NextResponse.json({ ok: true, month, from: monthStart, to: end, days: 0, missing: 0, inserted: 0 }, { headers: NO_STORE });
  }

  const plats = await query<any>(
    `SELECT id, plat_name, plat_predict_name, plat_type, source_sheet FROM platform_info
      WHERE deleted_at IS NULL AND plat_status = 1 ${focus ? 'AND plat_focus = 1' : ''} ${type ? 'AND plat_type = ?' : ''}
        ${keyword ? 'AND (plat_name LIKE ? OR plat_predict_name LIKE ?)' : ''}
      ORDER BY (plat_sort_no IS NULL), plat_sort_no, id`,
    [...(type ? [type] : []), ...(keyword ? [kw, kw] : [])],
  );
  const existing = await query<any>(
    `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, platform_id pid FROM prediction_record
      WHERE deleted_at IS NULL AND platform_id IS NOT NULL AND draw_date >= ? AND draw_date <= ?`,
    [monthStart, end],
  );
  const have = new Set(existing.map((r) => `${r.d}|${Number(r.pid)}`));

  const values: any[][] = [];
  const batch = `fill:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  for (const [date, issue] of dates) {
    const drawYear = Number(date.slice(0, 4));
    for (const p of plats) {
      if (have.has(`${date}|${Number(p.id)}`)) continue;
      values.push([
        Number(p.id), p.plat_name, p.plat_predict_name, p.source_sheet, p.plat_type,
        date, drawYear, issue, '不确定', null, '待开奖', '默认补录：未录入', '默认补录', batch,
      ]);
    }
  }

  let inserted = 0;
  for (let i = 0; i < values.length; i += 500) {
    const chunk = values.slice(i, i + 500);
    const [res]: any = await pool.query(
      `INSERT IGNORE INTO prediction_record
         (platform_id, platform_name, channel_name, source_sheet, predict_type,
          draw_date, draw_year, issue_number, prediction_content, killed_content, hit_result, remark, source_file, import_batch)
       VALUES ?`,
      [chunk],
    );
    inserted += Number(res.affectedRows ?? 0);
  }

  const insertedRows = inserted
    ? await query<any>(
      `SELECT id, DATE_FORMAT(draw_date,'%Y-%m-%d') d, platform_id p FROM prediction_record
        WHERE import_batch = ? AND deleted_at IS NULL`,
      [batch],
    )
    : [];

  try {
    await writeActionLog({
      operator: auth.user, action: 'PLAT_FILL_DEFAULT', module: 'platform', ip: clientIp(req),
      detail: `平台预测补默认值 ${month}（${focus ? '重点关注' : type || '全部'}，截至 ${end}）：缺失 ${values.length} 条，写入 ${inserted} 条`,
    });
  } catch { /* 审计失败不影响结果 */ }

  cacheInvalidate('platformCleanSummary');
  return NextResponse.json({
    ok: true, month, from: monthStart, to: end, days: dates.size,
    candidates: plats.length, missing: values.length, inserted, batch, insertedRows,
  }, { headers: NO_STORE });
}
