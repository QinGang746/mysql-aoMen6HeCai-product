// 任务列表（分页） / 任务详情（含每个数据源的明细日志）
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.autofetch.logs']);
  if (!auth.ok) return auth.res;

  const idParam = req.nextUrl.searchParams.get('id');
  if (idParam) {
    const id = Number(idParam);
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'id 不合法' }, { status: 400, headers: NO_STORE });
    const task = await query<any>(
      `SELECT t.*, DATE_FORMAT(t.started_at,'%Y-%m-%d %H:%i:%s') started_fmt,
              DATE_FORMAT(t.finished_at,'%Y-%m-%d %H:%i:%s') finished_fmt,
              u.username operator
         FROM conf_fetch_task t LEFT JOIN conf_user_account u ON u.id = t.operator_id
        WHERE t.id = ?`, [id],
    );
    if (!task.length) return NextResponse.json({ error: '任务不存在' }, { status: 404, headers: NO_STORE });
    const logs = await query<any>(
      `SELECT l.* FROM conf_fetch_log l
        WHERE l.task_id = ? ORDER BY l.id`, [id],
    );
    return NextResponse.json({ task: task[0], logs }, { headers: NO_STORE });
  }

  const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') ?? 1));
  const size = Math.min(50, Math.max(1, Number(req.nextUrl.searchParams.get('size') ?? 20)));
  const statusRaw = req.nextUrl.searchParams.get('status') ?? '';
  const status = ['success', 'partial', 'failed', 'running'].includes(statusRaw) ? statusRaw : '';
  const where = status ? 'WHERE t.status = ?' : '';
  const args = status ? [status] : [];
  const total = await query<{ n: number }>(`SELECT COUNT(*) n FROM conf_fetch_task t ${where}`, args);
  const tasks = await query<any>(
    `SELECT t.*, DATE_FORMAT(t.started_at,'%Y-%m-%d %H:%i:%s') started_fmt,
            DATE_FORMAT(t.finished_at,'%Y-%m-%d %H:%i:%s') finished_fmt,
            u.username operator
       FROM conf_fetch_task t LEFT JOIN conf_user_account u ON u.id = t.operator_id
      ${where}
      ORDER BY t.id DESC LIMIT ? OFFSET ?`,
    [...args, size, (page - 1) * size],
  );
  return NextResponse.json({ total: Number(total[0].n), page, size, tasks }, { headers: NO_STORE });
}
