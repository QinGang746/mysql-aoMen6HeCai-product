// 一键打标：逐栏目真实抓取+解析，按结果写 platform_info.fetch_tag（可自动获取/自动获取失败/地址待适配/连接失败/不支持采集）。
// 只更新标签列，不动预测数据；耗时与栏目数成正比（礼貌间隔 300ms）。
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { refreshFetchTags } from '@/lib/fetch/task';

export const runtime = 'nodejs';
export const maxDuration = 300;
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.autofetch.sources', 'system.autofetch.sources.tag']);
  if (!auth.ok) return auth.res;
  let r;
  try {
    r = await refreshFetchTags();
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400, headers: NO_STORE });
  }
  const summary = Object.entries(r.counts).map(([k, v]) => `${k} ${v}`).join('、');
  await writeActionLog({ operator: auth.user, action: 'AUTOFETCH_TAG', module: 'autofetch', ip: clientIp(req), detail: `一键打标：${r.total} 个栏目 → ${summary}` });
  return NextResponse.json({ ok: true, ...r }, { headers: NO_STORE });
}