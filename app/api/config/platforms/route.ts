import { query } from '@/lib/db';
import { intParam, json, errorJson } from '@/lib/util';
import { requireApiAuthAll } from '@/lib/auth/guard';

export const runtime = 'nodejs';

const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// 平台信息列表：配置管理 → 平台信息
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.info']);
    if (!auth.ok) return auth.res;

    const sp = new URL(req.url).searchParams;
    const page = intParam(sp.get('page'), 1, 1, 1_000_000);
    const pageSize = intParam(sp.get('pageSize'), 20, 1, 100);
    const offset = (page - 1) * pageSize;

    const where = ['i.deleted_at IS NULL'];
    const params: any[] = [];

    const keyword = str(sp.get('keyword'), 100);
    if (keyword) {
      where.push('(i.plat_name LIKE ? OR i.plat_predict_name LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`);
    }
    const type = str(sp.get('type'), 20);
    if (type) { where.push('i.plat_type = ?'); params.push(type); }
    // 重点关注平台
    const focus = sp.get('focus') === '1';
    if (focus) where.push('i.plat_focus = 1');
    // 多选来源 sheet（逗号分隔）
    const sheetsParam = str(sp.get('sheets'), 400);
    const sheetList = sheetsParam ? sheetsParam.split(',').map((s) => s.trim()).filter(Boolean) : [];
    if (sheetList.length) {
      where.push(`i.source_sheet IN (${sheetList.map(() => '?').join(',')})`);
      params.push(...sheetList);
    }
    // 兼容旧的单选 sheet
    const sheet = str(sp.get('sheet'), 40);
    if (sheet) { where.push('i.source_sheet = ?'); params.push(sheet); }
    const status = str(sp.get('status'), 2);
    if (status === '0' || status === '1') { where.push('i.plat_status = ?'); params.push(Number(status)); }

    const w = where.join(' AND ');
    const [{ total }] = await query(`SELECT COUNT(*) total FROM platform_info i WHERE ${w}`, params);

    // 历史连中/连断：按文案里的数字排序（全局排序，先按空值置后）。
    // sort=histHit|histMiss，dir=asc|desc；dir 只接受枚举，避免拼接注入。
    const sort = str(sp.get('sort'), 20);
    const dir = sp.get('dir') === 'asc' ? 'ASC' : 'DESC';
    let orderBy = 'i.plat_status DESC, (i.plat_sort_no IS NULL), i.plat_sort_no, i.id';
    if (sort === 'histHit' || sort === 'histMiss') {
      const col = sort === 'histHit' ? 'i.plat_hist_max_hit' : 'i.plat_hist_max_miss';
      orderBy = `(NULLIF(${col}, '') IS NULL) ASC,
                 CAST(REGEXP_REPLACE(COALESCE(${col}, ''), '[^0-9]', '') AS UNSIGNED) ${dir},
                 i.plat_status DESC, (i.plat_sort_no IS NULL), i.plat_sort_no, i.id`;
    }

    const rows = await query<any>(
      `SELECT i.id, i.plat_type, i.plat_name, i.plat_predict_name, i.source_sheet, i.plat_focus,
              i.plat_status, i.api_enabled, i.plat_sort_no, i.plat_hist_max_hit, i.plat_hist_max_miss,
              i.plat_web_url, i.updated_at,
              (SELECT COUNT(*) FROM prediction_record p
                WHERE p.platform_id = i.id AND p.deleted_at IS NULL) AS prediction_count
         FROM platform_info i
        WHERE ${w}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );

    const [types, sheets] = await Promise.all([
      query<any>(`SELECT DISTINCT plat_type v FROM platform_info WHERE deleted_at IS NULL ORDER BY v`),
      // sheet 下拉按当前选中的类型过滤，避免选了 9肖 还能看到 4肖 的 sheet
      query<any>(
        `SELECT DISTINCT source_sheet v FROM platform_info
          WHERE deleted_at IS NULL AND source_sheet IS NOT NULL AND source_sheet <> ''
          ${type ? 'AND plat_type = ?' : ''}
          ORDER BY v`,
        type ? [type] : [],
      ),
    ]);
    const [focusRow] = await query<any>(
      `SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1`,
    );

    return json({
      page, pageSize, total: Number(total ?? 0),
      rows: rows.map((r) => ({ ...r, prediction_count: Number(r.prediction_count ?? 0) })),
      types: types.map((r) => r.v),
      sheets: sheets.map((r) => r.v),
      focusCount: Number(focusRow?.n ?? 0),
    });
  } catch (e) {
    return errorJson(e);
  }
}
