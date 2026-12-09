import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import {
  SESSION_COOKIE, cleanText, clientIp, getSessionTtlSeconds, hashToken, isHttpsRequest, newSessionToken,
} from '@/lib/auth/session';
import { detectDeviceType } from '@/lib/device';

export const runtime = 'nodejs';

const MAX_FAIL = 5;
const LOCK_MINUTES = 15;
const IP_LIMIT_PER_MIN = 10;
const DEBOUNCE_MS = 1500;
const DUMMY_HASH = bcrypt.hashSync('__invalid_password__', 12);

// 单实例内存限流/防抖（多实例部署时需换成 Redis）
const ipHits = new Map<string, number[]>();
const lastAttempt = new Map<string, number>();

function noStore(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function logLine(entry: Record<string, unknown>) {
  console.info(JSON.stringify({ ts: new Date().toISOString(), event: 'auth.login', ...entry }));
}

type LogInput = {
  userId: number | null;
  username: string;
  ip: string;
  ua: string;
  deviceType: string;
  result: 'SUCCESS' | 'FAIL';
  reason: string | null;
  sessionId?: number | null;
  durationMs: number;
};

async function writeLog(data: LogInput, conn?: any) {
  const sql = `INSERT INTO conf_user_login_log
    (user_id, username, ip, user_agent, device_type, result, reason, session_id, duration_ms)
    VALUES (?,?,?,?,?,?,?,?,?)`;
  const params = [data.userId, data.username, data.ip, data.ua, data.deviceType, data.result, data.reason, data.sessionId ?? null, data.durationMs];
  try {
    if (conn) await conn.query(sql, params);
    else await query(sql, params);
  } catch (e) {
    console.error('[auth/login] 写登录记录失败', e);
  }
}

function lockTime(v: unknown) {
  if (!v) return 0;
  const t = new Date(String(v).replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
}

export async function POST(req: Request) {
  const t0 = Date.now();
  const ip = clientIp(req);
  const ua = cleanText(req.headers.get('user-agent'), 255);

  try {
    // 同源校验（浏览器提交）：比较 Origin 的 host 与 Host / X-Forwarded-Host
    // 注意：不能直接和 new URL(req.url).origin 比，反向代理/公网 IP 访问时它可能是内网地址
    const origin = req.headers.get('origin');
    if (origin) {
      let originHost = '';
      try { originHost = new URL(origin).host; } catch { /* ignore */ }
      const host = req.headers.get('host') ?? '';
      const xfHost = (req.headers.get('x-forwarded-host') ?? '').split(',')[0].trim();
      if (!originHost || (originHost !== host && originHost !== xfHost)) {
        return noStore({ error: '非法请求来源', code: 'BAD_ORIGIN' }, 403);
      }
    }

    const len = Number(req.headers.get('content-length') ?? 0);
    if (len > 4096) return noStore({ error: '请求体过大', code: 'TOO_LARGE' }, 413);
    if (!(req.headers.get('content-type') ?? '').includes('application/json')) {
      return noStore({ error: '请求格式不正确', code: 'BAD_CONTENT_TYPE' }, 415);
    }

    const body = await req.json().catch(() => null);
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!username || username.length > 50 || /[\s\x00-\x1f]/.test(username)) {
      return noStore({ error: '账号格式不正确', code: 'BAD_INPUT' }, 400);
    }
    if (!password || Buffer.byteLength(password, 'utf8') > 72) {
      return noStore({ error: '密码格式不正确', code: 'BAD_INPUT' }, 400);
    }

    // 设备类型：desktop / mobile（平板归入 mobile）；只用于“一台电脑 + 一台手机”的会话槽位
    const deviceType = detectDeviceType(
      { ua, mobileHint: req.headers.get('sec-ch-ua-mobile') },
      body?.deviceType,
    );

    // 防重复提交
    const key = `${username.toLowerCase()}|${ip}`;
    const now = Date.now();
    if (now - (lastAttempt.get(key) ?? 0) < DEBOUNCE_MS) {
      return noStore({ error: '请勿重复提交', code: 'DUPLICATE' }, 429);
    }
    lastAttempt.set(key, now);

    // 单 IP 每分钟限流
    const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < 60_000);
    hits.push(now);
    ipHits.set(ip, hits);
    if (hits.length > IP_LIMIT_PER_MIN) {
      const ms = Date.now() - t0;
      await writeLog({ userId: null, username, ip, ua, deviceType, result: 'FAIL', reason: 'RATE_LIMITED', durationMs: ms });
      logLine({ username, ip, result: 'FAIL', reason: 'RATE_LIMITED', ms, ua, deviceType });
      return noStore({ error: '尝试过于频繁，请稍后再试', code: 'RATE_LIMITED' }, 429);
    }

    const rows = await query<any>(
      `SELECT id, username, nickname, role, status, is_builtin, must_change_pwd,
              password_hash, login_fail_count, locked_until, deleted_at
         FROM conf_user_account WHERE username = ? LIMIT 1`,
      [username],
    );
    const u = rows[0];

    // 用户不存在：仍做一次 bcrypt 比较，避免时间差暴露账号是否存在
    if (!u) {
      await bcrypt.compare(password, DUMMY_HASH);
      const ms = Date.now() - t0;
      await writeLog({ userId: null, username, ip, ua, deviceType, result: 'FAIL', reason: 'NO_USER', durationMs: ms });
      logLine({ username, ip, result: 'FAIL', reason: 'NO_USER', ms, ua, deviceType });
      return noStore({ error: '用户名或密码错误', code: 'BAD_CREDENTIALS' }, 401);
    }

    const failWith = async (reason: string, status: number, message: string, code: string) => {
      const ms = Date.now() - t0;
      await writeLog({ userId: Number(u.id), username: u.username, ip, ua, deviceType, result: 'FAIL', reason, durationMs: ms });
      logLine({ username: u.username, ip, result: 'FAIL', reason, ms, ua, deviceType });
      return noStore({ error: message, code }, status);
    };

    if (u.deleted_at) return failWith('DISABLED', 401, '账号不可用，请联系管理员', 'DISABLED');
    if (Number(u.status) !== 1) return failWith('DISABLED', 423, '账号不可用，请联系管理员', 'DISABLED');
    if (!u.password_hash) return failWith('NO_PASSWORD', 423, '账号尚未设置密码，请联系管理员', 'NO_PASSWORD');

    const lockedUntil = lockTime(u.locked_until);
    if (lockedUntil > Date.now()) {
      const mins = Math.ceil((lockedUntil - Date.now()) / 60000);
      return failWith('LOCKED', 423, `账号已锁定，请 ${mins} 分钟后再试`, 'LOCKED');
    }

    const ok = await bcrypt.compare(password, u.password_hash);
    if (!ok) {
      const count = Number(u.login_fail_count) + 1;
      const shouldLock = count >= MAX_FAIL;
      await query(
        shouldLock
          ? `UPDATE conf_user_account SET login_fail_count = ?, locked_until = DATE_ADD(NOW(), INTERVAL ${LOCK_MINUTES} MINUTE) WHERE id = ?`
          : `UPDATE conf_user_account SET login_fail_count = ? WHERE id = ?`,
        [count, u.id],
      );
      if (shouldLock) {
        return failWith('LOCKED', 423, `连续输错 ${MAX_FAIL} 次，账号已锁定 ${LOCK_MINUTES} 分钟`, 'LOCKED');
      }
      return failWith('BAD_PASSWORD', 401, '用户名或密码错误', 'BAD_CREDENTIALS');
    }

    // 登录成功：会话绝对有效期取系统设置（仅影响本次新会话）
    const ttlSeconds = await getSessionTtlSeconds();
    const token = newSessionToken();
    const tokenHash = hashToken(token);
    const conn = await pool.getConnection();
    let sessionId = 0;
    try {
      await conn.beginTransaction();
      const [lockRows] = await conn.query<any[]>(
        `SELECT id, username, role, status, is_builtin, must_change_pwd, deleted_at, locked_until
           FROM conf_user_account WHERE id = ? FOR UPDATE`,
        [u.id],
      );
      const cur = lockRows[0];
      if (!cur || cur.deleted_at || Number(cur.status) !== 1 || lockTime(cur.locked_until) > Date.now()) {
        await conn.rollback();
        return failWith('DISABLED', 423, '账号状态已变化，请稍后再试', 'DISABLED');
      }

      // 只撤销同类型设备的旧会话：一台电脑 + 一台手机可以同时在线
      await conn.query(
        `UPDATE conf_user_session SET revoked_at = NOW(), revoke_reason = 'KICKED'
          WHERE user_id = ? AND device_type = ? AND revoked_at IS NULL`,
        [u.id, deviceType],
      );

      const [ins] = await conn.query<any>(
        `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, expires_at)
         VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ${ttlSeconds} SECOND))`,
        [u.id, tokenHash, ip, ua, deviceType],
      );
      sessionId = Number(ins.insertId);

      const [lg] = await conn.query<any>(
        `INSERT INTO conf_user_login_log
           (user_id, username, ip, user_agent, device_type, result, reason, session_id, duration_ms)
         VALUES (?, ?, ?, ?, ?, 'SUCCESS', NULL, ?, ?)`,
        [u.id, u.username, ip, ua, deviceType, sessionId, Date.now() - t0],
      );
      await conn.query(`UPDATE conf_user_session SET login_log_id = ? WHERE id = ?`, [Number(lg.insertId), sessionId]);
      await conn.query(
        `UPDATE conf_user_account
            SET last_login_at = NOW(), last_login_ip = ?, login_fail_count = 0, locked_until = NULL
          WHERE id = ?`,
        [ip, u.id],
      );
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }

    const ms = Date.now() - t0;
    logLine({ username: u.username, ip, result: 'SUCCESS', reason: null, ms, ua, deviceType });

    const res = noStore({
      ok: true,
      deviceType,
      user: {
        id: Number(u.id), username: u.username, nickname: u.nickname ?? null,
        role: u.role, isBuiltin: Number(u.is_builtin), mustChangePwd: Number(u.must_change_pwd),
      },
    });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', path: '/', maxAge: ttlSeconds,
      secure: isHttpsRequest(req),
    });
    return res;
  } catch (e) {
    console.error('[auth/login] 登录异常', e);
    return noStore({ error: '登录失败，请稍后再试', code: 'ERROR' }, 500);
  }
}
