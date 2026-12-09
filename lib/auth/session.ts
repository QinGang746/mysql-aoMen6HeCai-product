import crypto from 'node:crypto';
import { query } from '@/lib/db';

export const SESSION_COOKIE = 'lottery_session';
export const DEFAULT_SESSION_TTL_DAYS = 7;
export const SESSION_TTL_DAYS_MIN = 1;
export const SESSION_TTL_DAYS_MAX = 30;
export const SESSION_TTL_SECONDS = DEFAULT_SESSION_TTL_DAYS * 24 * 3600; // 旧常量，保留兼容

// 会话 last_seen_at 写入节流表（sessionId → 上次写入时间），挂 globalThis 以兼容 dev HMR 多 bundle
const g = globalThis as unknown as { __lastSeenWrite?: Map<number, number> };
const lastSeenWrite: Map<number, number> = (g.__lastSeenWrite ??= new Map());
export const IDLE_HOURS = 2;                      // 空闲有效期 2 小时

// 登录会话绝对有效期（天）：从 conf_system_setting 读取；表未建时回退默认值
export async function getSessionTtlDays(): Promise<number> {
  try {
    const rows = await query<{ setting_value: string }>(
      `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'session_ttl_days' LIMIT 1`,
    );
    const n = Number(rows[0]?.setting_value);
    if (Number.isInteger(n) && n >= SESSION_TTL_DAYS_MIN && n <= SESSION_TTL_DAYS_MAX) return n;
  } catch {
    // 迁移未执行时不影响登录
  }
  return DEFAULT_SESSION_TTL_DAYS;
}

export async function getSessionTtlSeconds(): Promise<number> {
  return (await getSessionTtlDays()) * 24 * 3600;
}

export type Role = 'super_admin' | 'admin' | 'user';

export type SessionUser = {
  id: number;
  username: string;
  nickname: string | null;
  role: Role;
  isBuiltin: number;
  mustChangePwd: number;
};

export type SessionCheck =
  | { user: SessionUser; sessionId: number; deviceType: string }
  | { error: 'NO_SESSION' | 'SESSION_REVOKED' | 'SESSION_EXPIRED' | 'SESSION_INVALID' };

export function newSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function clientIp(req: Request) {
  const xff = req.headers.get('x-forwarded-for');
  const raw = xff ? xff.split(',')[0] : req.headers.get('x-real-ip') ?? 'unknown';
  return raw.trim().slice(0, 45) || 'unknown';
}

// 是否 HTTPS：优先看反向代理的 x-forwarded-proto；直接 HTTP 访问时不加 Secure，
// 否则浏览器会拒绝保存/发送登录 Cookie，表现为登录后又回到登录页
export function isHttpsRequest(req: Request) {
  const xf = req.headers.get('x-forwarded-proto');
  if (xf) return xf.split(',')[0].trim().toLowerCase() === 'https';
  return new URL(req.url).protocol === 'https:';
}

export function cleanText(v: string | null | undefined, max = 255) {
  return (v ?? '').replace(/[\r\n\t]/g, ' ').slice(0, max);
}

// 校验 token；返回用户或错误码。会话被撤销/过期/账号失效时会自动标记
export async function validateSessionToken(token: string): Promise<SessionCheck> {
  if (!token) return { error: 'NO_SESSION' };
  const rows = await query<any>(
    `SELECT s.id session_id, s.revoked_at, s.device_type,
            (s.expires_at <= NOW()) AS expired,
            (s.last_seen_at < DATE_SUB(NOW(), INTERVAL ? HOUR)) AS idle,
            u.id, u.username, u.nickname, u.role, u.status, u.is_builtin, u.must_change_pwd, u.deleted_at
       FROM conf_user_session s
       JOIN conf_user_account u ON u.id = s.user_id
      WHERE s.token_hash = ?
      LIMIT 1`,
    [IDLE_HOURS, hashToken(token)],
  );
  const r = rows[0];
  if (!r) return { error: 'NO_SESSION' };
  if (r.revoked_at) return { error: 'SESSION_REVOKED' };
  if (Number(r.expired) === 1 || Number(r.idle) === 1) {
    await query(`UPDATE conf_user_session SET revoked_at = NOW(), revoke_reason = 'EXPIRED' WHERE id = ? AND revoked_at IS NULL`, [r.session_id]);
    return { error: 'SESSION_EXPIRED' };
  }
  if (r.deleted_at || Number(r.status) !== 1) {
    await query(`UPDATE conf_user_session SET revoked_at = NOW(), revoke_reason = 'ADMIN' WHERE id = ? AND revoked_at IS NULL`, [r.session_id]);
    return { error: 'SESSION_INVALID' };
  }
  // 滑动续期：进程内按会话节流，60 秒内不重复发 UPDATE（HDD 上这条写曾是全库第一耗时语句）
  const sid = Number(r.session_id);
  const now = Date.now();
  if (now - (lastSeenWrite.get(sid) ?? 0) >= 60_000) {
    lastSeenWrite.set(sid, now);
    await query(
      `UPDATE conf_user_session SET last_seen_at = NOW() WHERE id = ? AND last_seen_at < DATE_SUB(NOW(), INTERVAL 60 SECOND)`,
      [r.session_id],
    ).catch(() => { /* 续期失败不影响鉴权 */ });
  }
  return {
    user: {
      id: Number(r.id),
      username: r.username,
      nickname: r.nickname ?? null,
      role: r.role,
      isBuiltin: Number(r.is_builtin),
      mustChangePwd: Number(r.must_change_pwd),
    },
    sessionId: Number(r.session_id),
    deviceType: r.device_type ?? 'desktop',
  };
}

export async function revokeToken(token: string, reason: string) {
  await query(
    `UPDATE conf_user_session SET revoked_at = NOW(), revoke_reason = ? WHERE token_hash = ? AND revoked_at IS NULL`,
    [reason.slice(0, 32), hashToken(token)],
  );
}
