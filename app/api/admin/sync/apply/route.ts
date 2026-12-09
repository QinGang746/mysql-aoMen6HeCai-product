import { applyDiff } from '@/lib/sync/compare';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';

// 只写入前端勾选的期号（key 形如 "2026-315"）。服务端会重新拉取并比对。
export async function POST(req: Request) {
  try {
    const auth = await requireApiAuth(['admin.sync']);
    if (!auth.ok) return auth.res;
    const b = await req.json().catch(() => ({}));
    const keys: unknown[] = Array.isArray(b?.keys) ? b.keys : [];
    const valid = keys.filter((k): k is string => typeof k === 'string' && /^\d{4}-\d+$/.test(k));
    if (!valid.length) return json({ error: '没有选择要写入的期' }, 400);
    if (valid.length > 200) return json({ error: '一次最多写入 200 期' }, 400);
    const results = await applyDiff(valid);
    const okCount = Array.isArray(results) ? results.filter((r: any) => r?.status === 'written' || r?.ok).length : 0;
    await writeActionLog({ operator: auth.user, action: 'DRAW_SYNC', module: 'draw', ip: clientIp(req), detail: `同步写入开奖 ${valid.length} 期（成功 ${okCount}）：${valid.slice(0, 20).join('、')}${valid.length > 20 ? '…' : ''}` });
    return json({ results });
  } catch (e) { return errorJson(e); }
}
