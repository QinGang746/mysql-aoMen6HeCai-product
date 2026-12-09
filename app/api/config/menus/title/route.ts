// 菜单名称管理（仅超级管理员）：只更新 conf_menu.title（侧边栏/权限树的显示名）。
// 不改 code / path / parent_code / menu_type / menu_scope，也不动任何授权数据。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { clearMenuCache } from '@/lib/auth/menus';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(['config.permissions']);
  if (!auth.ok) return auth.res;
  if (auth.user.role !== 'super_admin') {
    return NextResponse.json({ error: '仅超级管理员可修改菜单名称' }, { status: 403, headers: NO_STORE });
  }
  const b = await req.json().catch(() => null);
  if (!b || !Array.isArray(b.items) || !b.items.length) {
    return NextResponse.json({ error: '缺少 items（要修改的菜单名称）' }, { status: 400, headers: NO_STORE });
  }
  if (b.items.length > 200) {
    return NextResponse.json({ error: '一次最多修改 200 个菜单名称' }, { status: 400, headers: NO_STORE });
  }

  const byCode = new Map<string, string>();
  for (const it of b.items) {
    const code = String(it?.code ?? '').trim();
    const title = String(it?.title ?? '').trim();
    if (!code) return NextResponse.json({ error: '菜单 code 不能为空' }, { status: 400, headers: NO_STORE });
    if (!title) return NextResponse.json({ error: `菜单 ${code} 的名称不能为空` }, { status: 400, headers: NO_STORE });
    if (title.length > 50) return NextResponse.json({ error: `菜单 ${code} 的名称超过 50 个字符` }, { status: 400, headers: NO_STORE });
    byCode.set(code, title);
  }

  const codes = [...byCode.keys()];
  const rows = await query<{ code: string; title: string }>(
    `SELECT code, title FROM conf_menu WHERE code IN (?)`, [codes],
  );
  const cur = new Map(rows.map((r) => [r.code, r.title]));
  const missing = codes.filter((c) => !cur.has(c));
  if (missing.length) {
    return NextResponse.json({ error: `菜单不存在：${missing.slice(0, 5).join('、')}` }, { status: 400, headers: NO_STORE });
  }
  const changes = codes
    .map((code) => ({ code, from: cur.get(code)!, to: byCode.get(code)! }))
    .filter((x) => x.from !== x.to);

  if (changes.length) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const x of changes) {
        await conn.query(`UPDATE conf_menu SET title = ? WHERE code = ?`, [x.to, x.code]);
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: NO_STORE });
    } finally {
      conn.release();
    }
    // 侧边栏菜单树有 10s 进程内缓存，名称改完立即失效
    clearMenuCache();
    const brief = changes.slice(0, 10).map((x) => `${x.code}: ${x.from} → ${x.to}`).join('；');
    await writeActionLog({
      operator: auth.user, action: 'MENU_RENAME', module: 'permission', ip: clientIp(req),
      detail: `修改菜单名称 ${changes.length} 个（仅显示，不影响权限）：${brief}${changes.length > 10 ? ' …' : ''}`,
    });
  }

  return NextResponse.json({ ok: true, updated: changes.length, changes }, { headers: NO_STORE });
}
