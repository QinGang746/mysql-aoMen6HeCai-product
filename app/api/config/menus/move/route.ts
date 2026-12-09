// 菜单结构管理：把二级菜单(item)移动到其它一级菜单(group)下。仅超级管理员可操作。
// 只改 conf_menu.parent_code / sort_order；授权(conf_user_menu)按 code 不变，分组归属随父级自动变化。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(['config.permissions']);
  if (!auth.ok) return auth.res;
  if (auth.user.role !== 'super_admin') {
    return NextResponse.json({ error: '仅超级管理员可调整菜单结构' }, { status: 403, headers: NO_STORE });
  }
  const b = await req.json().catch(() => null);
  const code = String(b?.code ?? '').trim();
  const parentCode = String(b?.parentCode ?? '').trim();
  if (!code || !parentCode) return NextResponse.json({ error: '缺少 code / parentCode' }, { status: 400, headers: NO_STORE });

  const rows = await query<any>(
    `SELECT code, title, parent_code, menu_type, menu_scope FROM conf_menu WHERE code IN (?, ?)`, [code, parentCode],
  );
  const item = rows.find((r) => r.code === code);
  const parent = rows.find((r) => r.code === parentCode);
  if (!item) return NextResponse.json({ error: '菜单不存在' }, { status: 400, headers: NO_STORE });
  if (item.menu_type !== 'item') return NextResponse.json({ error: '仅支持移动二级菜单（页面级 item）' }, { status: 400, headers: NO_STORE });
  if (!parent || parent.menu_type !== 'group' || parent.parent_code) {
    return NextResponse.json({ error: '目标必须是一级菜单目录（group）' }, { status: 400, headers: NO_STORE });
  }
  if (item.parent_code === parentCode) return NextResponse.json({ error: '已在该目录下' }, { status: 400, headers: NO_STORE });
  // 允许跨业务/系统范围移动：只改展示归属(parent_code)，menu_scope 保持不变 → 授权体系不变
  // （系统菜单仍走「系统授权」，业务菜单仍走「用户授权」；侧边栏分组名随新父级）
  const crossScope = item.menu_scope !== parent.menu_scope;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [mx] = await conn.query<any>(
      `SELECT COALESCE(MAX(sort_order), 0) m FROM conf_menu WHERE parent_code = ?`, [parentCode],
    );
    const nextSort = Number(mx[0]?.m ?? 0) + 10;
    await conn.query(`UPDATE conf_menu SET parent_code = ?, sort_order = ? WHERE code = ?`, [parentCode, nextSort, code]);
    await conn.commit();
    await writeActionLog({
      operator: auth.user, action: 'MENU_MOVE', module: 'permission', ip: clientIp(req),
      detail: `移动二级菜单【${item.title}】(${code})：${item.parent_code} → ${parentCode}（${parent.title}）${crossScope ? `；跨范围仅改展示，授权体系不变(${item.menu_scope})` : ''}`,
    });
    return NextResponse.json({ ok: true, code, parentCode, sortOrder: nextSort, crossScope }, { headers: NO_STORE });
  } catch (e) {
    await conn.rollback();
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: NO_STORE });
  } finally {
    conn.release();
  }
}