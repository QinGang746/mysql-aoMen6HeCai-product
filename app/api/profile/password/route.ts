import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { pool } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { getSessionUser } from '@/lib/auth/guard';
import { SESSION_COOKIE, hashToken } from '@/lib/auth/session';

export const runtime = 'nodejs';

// 当前登录用户修改自己的密码：新密码 + 二次确认。
// 修改成功后：清掉“下次登录必须改密码”标记，并让该账号其它设备上的会话失效（当前会话保留）。
export async function PUT(req: Request) {
  try {
    const auth = await getSessionUser();
    if ('error' in auth) {
      return json({ error: '未登录或会话已失效', code: auth.error }, 401);
    }

    const body = await req.json().catch(() => null);
    const password = typeof body?.password === 'string' ? body.password : '';
    const confirmPassword = typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';

    if (!password) return json({ error: '请输入新密码' }, 400);
    if (password.length < 6) return json({ error: '新密码至少 6 位' }, 400);
    if (Buffer.byteLength(password, 'utf8') > 72) return json({ error: '新密码过长（最多 72 字节）' }, 400);
    if (password !== confirmPassword) return json({ error: '两次输入的新密码不一致' }, 400);

    const hash = await bcrypt.hash(password, 12);
    const [res]: any = await pool.query(
      `UPDATE conf_user_account
          SET password_hash = ?, password_changed_at = NOW(), must_change_pwd = 0
        WHERE id = ? AND deleted_at IS NULL AND status = 1`,
      [hash, auth.user.id],
    );
    if (!res?.affectedRows) return json({ error: '账号状态不可用，无法修改密码' }, 400);

    // 其它设备上的会话立即失效；当前会话继续可用
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (token) {
      await pool.query(
        `UPDATE conf_user_session
            SET revoked_at = NOW(), revoke_reason = 'PASSWORD_CHANGED'
          WHERE user_id = ? AND token_hash <> ? AND revoked_at IS NULL`,
        [auth.user.id, hashToken(token)],
      );
    } else {
      await pool.query(
        `UPDATE conf_user_session
            SET revoked_at = NOW(), revoke_reason = 'PASSWORD_CHANGED'
          WHERE user_id = ? AND revoked_at IS NULL`,
        [auth.user.id],
      );
    }

    return json({ ok: true });
  } catch (e) {
    return errorJson(e);
  }
}
