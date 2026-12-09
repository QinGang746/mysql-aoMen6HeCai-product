import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { json, errorJson } from '@/lib/util';

export const runtime = 'nodejs';

// 账号处置：unlock=解锁并清零失败；resetFail=只清零连续失败次数
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiAuthAll(['config.loginCheck', 'config.loginCheck.accounts']);
    if (!auth.ok) return auth.res;
    if (auth.user.role === 'user') return json({ error: '仅管理员可执行该操作' }, 403);

    const id = Number((await params).id);
    if (!Number.isInteger(id) || id <= 0) return json({ error: '账号 ID 不正确' }, 400);

    const body = await req.json().catch(() => ({}));
    const action = body?.action === 'resetFail' ? 'resetFail' : body?.action === 'unlock' ? 'unlock' : '';
    if (!action) return json({ error: '不支持的操作' }, 400);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query<any[]>(
        `SELECT id, username, status, deleted_at FROM conf_user_account WHERE id = ? FOR UPDATE`,
        [id],
      );
      const row = rows[0];
      if (!row || row.deleted_at) { await conn.rollback(); return json({ error: '账号不存在' }, 404); }

      if (action === 'unlock') {
        if (Number(row.status) === 0) { await conn.rollback(); return json({ error: '账号已禁用，不能仅解锁' }, 400); }
        if (Number(row.status) === 2) { await conn.rollback(); return json({ error: '账号待激活，请先处理激活状态' }, 400); }
        await conn.query(
          `UPDATE conf_user_account SET status = 1, login_fail_count = 0, locked_until = NULL WHERE id = ?`,
          [id],
        );
      } else {
        await conn.query(`UPDATE conf_user_account SET login_fail_count = 0 WHERE id = ?`, [id]);
      }

      await writeActionLog({
        operator: auth.user,
        targetUserId: Number(row.id),
        targetUsername: row.username,
        action: action === 'unlock' ? 'UNLOCK' : 'RESET_FAIL', module: 'login-check',
        detail: action === 'unlock' ? '解锁账号并清零连续失败次数' : '清零连续失败次数',
        ip: clientIp(req),
      }, conn);

      await conn.commit();
      return json({ ok: true, id, action });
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
