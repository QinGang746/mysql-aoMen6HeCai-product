// 平台提取器：执行采集预览（只写暂存表，不写 prediction_record）
// body: { sourceKey, predictType, year, tagId, lottery, maxPages, minDraws }
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { runEntryPreview } from '@/lib/fetch/categoryEntry';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const maxDuration = 300;
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.entryCheck.execute']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => ({}));
  const sourceKey = String(b.sourceKey ?? '17tuku').trim() || '17tuku';
  const predictType = String(b.predictType ?? '').trim();
  const year = Number(b.year) > 2000 ? Number(b.year) : new Date().getFullYear();
  const tagId = b.tagId == null || b.tagId === '' ? null : Number(b.tagId);
  const lottery = ['macao', 'hongkong', 'taiwan', 'singapore', 'all'].includes(String(b.lottery)) ? String(b.lottery) : 'macao';
  const maxPages = Math.max(1, Math.min(100, Number(b.maxPages) || 50));
  const minDraws = Math.max(0, Number(b.minDraws) || 0);
  if (!predictType) return NextResponse.json({ error: '缺少 predictType' }, { status: 400, headers: NO_STORE });

  try {
    const r = await runEntryPreview({ predictType, sourceKey, year, tagId, lottery, maxPages, minDraws: minDraws || 10 });
    await writeActionLog({
      operator: auth.user, action: 'ENTRY_CHECK_PREVIEW', module: 'entryCheck', ip: clientIp(req),
      detail: `${r.sourceName || sourceKey} ${predictType} ${year}年：作者 ${r.authors}，解析 ${r.parsed}，新增 ${r.newCount}，不同 ${r.diffCount}，挂起 ${r.pending}（批次 ${r.batchNo}）`,
    });
    return NextResponse.json({ ok: true, ...r }, { headers: NO_STORE });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 400, headers: NO_STORE });
  }
}
