import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { normalizeIp, safeUsername } from '@/lib/loginAudit';

export const runtime = 'nodejs';

const num = (v: any) => Number(v ?? 0);

// 单个账号的登录检查详情：账号状态 + 最近登录 + 最近会话
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiAuth(['config.loginCheck']);
    if (!auth.ok) return auth.res;

    const { id } = await params;
    const uid = Number(id);
    if (!Number.isInteger(uid) || uid <= 0) return json({ error: '用户 id 不合法' }, 400);

    const rows = await query<any>(
      `SELECT a.id, a.username, a.nickname, a.role, a.status, a.is_builtin, a.must_change_pwd,
              (a.password_hash IS NOT NULL) AS has_password,
              a.last_login_at, a.last_login_ip, a.login_fail_count, a.locked_until,
              a.password_changed_at,
              (a.locked_until IS NOT NULL AND a.locked_until > NOW()) AS is_locked,
              a.remark, a.created_at,
              (SELECT COUNT(*) FROM conf_user_session s
                WHERE s.user_id = a.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_sessions
         FROM conf_user_account a
        WHERE a.id = ? AND a.deleted_at IS NULL
        LIMIT 1`,
      [uid],
    );
    const account = rows[0];
    if (!account) return json({ error: '账号不存在或已删除' }, 404);

    const [logs, sessions] = await Promise.all([
      query<any>(
        `SELECT id, user_id, username, ip, device_type, result, reason, session_id, duration_ms, user_agent, created_at
           FROM conf_user_login_log
          WHERE user_id = ? OR username = ?
          ORDER BY id DESC LIMIT 10`,
        [uid, account.username],
      ),
      query<any>(
        `SELECT s.id, s.device_type, s.ip, s.created_at, s.last_seen_at, s.expires_at,
                s.revoked_at, s.revoke_reason,
                CASE
                  WHEN s.revoked_at IS NOT NULL THEN 'revoked'
                  WHEN s.expires_at <= NOW() THEN 'expired'
                  WHEN s.expires_at <= DATE_ADD(NOW(), INTERVAL 24 HOUR) THEN 'expiring'
                  WHEN s.last_seen_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR) THEN 'active'
                  ELSE 'idle'
                END AS state
           FROM conf_user_session s
          WHERE s.user_id = ?
          ORDER BY s.id DESC LIMIT 10`,
        [uid],
      ),
    ]);

    return json({
      account: {
        ...account,
        last_login_ip: normalizeIp(account.last_login_ip),
        has_password: num(account.has_password),
        is_locked: num(account.is_locked),
        active_sessions: num(account.active_sessions),
      },
      logs: logs.map((r: any) => ({ ...r, username: safeUsername(r.username), ip: normalizeIp(r.ip) })),
      sessions: sessions.map((s: any) => ({ ...s, ip: normalizeIp(s.ip) })),
    });
  } catch (e) {
    return errorJson(e);
  }
}
