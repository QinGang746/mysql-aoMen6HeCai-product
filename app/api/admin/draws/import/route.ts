import { importDraws, previewDraws } from '@/lib/drawImport';
import { settlePendingRecords } from '@/lib/fetch/ingest';
import { json } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const auth = await requireApiAuth(['admin.draws']);
    if (!auth.ok) return auth.res;
    const b = await req.json().catch(() => ({}));
    const overwrite = !!b?.overwrite;
    // dryRun：只校验并返回预览（不写库）
    const result = b?.dryRun
      ? await previewDraws({ records: b?.records, overwrite })
      : await importDraws({ records: b?.records, overwrite });
    let settled: number | null = null;
    if (!b?.dryRun) {
      // 开奖数据到达后立即结算该期预测，避免「已有开奖结果但结果仍显示待开奖」
      try {
        settled = await settlePendingRecords();
      } catch (e) {
        console.error('[draws/import] settle failed', e instanceof Error ? e.message : e);
      }
    }
    if (!b?.dryRun) {
      const n = Array.isArray(b?.records) ? b.records.length : 0;
      await writeActionLog({ operator: auth.user, action: 'DRAW_IMPORT', module: 'draw', ip: clientIp(req), detail: `手工导入开奖 ${n} 条${overwrite ? '（覆盖已有）' : ''}：${JSON.stringify(result).slice(0, 200)}` });
    }
    return json(settled == null ? result : { ...result, settled });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[draws/import]', msg);
    return json({ error: msg }, 400);
  }
}
