// 平台信息 · 历史连势清洗：按 prediction_record 已结算记录（命中/未命中）
// 重新计算每个平台的历史最长连中 / 最长连断，写回 plat_hist_max_hit / plat_hist_max_miss。
// 口径与「重点关注·平台连势」一致：按 platform_id 汇总，draw_date + id 升序连续段。
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { recalcPlatformHist } from '@/lib/platformHist';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;

  const stat = await recalcPlatformHist();
  try {
    await writeActionLog({
      operator: auth.user, action: 'PLAT_RECALC', module: 'platform', ip: clientIp(req),
      detail: `重算历史连势：更新 ${stat.updated} 个平台，无结算记录 ${stat.noData} 个，耗时 ${stat.elapsedMs}ms`,
    });
  } catch { /* 审计失败不影响结果 */ }

  return NextResponse.json({ ok: true, ...stat }, { headers: NO_STORE });
}
