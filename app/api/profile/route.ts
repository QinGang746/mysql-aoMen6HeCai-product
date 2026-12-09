import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { getSessionUser } from '@/lib/auth/guard';

export const runtime = 'nodejs';

// 当前登录用户的个人信息（资料只读；密码修改见 /api/profile/password）
export async function GET() {
  try {
    const auth = await getSessionUser();
    if ('error' in auth) {
      return json({ error: '未登录或会话已失效', code: auth.error }, 401);
    }
    const rows = await query<any>(
      `SELECT username, role, status, nickname, email, phone, last_login_at, remark,
              created_at, must_change_pwd
         FROM conf_user_account
        WHERE id = ? AND deleted_at IS NULL
        LIMIT 1`,
      [auth.user.id],
    );
    if (!rows[0]) return json({ error: '账号不存在或已删除' }, 404);
    return json({ profile: rows[0] });
  } catch (e) {
    return errorJson(e);
  }
}
