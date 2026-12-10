// 挑码工具 · 方案收藏：删除当前用户自己的方案。
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };


// 共享 / 取消共享：仅创建者可操作；共享后所有拥有 admin.picker 的用户可见
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuthAll(['admin.picker', 'admin.picker.schemes']);
  if (!auth.ok) return auth.res;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: '方案 id 不合法' }, { status: 400, headers: NO_STORE });
  }
  const b = await req.json().catch(() => ({}));
  const shared = b?.isShared === true || b?.isShared === 1;
  const [res]: any = await pool.query(
    `UPDATE conf_pick_scheme SET is_shared = ? WHERE id = ? AND user_id = ?`,
    [shared ? 1 : 0, id, auth.user.id],
  );
  if (!res.affectedRows) return NextResponse.json({ error: '方案不存在或不是你创建的' }, { status: 404, headers: NO_STORE });
  return NextResponse.json({ ok: true, isShared: shared }, { headers: NO_STORE });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuthAll(['admin.picker', 'admin.picker.schemes']);
  if (!auth.ok) return auth.res;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: '方案 id 不合法' }, { status: 400, headers: NO_STORE });
  }
  const [res]: any = await pool.query(
    `DELETE FROM conf_pick_scheme WHERE id = ? AND user_id = ?`,
    [id, auth.user.id],
  );
  if (!res.affectedRows) return NextResponse.json({ error: '方案不存在' }, { status: 404, headers: NO_STORE });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
