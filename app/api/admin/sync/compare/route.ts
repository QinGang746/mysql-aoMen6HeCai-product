import { compareRecent } from '@/lib/sync/compare';
import { SYNC_CONFIG } from '@/lib/sync/config';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export const runtime = 'nodejs';

// 拉取近期数据并与数据库比对（只读，不写库）
export async function POST(req: Request) {
  try {
    const auth = await requireApiAuth(['admin.sync']);
    if (!auth.ok) return auth.res;
    const b = await req.json().catch(() => ({}));
    const count = Math.min(Math.max(Number(b?.count) || SYNC_CONFIG.recentCount, 1), 500);
    return json(await compareRecent(SYNC_CONFIG.game, count));
  } catch (e) { return errorJson(e); }
}
