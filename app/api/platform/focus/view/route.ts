import { json, errorJson } from '@/lib/util';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { buildPredictionViewResponse } from '@/lib/platformView';

export const runtime = 'nodejs';

// 重点推荐 → 预测查看 tab：同「预测查看」，权限按重点推荐，并带近 10 期开奖
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuthAll(['platform.focus', 'platform.focus.view']);
    if (!auth.ok) return auth.res;
    return json(await buildPredictionViewResponse(new URL(req.url).searchParams.get('date') ?? '', true));
  } catch (e) { return errorJson(e); }
}
