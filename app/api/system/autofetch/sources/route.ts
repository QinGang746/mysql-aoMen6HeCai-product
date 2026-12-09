// 数据源列表：来自 platform_info（接口获取配置已并入该表）
import { NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { listApiChannels } from '@/lib/fetch/sources';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const auth = await requireApiAuthAll(['system.autofetch.sources']);
  if (!auth.ok) return auth.res;
  const channels = await listApiChannels({ includeDisabled: true });
  return NextResponse.json({ channels }, { headers: NO_STORE });
}
