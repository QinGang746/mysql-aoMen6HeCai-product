// 拉取供预览（不写库）：获取最新数据 / 按指定期号获取
// body: { platformIds?: number[], onlyDraw?: number }
// 返回逐条解析结果 + 与库内比对（new/same/diff/挂起），由前端确认后再调 /save
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/guard';
import { fetchForReview } from '@/lib/fetch/task';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const maxDuration = 300;
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(['system.autofetch.monitor.run', 'system.autofetch.run']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => ({}));

  const platformIds = Array.isArray(b.platformIds)
    ? b.platformIds.map(Number).filter(Number.isInteger)
    : null;
  const onlyDraw = Number.isInteger(Number(b.onlyDraw)) && Number(b.onlyDraw) > 0 ? Number(b.onlyDraw) : null;
  const maxDraws = Number.isInteger(Number(b.maxDraws)) && Number(b.maxDraws) > 0 ? Number(b.maxDraws) : null;
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const dateFrom = typeof b.dateFrom === 'string' && dateRe.test(b.dateFrom) ? b.dateFrom : null;
  const dateTo = typeof b.dateTo === 'string' && dateRe.test(b.dateTo) ? b.dateTo : null;

  const r = await fetchForReview({ platformIds, onlyDraw, maxDraws, dateFrom, dateTo });
  // 批量逐栏目拉取时由前端统一调 /fetch-log 记一条任务，避免每栏目一条审计
  if (b.log !== false) {
    await writeActionLog({ operator: auth.user, action: 'AUTOFETCH_FETCH', module: 'autofetch', ip: clientIp(req), detail: `拉取 ${r.channels} 个栏目${dateFrom ? `（${dateFrom}~${dateTo}）` : onlyDraw ? `（${onlyDraw}期）` : '（近期）'}：解析 ${r.rows.length} 条 · 失败 ${r.errors.length} 个栏目` });
  }
  return NextResponse.json({ ok: true, ...r }, { headers: NO_STORE });
}
