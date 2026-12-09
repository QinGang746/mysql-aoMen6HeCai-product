import { pool } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { json, errorJson } from '@/lib/util';

export const runtime = 'nodejs';

// 管理员强制下线指定会话；只撤销会话，不修改账号
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiAuthAll(['config.loginCheck', 'config.loginCheck.sessions']);
    if (!auth.ok) return auth.res;
    if (auth.user.role === 'user') return json({ error: '仅管理员可执行该操作' }, 403);

    const id = Number((await params).id);
    if (!Number.isInteger(id) || id <= 0) return json({ error: '会话 ID 不正确' }, 400);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query<any[]>(
        `SELECT s.id, s.user_id, s.device_type, u.username
           FROM conf_user_session s
           JOIN conf_user_account u ON u.id = s.user_id
          WHERE s.id = ? FOR UPDATE`,
        [id],
      );
      const row = rows[0];
      if (!row) { await conn.rollback(); return json({ error: '会话不存在' }, 404); }
      if (row.id === auth.sessionId || (Number(row.user_id) === auth.user.id && row.device_type === auth.deviceType)) {
        await conn.rollback();
        return json({ error: '不能强制下线当前登录的同设备会话；如需退出请使用“退出登录”' }, 400);
      }

      const [upd] = await conn.query<any>(
        `UPDATE conf_user_session
            SET revoked_at = NOW(), revoke_reason = 'ADMIN'
          WHERE id = ? AND revoked_at IS NULL`,
        [id],
      );
      if (!upd?.affectedRows) {
        await conn.rollback();
        return json({ error: '该会话已撤销或已过期' }, 400);
      }

      await writeActionLog({
        operator: auth.user,
        targetUserId: Number(row.user_id),
        targetUsername: row.username,
        action: 'KICK_SESSION', module: 'login-check',
        detail: `强制下线会话 ID ${id}`,
        ip: clientIp(req),
      }, conn);

      await conn.commit();
      return json({ ok: true, id });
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
