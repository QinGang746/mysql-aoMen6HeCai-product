// 成本测算 · 清理 30 天前历史（物理删除）
// 普通用户：仅本人；管理员 / 超管：全部用户。
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.picker.cost']);
  if (!auth.ok) return auth.res;
  const all = auth.user.role === 'admin' || auth.user.role === 'super_admin';
  const sql = all
    ? `DELETE FROM conf_bet_calc_row WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY)`
    : `DELETE FROM conf_bet_calc_row WHERE user_id = ? AND created_at < DATE_SUB(NOW(), INTERVAL 30 DAY)`;
  const args = all ? [] : [auth.user.id];
  const [res]: any = await pool.query(sql, args);
  const deleted = Number(res?.affectedRows ?? 0);

  await writeActionLog({
    operator: auth.user, action: 'COST_CALC_CLEAN', module: 'system', ip: clientIp(req),
    detail: `清理 30 天前成本测算：${all ? '全部用户' : '仅本人'}，删除 ${deleted} 条`,
  });
  return NextResponse.json({ ok: true, deleted, scope: all ? 'all' : 'mine' }, { headers: NO_STORE });
}