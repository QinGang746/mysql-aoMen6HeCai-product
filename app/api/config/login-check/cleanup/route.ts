import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { json, errorJson } from '@/lib/util';

export const runtime = 'nodejs';

const KEEP_DAYS = 90;

// 清理登录检查的历史数据：会话与登录日志只保留最近 90 天
export async function POST(req: Request) {
  try {
    const auth = await requireApiAuthAll(['config.loginCheck', 'config.loginCheck.audit']);
    if (!auth.ok) return auth.res;
    if (auth.user.role === 'user') {
      return json({ error: '仅管理员可清理历史数据' }, 403);
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [sessionRes] = await conn.query(
        `DELETE FROM conf_user_session
          WHERE COALESCE(revoked_at, expires_at) < DATE_SUB(NOW(), INTERVAL ? DAY)`,
        [KEEP_DAYS],
      ) as any;

      const [logRes] = await conn.query(
        `DELETE FROM conf_user_login_log
          WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)`,
        [KEEP_DAYS],
      ) as any;

      const [cutoffRows] = await conn.query(
        `SELECT DATE_FORMAT(DATE_SUB(NOW(), INTERVAL ? DAY), '%Y-%m-%d %H:%i') AS cutoff`,
        [KEEP_DAYS],
      ) as any;

      const sessions = Number(sessionRes?.affectedRows ?? 0);
      const logs = Number(logRes?.affectedRows ?? 0);
      await writeActionLog({
        operator: auth.user,
        action: 'CLEANUP', module: 'login-check',
        detail: `仅保留最近 ${KEEP_DAYS} 天；删除会话 ${sessions} 条，登录日志 ${logs} 条`,
        ip: clientIp(req),
      }, conn);

      await conn.commit();
      return json({
        ok: true,
        days: KEEP_DAYS,
        cutoff: cutoffRows?.[0]?.cutoff ?? null,
        sessions,
        logs,
      });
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
