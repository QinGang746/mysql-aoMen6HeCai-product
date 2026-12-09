// 数据导出审计：HTML / 图片 / CSV 导出留痕。前端导出时 fire-and-forget 调用。
// 鉴权：传 actionCode 则校验对应导出权限；否则仅要求登录。
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return json({ error: '请求格式不正确' }, 400);
    const code = typeof body.actionCode === 'string' && body.actionCode ? body.actionCode : '';
    const auth = code ? await requireApiAuth([code]) : await requireApiAuth([]);
    if (!auth.ok) return auth.res;

    const format = body.format === 'image' ? 'image' : body.format === 'csv' ? 'csv' : 'html';
    const action = format === 'image' ? 'EXPORT_IMAGE' : format === 'csv' ? 'EXPORT_CSV' : 'EXPORT_HTML';
    const title = String(body.title ?? '页面').slice(0, 64);
    const scope = String(body.scope ?? '当前筛选条件').slice(0, 200);
    const rows = Number(body.rows) || 0;
    const fmtLabel = format === 'image' ? '长图' : format === 'csv' ? 'CSV' : 'HTML';
    await writeActionLog({
      operator: auth.user, action, module: 'export', ip: clientIp(req),
      detail: `导出「${title}」${fmtLabel}：${scope}，约 ${rows} 行`,
    });
    return json({ ok: true });
  } catch (e) { return errorJson(e); }
}