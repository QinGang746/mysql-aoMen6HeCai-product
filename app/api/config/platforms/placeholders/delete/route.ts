// 平台信息 → 数据清洗 → 占位清理：按选中 id 或当前筛选条件批量软删除占位记录。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { cacheInvalidate } from '@/lib/cache';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };
const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean', 'admin.predictions', 'admin.predictions.edit']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  if (b?.confirm !== true) return NextResponse.json({ error: '需要二次确认' }, { status: 400, headers: NO_STORE });

  const idsRaw = Array.isArray(b?.ids) ? b.ids : [];
  const ids = idsRaw.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 1000);
  const where = ["p.deleted_at IS NULL", "p.prediction_content IN ('不确定','不明确')"];
  const args: any[] = [];
  if (ids.length) {
    where.push('p.id IN (?)');
    args.push(ids);
  } else {
    const filters = b?.filters ?? {};
    const from = isDate(str(filters?.from, 10)) ? str(filters.from, 10) : '';
    const to = isDate(str(filters?.to, 10)) ? str(filters.to, 10) : '';
    const type = str(filters?.type, 20);
    const scope = filters?.scope === 'focus' ? 'focus' : 'all';
    const keyword = str(filters?.keyword, 100);
    if (from) { where.push('p.draw_date >= ?'); args.push(from); }
    if (to) { where.push('p.draw_date <= ?'); args.push(to); }
    if (type) { where.push('p.predict_type = ?'); args.push(type); }
    if (scope === 'focus') where.push('p.platform_id IN (SELECT id FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1)');
    if (keyword) {
      where.push('(p.platform_name LIKE ? OR p.channel_name LIKE ?)');
      const kw = `%${keyword}%`;
      args.push(kw, kw);
    }
  }

  const w = where.join(' AND ');
  const [cnt] = await query<{ n: number }>(`SELECT COUNT(*) n FROM prediction_record p WHERE ${w}`, args);
  const total = Number(cnt?.n ?? 0);
  const [res]: any = await pool.query(
    `UPDATE prediction_record p SET deleted_at = NOW() WHERE ${w} LIMIT 10000`,
    args,
  );
  const deleted = Number(res?.affectedRows ?? 0);
  cacheInvalidate('platformCleanSummary');
  await writeActionLog({
    operator: auth.user, action: 'PRED_DELETE', module: 'prediction', ip: clientIp(req),
    detail: `批量清理占位预测：${deleted} 条（匹配 ${total}${ids.length ? '，按选中 id' : '，按筛选条件'}）`,
  });
  return NextResponse.json({ ok: true, deleted, matched: total }, { headers: NO_STORE });
}