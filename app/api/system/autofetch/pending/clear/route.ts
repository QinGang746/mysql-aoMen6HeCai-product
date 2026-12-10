// 清空挂起区：只删除「未落库」的 conf_fetch_pending 记录，不影响已转正的历史数据和 prediction_record。
// body: { sheet?: string } —— 传 sheet 只清当前来源，不传清全部未落库数据。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

const localToday = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.autofetch.pending', 'system.autofetch.pending.operate']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => ({}));
  const sheet = typeof b?.sheet === 'string' ? b.sheet.trim() : '';
  if (!sheet && b?.sheet != null) return NextResponse.json({ error: 'sheet 参数不正确' }, { status: 400, headers: NO_STORE });

  // 清空「非当天」：按开奖日期（无开奖则按最新开奖+期号差推算）判断，只保留预期日期=今天的数据
  if (b?.scope === 'notToday') {
    const today = localToday();
    const pending = await query<{ id: number; draw_year: number; draw_no: number }>(
      `SELECT id, draw_year, draw_no FROM conf_fetch_pending WHERE flushed_at IS NULL`,
    );
    if (!pending.length) return NextResponse.json({ ok: true, deleted: 0, scope: 'notToday' }, { headers: NO_STORE });

    const years = [...new Set(pending.map((r) => Number(r.draw_year)))];
    const drawRows = await query<{ y: number; i: string; d: string }>(
      `SELECT draw_year y, issue_number i, DATE_FORMAT(draw_date,'%Y-%m-%d') d
         FROM draw_history WHERE status = 1 AND draw_year IN (?)`, [years],
    );
    const actual = new Map<string, string>();
    for (const r of drawRows) actual.set(`${Number(r.y)}-${Number(r.i)}`, r.d);
    const [latest] = await query<{ d: string; i: number }>(
      `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i FROM draw_history WHERE status = 1
        ORDER BY draw_date DESC, id DESC LIMIT 1`,
    );
    const expected = (year: number, issue: number): string | null => {
      if (!latest?.d) return null;
      const base = new Date(`${latest.d}T00:00:00`);
      base.setDate(base.getDate() + (Number(issue) - Number(latest.i)));
      const p = (n: number) => String(n).padStart(2, '0');
      return `${base.getFullYear()}-${p(base.getMonth() + 1)}-${p(base.getDate())}`;
    };
    const ids: number[] = [];
    for (const r of pending) {
      const d = actual.get(`${Number(r.draw_year)}-${Number(r.draw_no)}`) ?? expected(Number(r.draw_year), Number(r.draw_no));
      if (d !== today) ids.push(Number(r.id));
    }
    let deleted = 0;
    for (let i = 0; i < ids.length; i += 500) {
      const [res]: any = await pool.query(`DELETE FROM conf_fetch_pending WHERE flushed_at IS NULL AND id IN (?)`, [ids.slice(i, i + 500)]);
      deleted += Number(res?.affectedRows ?? 0);
    }
    await writeActionLog({
      operator: auth.user, action: 'AUTOFETCH_PENDING_CLEAR', module: 'autofetch', ip: clientIp(req),
      detail: `清空挂起区（非当天 ${today}）：删除 ${deleted} 条`,
    });
    return NextResponse.json({ ok: true, deleted, scope: 'notToday', today }, { headers: NO_STORE });
  }

  const [res]: any = sheet
    ? await pool.query(`DELETE FROM conf_fetch_pending WHERE flushed_at IS NULL AND source_sheet = ?`, [sheet])
    : await pool.query(`DELETE FROM conf_fetch_pending WHERE flushed_at IS NULL`);
  const deleted = Number(res?.affectedRows ?? 0);

  await writeActionLog({
    operator: auth.user, action: 'AUTOFETCH_PENDING_CLEAR', module: 'autofetch', ip: clientIp(req),
    detail: `清空挂起区${sheet ? `（来源 ${sheet}）` : '（全部未落库）'}：删除 ${deleted} 条`,
  });
  return NextResponse.json({ ok: true, deleted, sheet: sheet || null }, { headers: NO_STORE });
}
