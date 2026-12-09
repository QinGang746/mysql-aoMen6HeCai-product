// 系统自检：只读检查 + 运行记录。仅超级管理员。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireSuperAdmin } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { runSelfChecks } from '@/lib/selfcheck';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

type RunRow = {
  id: number; trigger_type: string; status: string;
  total: number; passed: number; warned: number; failed: number; skipped: number;
  duration_ms: number; app_env: string | null; app_version: string | null;
  report_json: string | null; operator_id: number | null;
  started_at: string; finished_at: string | null;
};

const parse = (s: string | null) => {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
};

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;
  const id = Number(req.nextUrl.searchParams.get('id') ?? 0);
  const rows = await query<RunRow>(
    `SELECT id, trigger_type, status, total, passed, warned, failed, skipped, duration_ms,
            app_env, app_version, report_json, operator_id, started_at, finished_at
       FROM conf_selfcheck_run ORDER BY id DESC LIMIT 20`,
  );
  let latest = rows[0] ?? null;
  // 指定 id 时查看历史运行明细（可能早于最近 20 条）
  if (Number.isInteger(id) && id > 0 && (!latest || Number(latest.id) !== id)) {
    const own = await query<RunRow>(
      `SELECT id, trigger_type, status, total, passed, warned, failed, skipped, duration_ms,
              app_env, app_version, report_json, operator_id, started_at, finished_at
         FROM conf_selfcheck_run WHERE id = ? LIMIT 1`,
      [id],
    );
    latest = own[0] ?? null;
  }
  return NextResponse.json({
    latest: latest ? { ...latest, items: parse(latest.report_json) ?? [] } : null,
    history: rows.map((r) => ({ ...r, report_json: undefined })),
  }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.res;
  const started = Date.now();
  const items = await runSelfChecks();
  const passed = items.filter((x) => x.status === 'pass').length;
  const warned = items.filter((x) => x.status === 'warn').length;
  const failed = items.filter((x) => x.status === 'fail').length;
  const skipped = items.filter((x) => x.status === 'skip').length;
  const status = failed ? 'failed' : warned ? 'warning' : 'passed';
  const duration = Date.now() - started;
  const env = process.env.NODE_ENV ?? '';
  const version = process.env.npm_package_version ?? null;

  const [res]: any = await pool.query(
    `INSERT INTO conf_selfcheck_run
       (trigger_type, status, total, passed, warned, failed, skipped, duration_ms, app_env, app_version, report_json, operator_id, finished_at)
     VALUES ('manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [status, items.length, passed, warned, failed, skipped, duration, env, version, JSON.stringify(items), auth.user.id],
  );
  try {
    await writeActionLog({
      operator: auth.user, action: 'SELFCHECK_RUN', module: 'system', ip: clientIp(req),
      detail: `系统自检：${items.length} 项，通过 ${passed}、警告 ${warned}、失败 ${failed}，耗时 ${duration}ms`,
    });
  } catch { /* 审计失败不影响结果 */ }

  return NextResponse.json({
    id: Number(res.insertId), trigger_type: 'manual', status, total: items.length,
    passed, warned, failed, skipped, duration_ms: duration, app_env: env, app_version: version,
    started_at: new Date(started).toISOString(), finished_at: new Date().toISOString(),
    items,
  }, { headers: NO_STORE });
}
