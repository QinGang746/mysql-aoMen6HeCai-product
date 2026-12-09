import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, validateSessionToken, type SessionUser } from './session';
import { getGrantedCodes } from './menus';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function getSessionUser(): Promise<{ user: SessionUser; sessionId: number; deviceType: string } | { error: string }> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return { error: 'NO_SESSION' };
  return validateSessionToken(token);
}

// 受保护接口统一入口：codes 为空表示只要求登录
export async function requireApiAuth(codes: string[] = []) {
  const r = await getSessionUser();
  if ('error' in r) {
    return {
      ok: false as const,
      res: NextResponse.json({ error: '未登录或会话已失效', code: r.error }, { status: 401, headers: NO_STORE }),
    };
  }
  const { user } = r;
  if (codes.length && user.role !== 'super_admin') {
    const granted = await getGrantedCodes(user.id, user.role);
    if (!codes.some((c) => granted.has(c))) {
      return {
        ok: false as const,
        res: NextResponse.json({ error: '无权访问该功能', code: 'FORBIDDEN' }, { status: 403, headers: NO_STORE }),
      };
    }
  }
  return { ok: true as const, user, sessionId: r.sessionId, deviceType: r.deviceType };
}

// 要求同时拥有 codes 中的所有权限（例如：页面 + 页内 Tab）
export async function requireApiAuthAll(codes: string[] = []) {
  const r = await getSessionUser();
  if ('error' in r) {
    return {
      ok: false as const,
      res: NextResponse.json({ error: '未登录或会话已失效', code: r.error }, { status: 401, headers: NO_STORE }),
    };
  }
  const { user } = r;
  if (codes.length && user.role !== 'super_admin') {
    const granted = await getGrantedCodes(user.id, user.role);
    if (!codes.every((c) => granted.has(c))) {
      return {
        ok: false as const,
        res: NextResponse.json({ error: '无权访问该功能', code: 'FORBIDDEN' }, { status: 403, headers: NO_STORE }),
      };
    }
  }
  return { ok: true as const, user, sessionId: r.sessionId, deviceType: r.deviceType };
}

export async function requireSuperAdmin() {
  const r = await getSessionUser();
  if ('error' in r) {
    return {
      ok: false as const,
      res: NextResponse.json({ error: '未登录或会话已失效', code: r.error }, { status: 401, headers: NO_STORE }),
    };
  }
  if (r.user.role !== 'super_admin') {
    return {
      ok: false as const,
      res: NextResponse.json({ error: '仅超级管理员可操作', code: 'FORBIDDEN' }, { status: 403, headers: NO_STORE }),
    };
  }
  return { ok: true as const, user: r.user, sessionId: r.sessionId, deviceType: r.deviceType };
}
