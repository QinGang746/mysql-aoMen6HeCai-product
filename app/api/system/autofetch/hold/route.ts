// 把「未处理的采集结果」直接移入挂起区（不写 prediction_record）。
// 手动采集切换日期时，前端确认后调用：保留现场，后续可在「挂起区」统一结算落库。
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { holdItems, type SaveItem } from '@/lib/fetch/ingest';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.autofetch.execute']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => null);
  if (!b || !Array.isArray(b.items) || !b.items.length) {
    return NextResponse.json({ error: '缺少 items（要移入挂起区的条目）' }, { status: 400, headers: NO_STORE });
  }
  const items: SaveItem[] = b.items
    .map((it: any) => ({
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
    }))
    .filter((it: SaveItem) => it.platformName && it.channelName && it.zodiacs && it.drawYear && it.drawNo);
  if (!items.length) return NextResponse.json({ error: '没有可挂起的有效条目' }, { status: 400, headers: NO_STORE });
  const r = await holdItems(items);
  return NextResponse.json({ ok: true, ...r }, { headers: NO_STORE });
}
