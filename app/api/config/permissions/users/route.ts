import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';

export const runtime = 'nodejs';

// 权限配置页的用户列表：只返回最小字段，不暴露邮箱/手机号
export async function GET() {
  const auth = await requireApiAuth(['config.permissions']);
  if (!auth.ok) return auth.res;
  const rows = await query(
    `SELECT id, username, nickname, role, status
       FROM conf_user_account
      WHERE deleted_at IS NULL
      ORDER BY FIELD(role, 'super_admin', 'admin', 'user'), id`,
  );
  return NextResponse.json({ rows }, { headers: { 'Cache-Control': 'no-store' } });
}
