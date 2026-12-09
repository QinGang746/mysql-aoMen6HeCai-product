import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireSuperAdmin } from '@/lib/auth/guard';
import { getUserSystemGrantedCodes, replaceUserSystemMenus } from '@/lib/auth/menus';
import { writeActionLog } from '@/lib/auth/actionLog';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };

async function findTarget(idRaw: string | number) {
  const uid = Number(idRaw);
  if (!Number.isInteger(uid) || uid <= 0) return { error: '用户 id 不合法' };
  const rows = await query<any>(
    `SELECT id, username, role, status, deleted_at FROM conf_user_account WHERE id = ? LIMIT 1`,
    [uid],
  );
  const user = rows[0];
  if (!user || user.deleted_at) return { error: '用户不存在' };
  if (user.role === 'super_admin') return { error: '超级管理员默认拥有全部权限，无需配置' };
  return { uid, user };
}

export async function GET(req: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;
  const userId = new URL(req.url).searchParams.get('userId') || '';
  const t = await findTarget(userId);
  if ('error' in t) return NextResponse.json({ error: t.error }, { status: 400, headers: NO_STORE });
  return NextResponse.json({
    user: { id: t.uid, username: t.user.username, role: t.user.role, status: t.user.status },
    menuCodes: [...(await getUserSystemGrantedCodes(t.uid))],
  }, { headers: NO_STORE });
}

export async function PUT(req: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;

  const body = await req.json().catch(() => null);
  const t = await findTarget(body?.userId);
  if ('error' in t) return NextResponse.json({ error: t.error }, { status: 400, headers: NO_STORE });
  const codes = body?.menuCodes;
  if (!Array.isArray(codes) || codes.length > 200 || !codes.every((c: unknown) => typeof c === 'string' && c.length <= 64)) {
    return NextResponse.json({ error: 'menuCodes 格式不正确' }, { status: 400, headers: NO_STORE });
  }

  const result = await replaceUserSystemMenus(t.uid, codes, auth.user.id);
  const fmtItems = (items: { title: string }[]) => items.map((i) => i.title).join('、');
  const addTxt = result.addedItems.length ? `新增 ${result.addedItems.length} 项【${fmtItems(result.addedItems)}】` : '无新增';
  const rmTxt = result.removedItems.length ? `取消 ${result.removedItems.length} 项【${fmtItems(result.removedItems)}】` : '无取消';
  await writeActionLog({
    operator: auth.user,
    targetUserId: t.uid,
    targetUsername: t.user.username,
    action: 'SYSTEM_GRANT', module: 'permission',
    detail: `系统权限授权（${t.user.username}）：${addTxt}；${rmTxt}`,
  });
  return NextResponse.json({ user: { id: t.uid, username: t.user.username }, menuCodes: result.granted }, { headers: NO_STORE });
}
