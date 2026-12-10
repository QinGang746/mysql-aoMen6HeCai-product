// 保存已确认的采集条目（单条 / 批量一键保存走同一入口）
// body: { items: SaveItem[] }
// 服务端逐条重新校验（生肖合法性 + 该栏目已启用），绝不信任前端内容
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/guard';
import { saveReviewed } from '@/lib/fetch/task';
import type { SaveItem, SaveItemResult } from '@/lib/fetch/ingest';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const maxDuration = 120;
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(['system.autofetch.monitor.run', 'system.autofetch.run']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => null);
  if (!b || !Array.isArray(b.items) || !b.items.length) {
    return NextResponse.json({ error: '缺少 items（要保存的条目）' }, { status: 400, headers: NO_STORE });
  }
  const items: SaveItem[] = b.items.map((it: any) => ({
    platformId: Number(it.platformId),
    platformName: String(it.platformName ?? ''),
    channelName: String(it.channelName ?? ''),
    channelUrlName: it.channelUrlName ?? null,
    sourceSheet: String(it.sourceSheet ?? ''),
    predictType: String(it.predictType ?? ''),
    postId: Number(it.postId),
    drawYear: Number(it.drawYear),
    drawNo: Number(it.drawNo),
    zodiacs: String(it.zodiacs ?? ''),
    killed: String(it.killed ?? ''),
    urlDisplay: String(it.urlDisplay ?? ''),
    urlTarget: String(it.urlTarget ?? ''),
  }));

  const r = await saveReviewed(items, auth.user.id, 'manual', {
    log: b.log !== false,
    settle: b.settle !== false,
    allowEstimated: b.allowEstimated === true,
  });
  if ('error' in r) {
    return NextResponse.json({ error: '已有保存操作在执行中，请稍后再试', code: 'LOCKED' }, { status: 409, headers: NO_STORE });
  }
  const rs = r.results;
  const ins = rs.filter((x: SaveItemResult) => x.status === 'inserted').length;
  const upd = rs.filter((x: SaveItemResult) => x.status === 'updated').length;
  const pend = rs.filter((x: SaveItemResult) => x.status === 'pending').length;
  if (b.log !== false) {
    await writeActionLog({ operator: auth.user, action: 'AUTOFETCH_SAVE', module: 'autofetch', ip: clientIp(req), detail: `保存采集 ${rs.length} 条：新增 ${ins} · 更新 ${upd} · 挂起 ${pend}（任务 ${r.taskNo}，结算 ${r.settled}）` });
  }
  return NextResponse.json({ ok: true, ...r }, { headers: NO_STORE });
}
