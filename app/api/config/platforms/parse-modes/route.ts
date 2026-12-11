// 平台信息 · 解析方案批量配置
// GET  返回全部平台栏目（含停用）及当前 parse_modes，供页面筛选/勾选
// POST 批量统一设置多个栏目的解析方案（parse_modes 为有序数组，按顺序回退解析）
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { listApiChannels } from '@/lib/fetch/sources';
import { PARSE_MODE_OPTIONS, normalizeParseModes } from '@/lib/fetch/parseModes';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };
const MODE_KEYS = new Set<string>(PARSE_MODE_OPTIONS.map((m) => m.key));

export async function GET() {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.parse']);
  if (!auth.ok) return auth.res;
  const channels = await listApiChannels({ includeDisabled: true });
  return NextResponse.json({ channels }, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.parse']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const ids = Array.isArray(b.ids)
    ? [...new Set(b.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0))]
    : [];
  if (!ids.length) return NextResponse.json({ error: '请选择平台栏目' }, { status: 400, headers: NO_STORE });
  if (ids.length > 1000) return NextResponse.json({ error: '单次最多 1000 个栏目' }, { status: 400, headers: NO_STORE });

  const rawModes = Array.isArray(b.parseModes) ? b.parseModes.map(String) : [];
  if (!rawModes.length) return NextResponse.json({ error: '请选择解析方案' }, { status: 400, headers: NO_STORE });
  const invalid = rawModes.filter((m: string) => !MODE_KEYS.has(m));
  if (invalid.length) return NextResponse.json({ error: `解析方案不合法：${invalid.join('、')}` }, { status: 400, headers: NO_STORE });
  const modes = normalizeParseModes(rawModes);

  const [res]: any = await pool.query(
    `UPDATE platform_info SET parse_modes = CAST(? AS JSON)
      WHERE id IN (?) AND deleted_at IS NULL`,
    [JSON.stringify(modes), ids],
  );
  const success = Number(res.affectedRows ?? 0);

  try {
    await writeActionLog({
      operator: auth.user, action: 'PLATFORM_PARSE_MODES', module: 'platform',
      ip: clientIp(req),
      detail: `批量设置解析方案：${modes.join(' → ')}；请求 ${ids.length} 个栏目，更新 ${success} 个`,
    });
  } catch { /* 审计失败不影响配置结果 */ }

  return NextResponse.json({ ok: true, success, modes }, { headers: NO_STORE });
}
