// 自动采集历史数据清理（对齐 login-check/cleanup 的先例：保留最近 90 天）
//   conf_fetch_pending：已落库（flushed_at 非空）且超过 90 天 → 删除（未落库的绝不动）
//   conf_fetch_log / conf_fetch_task：任务及其明细超过 90 天 → 删除（先删明细再删任务，外键关系按 task_id）
import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { json, errorJson } from '@/lib/util';

export const runtime = 'nodejs';

const KEEP_DAYS = 90;

export async function POST(req: Request) {
  try {
    const auth = await requireApiAuthAll(['system.autofetch.logs', 'system.autofetch.logs.cleanup']);
    if (!auth.ok) return auth.res;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      // ① 挂起区：已落库超过 90 天的（未落库的保留，等开奖数据）
      const [pendingRes] = await conn.query(
        `DELETE FROM conf_fetch_pending
          WHERE flushed_at IS NOT NULL AND flushed_at < DATE_SUB(NOW(), INTERVAL ? DAY)`,
        [KEEP_DAYS],
      ) as any;

      // ② 任务明细 + 任务（先明细后任务）
      const [logRes] = await conn.query(
        `DELETE FROM conf_fetch_log
          WHERE task_id IN (SELECT id FROM (
                SELECT id FROM conf_fetch_task
                 WHERE COALESCE(finished_at, started_at) < DATE_SUB(NOW(), INTERVAL ? DAY)
              ) t)`,
        [KEEP_DAYS],
      ) as any;
      const [taskRes] = await conn.query(
        `DELETE FROM conf_fetch_task
          WHERE COALESCE(finished_at, started_at) < DATE_SUB(NOW(), INTERVAL ? DAY)`,
        [KEEP_DAYS],
      ) as any;

      const pending = Number(pendingRes?.affectedRows ?? 0);
      const logs = Number(logRes?.affectedRows ?? 0);
      const tasks = Number(taskRes?.affectedRows ?? 0);
      await writeActionLog({
        operator: auth.user,
        action: 'CLEANUP', module: 'autofetch',
        detail: `自动采集：保留最近 ${KEEP_DAYS} 天；删除挂起历史 ${pending} 条、任务 ${tasks} 个（含明细 ${logs} 条）`,
        ip: clientIp(req),
      }, conn);

      const [cutoffRows] = await conn.query(
        `SELECT DATE_FORMAT(DATE_SUB(NOW(), INTERVAL ? DAY), '%Y-%m-%d %H:%i') AS cutoff`,
        [KEEP_DAYS],
      ) as any;

      await conn.commit();
      return json({ ok: true, days: KEEP_DAYS, cutoff: cutoffRows?.[0]?.cutoff ?? null, pending, tasks, logs });
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  } catch (e) {
    return errorJson(e);
  }
}
