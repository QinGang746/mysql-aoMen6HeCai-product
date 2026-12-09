// 系统自检：清理 30 天以前的运行记录（仅超管）
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireSuperAdmin } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;

  const [res]: any = await pool.query(
    `DELETE FROM conf_selfcheck_run WHERE started_at < DATE_SUB(NOW(), INTERVAL 30 DAY)`,
  );
  const deleted = Number(res.affectedRows ?? 0);
  try {
    await writeActionLog({
      operator: auth.user, action: 'SELFCHECK_CLEAN', module: 'system', ip: clientIp(req),
      detail: `清理系统自检记录：删除 30 天前 ${deleted} 条`,
    });
  } catch { /* 审计失败不影响结果 */ }
  return NextResponse.json({ ok: true, deleted }, { headers: NO_STORE });
}
