// 自动采集调度设置：autofetch_enabled / autofetch_times / autofetch_strategy
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { loadSchedule, saveSchedule } from '@/lib/fetch/scheduler';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const auth = await requireApiAuthAll(['system.autofetch.monitor']);
  if (!auth.ok) return auth.res;
  return NextResponse.json(await loadSchedule(), { headers: NO_STORE });
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.autofetch.monitor', 'system.autofetch.monitor.schedule']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => ({}));
  const patch: { enabled?: boolean; times?: string; strategy?: string } = {};
  if (typeof b.enabled === 'boolean') patch.enabled = b.enabled;
  if (typeof b.times === 'string') {
    // 校验 HH:MM,HH:MM 格式
    const parts = b.times.split(',').map((s: string) => s.trim()).filter(Boolean);
    if (!parts.length || !parts.every((t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))) {
      return NextResponse.json({ error: '时间点格式应为 HH:MM，多个用逗号分隔' }, { status: 400 });
    }
    patch.times = parts.join(',');
  }
  if (typeof b.strategy === 'string' && ['auto', 'review'].includes(b.strategy)) patch.strategy = b.strategy;
  await saveSchedule(patch, auth.user.id);
  return NextResponse.json({ ok: true, ...(await loadSchedule()) }, { headers: NO_STORE });
}