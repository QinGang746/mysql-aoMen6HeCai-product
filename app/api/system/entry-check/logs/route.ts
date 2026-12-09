// 平台提取器：执行记录（复用 conf_fetch_task，trigger_type='entrycheck'）
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { listEntryTasks } from '@/lib/fetch/categoryEntry';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.entryCheck.logs']);
  if (!auth.ok) return auth.res;
  const sp = req.nextUrl.searchParams;
  const r = await listEntryTasks({
    page: Number(sp.get('page') ?? 1),
    size: Number(sp.get('size') ?? 20),
  });
  return NextResponse.json(r, { headers: NO_STORE });
}
