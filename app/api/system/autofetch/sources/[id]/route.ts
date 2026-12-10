// 接口获取配置 + 平台信息编辑（布局对齐「平台信息-编辑平台信息」）
// GET  返回完整平台行（含 api_* 配置），供编辑弹窗初始化
// PUT  只管 api_* 字段；平台基础/链接/展示字段的保存走 /api/config/platforms/[id]（复用其名称联动逻辑）
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuth, requireApiAuthAll } from '@/lib/auth/guard';
import { patchApiConfig } from '@/lib/fetch/sources';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await requireApiAuthAll(['system.autofetch.sources']);
  if (!auth.ok) return auth.res;
  const { id } = await params;
  const pid = Number(id);
  if (!Number.isInteger(pid)) return NextResponse.json({ error: 'id 不合法' }, { status: 400, headers: NO_STORE });
  const rows = await query<any>(
    `SELECT * FROM platform_info WHERE id = ? AND deleted_at IS NULL LIMIT 1`, [pid],
  );
  if (!rows.length) return NextResponse.json({ error: '平台栏目不存在' }, { status: 404, headers: NO_STORE });
  return NextResponse.json({ platform: rows[0] }, { headers: NO_STORE });
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const tabAuth = await requireApiAuthAll(['system.autofetch.sources']);
  if (!tabAuth.ok) return tabAuth.res;
  const auth = await requireApiAuth(['system.autofetch.sources.edit', 'system.autofetch.sources.api']);
  if (!auth.ok) return auth.res;
  const { id } = await params;
  const pid = Number(id);
  if (!Number.isInteger(pid)) return NextResponse.json({ error: 'id 不合法' }, { status: 400, headers: NO_STORE });
  const b = await req.json().catch(() => null);
  if (!b) return NextResponse.json({ error: '请求体不是合法 JSON' }, { status: 400, headers: NO_STORE });

  const r = await patchApiConfig(pid, {
    ...(b.apiEnabled !== undefined ? { apiEnabled: !!b.apiEnabled } : {}),
    ...(b.contentLabel !== undefined ? { contentLabel: String(b.contentLabel ?? '') || null } : {}),
    ...(b.perPage !== undefined ? { perPage: Number(b.perPage) } : {}),
    ...(b.fetchTag !== undefined ? { fetchTag: String(b.fetchTag ?? '') || null } : {}),
    ...(b.parseModes !== undefined ? { parseModes: b.parseModes } : {}),
  });
  if (!r.ok) {
    return NextResponse.json({ error: r.error ?? '操作失败' }, { status: 400, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
