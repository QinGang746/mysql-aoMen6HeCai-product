import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { buildPredictionViewResponse } from '@/lib/platformView';

export const runtime = 'nodejs';

// 开发中ing（原预测查看）：日期导航 + 平台列表；右侧内容已移到重点推荐，不再返回开奖
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['platform.view']);
    if (!auth.ok) return auth.res;
    return json(await buildPredictionViewResponse(new URL(req.url).searchParams.get('date') ?? '', false));
  } catch (e) { return errorJson(e); }
}
