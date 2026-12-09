// 平台提取器：按批次查暂存明细（差异检查 Tab）
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { listStageRows } from '@/lib/fetch/categoryEntry';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.entryCheck.check']);
  if (!auth.ok) return auth.res;
  const sp = req.nextUrl.searchParams;
  const batchNo = String(sp.get('batchNo') ?? '').trim();
  if (!batchNo) return NextResponse.json({ error: '缺少 batchNo' }, { status: 400, headers: NO_STORE });
  const status = sp.get('status') ?? 'all';
  const channelName = sp.get('channelName') || null;
  const rows = await listStageRows({ batchNo, status, channelName });
  return NextResponse.json({ rows }, { headers: NO_STORE });
}
