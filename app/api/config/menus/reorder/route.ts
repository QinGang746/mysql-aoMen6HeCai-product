// 菜单结构管理：批量保存一级目录 / 二级菜单的显示顺序。仅超级管理员可操作。
// body: { groups: string[]; children: { parentCode: string; codes: string[] }[] }
// 只改 conf_menu.sort_order，不改 parent_code / 授权；写 MENU_SORT 审计。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { clearMenuCache } from '@/lib/auth/menus';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(['config.permissions']);
  if (!auth.ok) return auth.res;
  if (auth.user.role !== 'super_admin') {
    return NextResponse.json({ error: '仅超级管理员可调整菜单顺序' }, { status: 403, headers: NO_STORE });
  }
  const b = await req.json().catch(() => null);
  if (!b || !Array.isArray(b.groups) || !Array.isArray(b.children)) {
    return NextResponse.json({ error: '缺少 groups / children' }, { status: 400, headers: NO_STORE });
  }
  const groupOrder: string[] = b.groups.map((x: unknown) => String(x));
  const childInput: { parentCode: string; codes: string[] }[] = b.children.map((x: any) => ({
    parentCode: String(x?.parentCode ?? ''),
    codes: Array.isArray(x?.codes) ? x.codes.map((c: unknown) => String(c)) : [],
  }));

  const rows = await query<{ code: string; parent_code: string | null; menu_type: string }>(
    `SELECT code, parent_code, menu_type FROM conf_menu`,
  );
  const rootGroups = rows.filter((r) => r.menu_type === 'group' && !r.parent_code).map((r) => r.code);
  if (!sameSet(groupOrder, rootGroups) || new Set(groupOrder).size !== groupOrder.length) {
    return NextResponse.json({ error: '分组顺序必须包含全部一级目录且不能重复' }, { status: 400, headers: NO_STORE });
  }
  const itemCodesOf = (parent: string) => rows.filter((r) => r.menu_type === 'item' && r.parent_code === parent).map((r) => r.code);
  for (const c of childInput) {
    if (!rootGroups.includes(c.parentCode)) {
      return NextResponse.json({ error: `未知目录：${c.parentCode}` }, { status: 400, headers: NO_STORE });
    }
    const expected = itemCodesOf(c.parentCode);
    if (!sameSet(c.codes, expected) || new Set(c.codes).size !== c.codes.length) {
      return NextResponse.json({ error: `目录 ${c.parentCode} 的页面顺序必须包含全部子菜单且不能重复` }, { status: 400, headers: NO_STORE });
    }
  }
  if (childInput.length !== rootGroups.length) {
    return NextResponse.json({ error: '每个一级目录都必须提供页面顺序' }, { status: 400, headers: NO_STORE });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (let i = 0; i < groupOrder.length; i++) {
      await conn.query(`UPDATE conf_menu SET sort_order = ? WHERE code = ? AND menu_type = 'group'`, [(i + 1) * 10, groupOrder[i]]);
    }
    let itemCount = 0;
    for (const c of childInput) {
      for (let i = 0; i < c.codes.length; i++) {
        await conn.query(`UPDATE conf_menu SET sort_order = ? WHERE code = ? AND parent_code = ? AND menu_type = 'item'`, [(i + 1) * 10, c.codes[i], c.parentCode]);
        itemCount++;
      }
    }
    await conn.commit();
    clearMenuCache();
    await writeActionLog({
      operator: auth.user, action: 'MENU_SORT', module: 'permission', ip: clientIp(req),
      detail: `调整菜单顺序：一级目录 ${groupOrder.length} 个、二级页面 ${itemCount} 个（只改 sort_order）`,
    });
    return NextResponse.json({ ok: true, groups: groupOrder.length, items: itemCount }, { headers: NO_STORE });
  } catch (e) {
    await conn.rollback();
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: NO_STORE });
  } finally {
    conn.release();
  }
}
