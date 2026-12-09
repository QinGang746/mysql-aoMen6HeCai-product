import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireApiAuth, requireSuperAdmin } from '@/lib/auth/guard';
import {
  getSessionTtlDays, SESSION_TTL_DAYS_MIN, SESSION_TTL_DAYS_MAX, IDLE_HOURS,
} from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const auth = await requireApiAuth(['config.loginCheck']);
  if (!auth.ok) return auth.res;
  return NextResponse.json({
    sessionTtlDays: await getSessionTtlDays(),
    min: SESSION_TTL_DAYS_MIN,
    max: SESSION_TTL_DAYS_MAX,
    idleHours: IDLE_HOURS,
  }, { headers: NO_STORE });
}

export async function PUT(req: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;

  const body = await req.json().catch(() => null);
  const days = Number(body?.sessionTtlDays);
  if (!Number.isInteger(days) || days < SESSION_TTL_DAYS_MIN || days > SESSION_TTL_DAYS_MAX) {
    return NextResponse.json(
      { error: `会话有效期必须是 ${SESSION_TTL_DAYS_MIN}-${SESSION_TTL_DAYS_MAX} 天的整数` },
      { status: 400, headers: NO_STORE },
    );
  }

  const oldDays = await getSessionTtlDays();
  await pool.query(
    `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
     VALUES ('session_ttl_days', ?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
    [String(days), auth.user.id],
  );
  if (oldDays !== days) {
    await writeActionLog({
      operator: auth.user,
      action: 'SESSION_TTL', module: 'system',
      detail: `登录会话有效期: ${oldDays} 天 -> ${days} 天`,
    });
  }

  return NextResponse.json(
    { ok: true, sessionTtlDays: days, affects: 'new-login-only' },
    { headers: NO_STORE },
  );
}
