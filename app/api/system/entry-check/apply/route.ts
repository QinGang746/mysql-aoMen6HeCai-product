// 平台提取器：确认写库（服务端从暂存表读，不信任前端内容）
// body: { batchNo, force?: number[], channels?: string[], onlyForce?: boolean }
//   force = 允许覆盖的 diff 行 id；channels = 只处理勾选栏目；onlyForce = 仅写勾选 diff
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { applyEntryBatch } from '@/lib/fetch/categoryEntry';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const maxDuration = 180;
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.entryCheck.apply']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => null);
  const batchNo = String(b?.batchNo ?? '').trim();
  if (!batchNo) return NextResponse.json({ error: '缺少 batchNo' }, { status: 400, headers: NO_STORE });
  const force = Array.isArray(b?.force) ? b.force.map(Number).filter(Number.isInteger) : [];
  const channels = Array.isArray(b?.channels) ? b.channels.map(String).filter(Boolean) : [];
  const onlyForce = b?.onlyForce === true;

  try {
    const r = await applyEntryBatch({ batchNo, force, channels, onlyForce, operatorId: auth.user.id });
    await writeActionLog({
      operator: auth.user, action: 'ENTRY_CHECK_APPLY', module: 'entryCheck', ip: clientIp(req),
      detail: `批次 ${batchNo}${channels.length ? `（栏目 ${channels.length} 个）` : ''}${onlyForce ? '（仅覆盖差异）' : ''}：新增 ${r.inserted}，更新 ${r.updated}，跳过 ${r.skipped}，挂起 ${r.pending}`,
    });
    return NextResponse.json({ ok: true, ...r }, { headers: NO_STORE });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'LOCKED') return NextResponse.json({ error: '已有写库操作在执行中，请稍后再试', code: 'LOCKED' }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ error: msg }, { status: 400, headers: NO_STORE });
  }
}
