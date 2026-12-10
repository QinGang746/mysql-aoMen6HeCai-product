// 单栏目试采：拉取该栏目最新 1 期并解析（不写库），用于配置调试即时验证。
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth, requireApiAuthAll } from '@/lib/auth/guard';
import { fetchForReview } from '@/lib/fetch/task';

export const runtime = 'nodejs';
export const maxDuration = 120;
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const tabAuth = await requireApiAuthAll(['system.autofetch.sources']);
  if (!tabAuth.ok) return tabAuth.res;
  const auth = await requireApiAuth(['system.autofetch.sources.test', 'system.autofetch.sources.testBatch']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => ({}));
  const id = Number(b.platformId);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '缺少栏目 id' }, { status: 400 });
  const r = await fetchForReview({ platformIds: [id], maxDraws: 1 });
  return NextResponse.json({ ok: true, ...r }, { headers: NO_STORE });
}