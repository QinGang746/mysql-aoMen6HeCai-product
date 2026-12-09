import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { getGrantedCodes, getSystemMenuCodes, replaceUserMenus } from '@/lib/auth/menus';
import { roleRank } from '@/lib/auth/roles';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';

async function findTarget(idRaw: string) {
  const uid = Number(idRaw);
  if (!Number.isInteger(uid) || uid <= 0) return { error: '用户 id 不合法' };
  const rows = await query<any>(
    `SELECT id, username, nickname, role, status, deleted_at FROM conf_user_account WHERE id = ? LIMIT 1`,
    [uid],
  );
  if (!rows[0] || rows[0].deleted_at) return { error: '用户不存在' };
  return { uid, user: rows[0] };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(['config.permissions']);
  if (!auth.ok) return auth.res;
  const { id } = await params;
  const t = await findTarget(id);
  if ('error' in t) return NextResponse.json({ error: t.error }, { status: 400 });
  // 用户授权只返回业务权限；系统权限在「系统授权」中单独维护
  const codes = [...(await getGrantedCodes(t.uid, t.user.role))];
  const systemCodes = await getSystemMenuCodes();
  const visibleCodes = codes.filter((c) => !systemCodes.has(c));
  return NextResponse.json(
    { menuCodes: visibleCodes },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(['config.permissions']);
  if (!auth.ok) return auth.res;
  const { id } = await params;
  const t = await findTarget(id);
  if ('error' in t) return NextResponse.json({ error: t.error }, { status: 400 });
  if (t.user.role === 'super_admin') {
    return NextResponse.json({ error: '超级管理员默认拥有全部权限，无需配置' }, { status: 400 });
  }
  if (roleRank(auth.user.role) <= roleRank(t.user.role)) {
    return NextResponse.json({ error: '只能修改比自己角色低的用户权限' }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const codes = body?.menuCodes;
  if (!Array.isArray(codes) || codes.length > 200 || !codes.every((c: unknown) => typeof c === 'string' && c.length <= 64)) {
    return NextResponse.json({ error: 'menuCodes 格式不正确' }, { status: 400 });
  }

  const systemCodes = await getSystemMenuCodes();
  if (codes.some((c) => systemCodes.has(c))) {
    return NextResponse.json({ error: '系统权限请在「系统授权」中配置' }, { status: 403 });
  }

  const result = await replaceUserMenus(t.uid, codes, auth.user.id, auth.user.role);
  result.granted = result.granted.filter((c) => !systemCodes.has(c));
  const fmtItems = (items: { title: string }[]) => items.map((i) => i.title).join('、');
  const addTxt = result.addedItems.length ? `新增 ${result.addedItems.length} 项【${fmtItems(result.addedItems)}】` : '无新增';
  const rmTxt = result.removedItems.length ? `取消 ${result.removedItems.length} 项【${fmtItems(result.removedItems)}】` : '无取消';
  await writeActionLog({ operator: auth.user, targetUserId: t.uid, targetUsername: t.user.username, action: 'PERM_SAVE', module: 'permission', ip: clientIp(req), detail: `保存业务权限（${t.user.username}）：${addTxt}；${rmTxt}` });
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
