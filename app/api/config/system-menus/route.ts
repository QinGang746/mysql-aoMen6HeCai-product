import { NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireSuperAdmin } from '@/lib/auth/guard';
import { getFullMenuTree, type MenuScope } from '@/lib/auth/menus';
import { writeActionLog } from '@/lib/auth/actionLog';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };

// 超管：查看完整菜单树（含敏感级别，供「系统菜单」设置面板使用）
export async function GET() {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;
  return NextResponse.json(
    { groups: await getFullMenuTree('super_admin') },
    { headers: NO_STORE },
  );
}

// 超管：设置某个菜单节点的敏感级别
export async function PATCH(req: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;

  const body = await req.json().catch(() => null);
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  const scope = body?.scope as MenuScope;
  if (!code || (scope !== 'business' && scope !== 'system')) {
    return NextResponse.json({ error: 'code 或 scope 不合法' }, { status: 400, headers: NO_STORE });
  }

  const rows = await query<{ code: string; title: string; menu_type: string; menu_scope: MenuScope }>(
    `SELECT code, title, menu_type, menu_scope FROM conf_menu WHERE code = ? LIMIT 1`,
    [code],
  );
  const row = rows[0];
  if (!row) return NextResponse.json({ error: '菜单不存在' }, { status: 404, headers: NO_STORE });
  if (row.menu_type === 'group') {
    return NextResponse.json(
      { error: '分组级别由「系统管理」固定，不支持单独修改' },
      { status: 400, headers: NO_STORE },
    );
  }
  if (row.menu_scope === scope) {
    return NextResponse.json({ ok: true, code, scope }, { headers: NO_STORE });
  }

  await pool.query(`UPDATE conf_menu SET menu_scope = ? WHERE code = ?`, [scope, code]);
  await writeActionLog({
    operator: auth.user,
    action: 'MENU_SCOPE', module: 'system',
    detail: `菜单「${row.title}」敏感级别：${row.menu_scope === 'system' ? '系统' : '业务'} → ${scope === 'system' ? '系统' : '业务'}`,
  });

  return NextResponse.json({ ok: true, code, scope }, { headers: NO_STORE });
}

// 超管：批量保存敏感级别（前端二次确认后提交）
export async function PUT(req: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;

  const body = await req.json().catch(() => null);
  const rawItems = body?.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 200) {
    return NextResponse.json({ error: 'items 格式不正确' }, { status: 400, headers: NO_STORE });
  }

  const items: { code: string; scope: MenuScope }[] = [];
  const seen = new Set<string>();
  for (const raw of rawItems) {
    const code = typeof raw?.code === 'string' ? raw.code.trim() : '';
    const scope = raw?.scope as MenuScope;
    if (!code || code.length > 64 || (scope !== 'business' && scope !== 'system') || seen.has(code)) {
      return NextResponse.json({ error: 'items 中存在不合法或重复的菜单' }, { status: 400, headers: NO_STORE });
    }
    seen.add(code);
    items.push({ code, scope });
  }

  const rows = await query<{ code: string; title: string; menu_type: string; menu_scope: MenuScope }>(
    `SELECT code, title, menu_type, menu_scope FROM conf_menu WHERE code IN (?)`,
    [items.map((i) => i.code)],
  );
  const byCode = new Map(rows.map((r) => [r.code, r]));
  if (items.some((i) => !byCode.has(i.code))) {
    return NextResponse.json({ error: '存在不存在的菜单' }, { status: 400, headers: NO_STORE });
  }
  if (items.some((i) => byCode.get(i.code)?.menu_type === 'group')) {
    return NextResponse.json({ error: '分组级别由「系统管理」固定，不支持单独修改' }, { status: 400, headers: NO_STORE });
  }

  const conn = await pool.getConnection();
  let updated = 0;
  try {
    await conn.beginTransaction();
    for (const item of items) {
      const row = byCode.get(item.code)!;
      if (row.menu_scope === item.scope) continue;
      await conn.query(`UPDATE conf_menu SET menu_scope = ? WHERE code = ?`, [item.scope, item.code]);
      await writeActionLog({
        operator: auth.user,
        action: 'MENU_SCOPE', module: 'system',
        detail: `菜单「${row.title}」敏感级别：${row.menu_scope === 'system' ? '系统' : '业务'} → ${item.scope === 'system' ? '系统' : '业务'}`,
      }, conn);
      updated += 1;
    }
    await conn.commit();
    return NextResponse.json({ ok: true, updated }, { headers: NO_STORE });
  } catch (e) {
    await conn.rollback();
    console.error('[system-menus] 保存敏感级别失败', e);
    return NextResponse.json({ error: '保存失败，请稍后再试' }, { status: 500, headers: NO_STORE });
  } finally {
    conn.release();
  }
}

