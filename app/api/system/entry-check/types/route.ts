// 平台提取器：数据源 + 类型列表（含 tags/期望个数/解析器）
import { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { listEntrySources, listEntryTypes } from '@/lib/fetch/categoryEntry';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.entryCheck.fetch']);
  if (!auth.ok) return auth.res;
  const sourceKey = req.nextUrl.searchParams.get('sourceKey') || null;
  const [sources, types] = await Promise.all([listEntrySources(), listEntryTypes(sourceKey)]);
  return NextResponse.json({ sources, types }, { headers: NO_STORE });
}
