// 成本测算 · 当前用户已加入的来源 key（来源页 +/✓ 状态用）
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.picker.cost']);
  if (!auth.ok) return auth.res;
  const sourceType = req.nextUrl.searchParams.get('sourceType') || '';
  if (!['signal', 'scheme', 'manual'].includes(sourceType)) {
    return NextResponse.json({ error: 'sourceType 不合法' }, { status: 400, headers: NO_STORE });
  }
  const rows = await query<{ source_key: string }>(
    `SELECT source_key FROM conf_bet_calc_row WHERE user_id = ? AND source_type = ?`,
    [auth.user.id, sourceType],
  );
  return NextResponse.json({ keys: rows.map((r) => r.source_key) }, { headers: NO_STORE });
}