// 记录一次「批量拉取」任务日志（拉取本身不写 prediction_record，只写任务/明细）。
// 前端逐栏目调用 /fetch（log:false）后，汇总调用本接口；失败栏目也会生成 failed/partial 任务。
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);

function taskNoOf() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `F${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

type LogRow = { platformId: number; platformName: string; channelName: string; parsed: number; error: string };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(['system.autofetch.monitor.run', 'system.autofetch.run']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => ({}));

  const label = str(b.label, 100);
  const byChannel = Array.isArray(b.byChannel) ? b.byChannel.slice(0, 1000) : [];
  const errors = Array.isArray(b.errors) ? b.errors.slice(0, 1000) : [];
  const channels = byChannel.length || num(b.channels);
  if (!channels) return NextResponse.json({ error: '没有栏目数据' }, { status: 400, headers: NO_STORE });

  const logs: LogRow[] = byChannel.map((x: any) => ({
    platformId: num(x?.platformId),
    platformName: str(x?.platformName, 100) || '—',
    channelName: str(x?.channelName, 200) || '—',
    parsed: num(x?.parsed),
    error: str(x?.error, 500),
  }));
  const rows = num(b.rows) || logs.reduce((n: number, x: LogRow) => n + x.parsed, 0);
  const failed = errors.length || logs.filter((x: LogRow) => x.error).length;
  const status = failed ? (rows > 0 ? 'partial' : 'failed') : 'success';
  const failedNames: string[] = errors.map((e: any) => str(e?.channelName, 100)).filter(Boolean);
  const message = `${label ? `${label}；` : ''}拉取 ${channels} 个栏目，解析 ${rows} 条，失败 ${failed} 个栏目${failedNames.length ? `：${failedNames.slice(0, 12).join('、')}` : ''}`.slice(0, 500);

  const taskNo = `${taskNoOf()}-${Math.random().toString(36).slice(2, 6)}`;
  const [res]: any = await pool.query(
    `INSERT INTO conf_fetch_task
      (task_no, trigger_type, target_draw, status, source_total, inserted, updated, skipped, pending, failed, settled, operator_id, message, finished_at)
     VALUES (?, 'manual', NULL, ?, ?, 0, 0, 0, 0, ?, 0, ?, ?, NOW())`,
    [taskNo, status, channels, failed, auth.user.id, message],
  );
  const taskId = Number(res.insertId);
  if (logs.length) {
    await pool.query(
      `INSERT INTO conf_fetch_log
        (task_id, source_id, platform_name, channel_name, user_id, http_status, fetched_count, parsed_count,
         inserted, updated, skipped, pending, error)
       VALUES ?`,
      [logs.map((x: LogRow) => [
        taskId, x.platformId, x.platformName, x.channelName, auth.user.id, x.error ? 0 : 200,
        x.parsed, x.parsed, 0, 0, 0, 0, x.error || null,
      ])],
    );
  }
  try {
    await writeActionLog({
      operator: auth.user, action: 'AUTOFETCH_FETCH', module: 'autofetch', ip: clientIp(req),
      detail: `${message}（任务 ${taskNo}）`,
    });
  } catch { /* 审计失败不影响任务日志 */ }
  return NextResponse.json({ ok: true, taskNo, status, channels, rows, failed }, { headers: NO_STORE });
}
