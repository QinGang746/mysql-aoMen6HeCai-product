// 左侧时间目录数据（复用现有 dayNavData：与「预测数据（录入）」同款样式）
import { NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { dayNavData } from '@/lib/daynav';
import { SHEET_ORDER } from '@/lib/platform';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const auth = await requireApiAuthAll(['system.autofetch.monitor']);
  if (!auth.ok) return auth.res;
  const data = await dayNavData(SHEET_ORDER, { usePlatformSheet: true, allSheets: true });
  return NextResponse.json(data, { headers: NO_STORE });
}
