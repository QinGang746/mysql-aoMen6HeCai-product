import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, isHttpsRequest, revokeToken } from '@/lib/auth/session';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) {
    try { await revokeToken(token, 'LOGOUT'); } catch (e) { console.error('[auth/logout]', e); }
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0,
    secure: isHttpsRequest(req),
  });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
