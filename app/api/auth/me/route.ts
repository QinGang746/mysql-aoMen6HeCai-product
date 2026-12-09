import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/guard';
import { getGrantedCodes, getPermissionCodes, getVisibleMenuTree } from '@/lib/auth/menus';

export const runtime = 'nodejs';

export async function GET() {
  const r = await getSessionUser();
  if ('error' in r) {
    return NextResponse.json(
      { error: '未登录或会话已失效', code: r.error },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  // 每次轮询只查一次授权，菜单树和 permissions 共用，减少轮询带来的数据库查询
  const granted = await getGrantedCodes(r.user.id, r.user.role);
  const [menus, permissions] = await Promise.all([
    getVisibleMenuTree(r.user, granted),
    getPermissionCodes(r.user, granted),
  ]);
  return NextResponse.json(
    { user: { ...r.user, sessionId: r.sessionId, deviceType: r.deviceType }, menus, permissions },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
