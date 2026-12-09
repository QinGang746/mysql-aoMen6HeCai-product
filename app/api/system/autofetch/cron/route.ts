// 自动采集调度触发：外部 cron / pm2 定时 POST（带 x-cron-secret），或超管会话手动触发。
// 是否真正定时由 conf_system_setting.autofetch_enabled 控制（关闭时 cron 调用直接跳过）。
import { NextRequest, NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/guard';
import { runAutoFetch, loadSchedule } from '@/lib/fetch/scheduler';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const secret = process.env.AUTOFETCH_CRON_SECRET;
  const hdr = req.headers.get('x-cron-secret');
  const viaCron = !!secret && hdr === secret;
  if (!viaCron) {
    const auth = await requireSuperAdmin();
    if (!auth.ok) return auth.res;
  }
  const sched = await loadSchedule();
  // 外部 cron 触发时尊重总开关；超管手动「立即采集」忽略开关
  if (viaCron && !sched.enabled) {
    return NextResponse.json({ ok: true, skipped: true, reason: 'autofetch_enabled=0' });
  }
  // 仅补未获取（今日已拉取过的栏目跳过）：手动立即采集可传 body/query；外部 cron 也可带 ?onlyMissing=1
  const body = await req.json().catch(() => ({} as any));
  const onlyMissingToday = body?.onlyMissingToday === true || req.nextUrl.searchParams.get('onlyMissing') === '1';
  const r = await runAutoFetch(viaCron ? 'cron' : 'manual', { onlyMissingToday });
  return NextResponse.json({ ok: true, ...r });
}