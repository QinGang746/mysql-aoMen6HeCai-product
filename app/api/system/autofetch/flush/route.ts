// 手动结算落库：结算历史待开奖 + 把已有开奖数据的挂起记录落库（与保存时自动结算同逻辑）。
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/guard';
import { settlePendingRecords, flushPending } from '@/lib/fetch/ingest';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(['system.autofetch.monitor.run', 'system.autofetch.run', 'system.autofetch.pending.operate']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => ({}));
  const force = !!b.force;
  const onlyToday = b.scope === 'today';
  const settled = await settlePendingRecords();
  const flushed = await flushPending(force, { onlyToday });
  await writeActionLog({ operator: auth.user, action: 'AUTOFETCH_FLUSH', module: 'autofetch', ip: clientIp(req), detail: `${force ? '强制' : ''}结算落库${onlyToday ? '（仅今天）' : ''}：结算待开奖 ${settled} 条 · 挂起落库 ${flushed} 条` });
  return NextResponse.json({ ok: true, settled, flushed });
}