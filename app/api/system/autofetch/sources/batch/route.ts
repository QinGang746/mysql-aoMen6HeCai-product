// 批量开启/关闭接口获取：直接一条 UPDATE 改库表（快），不逐栏目循环。
// 开启时 api_method 由读取端按网址格式自动判定，无需在此逐个校验。
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}));
  const enabled = !!b.enabled;
  const auth = await requireApiAuthAll([
    'system.autofetch.sources',
    enabled ? 'system.autofetch.sources.batchOn' : 'system.autofetch.sources.batchOff',
  ]);
  if (!auth.ok) return auth.res;
  const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0) : [];
  if (!ids.length) return NextResponse.json({ error: '缺少栏目 ids' }, { status: 400, headers: NO_STORE });
  if (ids.length > 1000) return NextResponse.json({ error: '单次最多 1000 个栏目' }, { status: 400, headers: NO_STORE });

  const [res]: any = await pool.query(
    `UPDATE platform_info SET api_enabled = ? WHERE id IN (?) AND deleted_at IS NULL`,
    [enabled ? 1 : 0, ids],
  );
  const success = Number(res.affectedRows ?? 0);
  await writeActionLog({ operator: auth.user, action: enabled ? 'AUTOFETCH_ENABLE' : 'AUTOFETCH_DISABLE', module: 'autofetch', ip: clientIp(req), detail: `批量${enabled ? '开启' : '关闭'}接口获取：${success} 个栏目（请求 ${ids.length}）` });
  return NextResponse.json({ ok: true, success, failed: [] }, { headers: NO_STORE });
}