import { query } from '@/lib/db';
import { TYPE_ORDER, SHEET_ORDER, orderIn } from '@/lib/platform';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 录入用的平台栏目选项：来自 platform_info（分类取其 source_sheet），带出最近一次使用的展示网址 / 实际网址，
// 并按所选日期标出「当天已添加」的栏目（页面上置灰不可选）
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['admin.predictions']);
    if (!auth.ok) return auth.res;
    const date = new URL(req.url).searchParams.get('date') ?? '';
    const rows = await query<any>(
      `SELECT i.id, i.plat_type t, i.plat_name p, i.plat_predict_name n, i.plat_url_name u, i.source_sheet s, i.plat_sort_no sort_no,
         i.plat_web_url web, i.plat_url_display display,
         (SELECT r.url_display FROM prediction_record r WHERE r.platform_id = i.id AND r.deleted_at IS NULL ORDER BY r.draw_date DESC, r.id DESC LIMIT 1) url,
         (SELECT r.url_target FROM prediction_record r WHERE r.platform_id = i.id AND r.url_target IS NOT NULL AND r.deleted_at IS NULL ORDER BY r.draw_date DESC, r.id DESC LIMIT 1) target
       FROM platform_info i WHERE i.deleted_at IS NULL AND i.plat_status = 1`);
    // 当天已有记录的栏目（按 platform_id，同一栏目当天只允许一条）
    const done = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? new Set<number>((await query<any>('SELECT DISTINCT platform_id pid FROM prediction_record WHERE draw_date = ? AND deleted_at IS NULL AND platform_id IS NOT NULL', [date])).map((r) => r.pid))
      : new Set<number>();
    rows.sort((a, b) => orderIn(SHEET_ORDER, a.s) - orderIn(SHEET_ORDER, b.s)
      || orderIn(TYPE_ORDER, a.t) - orderIn(TYPE_ORDER, b.t)
      || (a.sort_no == null ? 1 : 0) - (b.sort_no == null ? 1 : 0)
      || (a.sort_no ?? 0) - (b.sort_no ?? 0)
      || a.p.localeCompare(b.p, 'zh') || a.n.localeCompare(b.n, 'zh'));
    const sheets = [...new Set<string>(rows.map((r) => r.s).filter(Boolean))].sort((a, b) => orderIn(SHEET_ORDER, a) - orderIn(SHEET_ORDER, b));
    return json({
      sheets,
      options: rows.map((r) => ({ id: r.id, type: r.t, platform: r.p, name: r.n, path: r.u, sheet: r.s, url: r.url, target: r.target, web: r.web, display: r.display, added: done.has(r.id) })),
    });
  } catch (e) { return errorJson(e); }
}
