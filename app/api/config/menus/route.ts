import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/guard';
import { getFullMenuTree } from '@/lib/auth/menus';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await requireApiAuth(['config.permissions']);
  if (!auth.ok) return auth.res;
  // 超管可看全量（含系统菜单），供「菜单结构」移动系统侧菜单；其他人仅业务
  const includeSystem = new URL(req.url).searchParams.get('includeSystem') === '1' && auth.user.role === 'super_admin';
  return NextResponse.json(
    { groups: await getFullMenuTree(auth.user.role, includeSystem) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
