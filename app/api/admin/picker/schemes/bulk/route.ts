// 挑码工具 · 方案收藏：批量删除当前用户自己的方案。
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.picker', 'admin.picker.schemes']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const ids = Array.isArray(b?.ids)
    ? [...new Set((b.ids as any[]).map((n) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 500)
    : [];
  if (!ids.length) return NextResponse.json({ error: '请选择要删除的方案' }, { status: 400, headers: NO_STORE });

  const [res]: any = await pool.query(
    `DELETE FROM conf_pick_scheme WHERE user_id = ? AND id IN (?)`,
    [auth.user.id, ids],
  );
  return NextResponse.json({ ok: true, deleted: Number(res.affectedRows ?? 0) }, { headers: NO_STORE });
}
