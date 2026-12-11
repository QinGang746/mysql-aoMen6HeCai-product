// 预测录入：给所选日期/分组下「未录入」的启用平台批量补默认值「不确定」。
// 仅补缺失记录，不覆盖已有内容；补完后可点「更新结果」结算。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { cacheInvalidate } from '@/lib/cache';
import { ENTRY_TYPES } from '@/lib/entry';
import { ENTRY_GROUPS, SHEET_ORDER, FOCUS_TAB, ALL_TAB } from '@/lib/platform';
import { issueFor } from '@/lib/daynav';
import { isDate, localToday } from '@/lib/dates';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.predictions', 'admin.predictions.fillDefault']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const date = String(b?.date ?? '');
  if (!isDate(date)) return NextResponse.json({ error: '日期格式不正确' }, { status: 400, headers: NO_STORE });
  if (date > localToday()) return NextResponse.json({ error: '只能为今天及以前的日期补默认值' }, { status: 400, headers: NO_STORE });

  const rawGroup = String(b?.group ?? FOCUS_TAB);
  const focus = rawGroup === FOCUS_TAB;
  const all = rawGroup === ALL_TAB;
  // 与录入页 Tab 口径一致：重点关注/全部/具体类型走全部来源，只有分组（8-9肖等）限定 sheet
  const type = focus || all
    ? (ENTRY_TYPES.includes(String(b?.type ?? '')) ? String(b.type) : '')
    : (ENTRY_TYPES.includes(rawGroup) ? rawGroup : (ENTRY_TYPES.includes(String(b?.type ?? '')) ? String(b.type) : ''));
  const useAllSheets = focus || all || !!type;
  const group = useAllSheets ? null : (ENTRY_GROUPS.find((g) => g.key === rawGroup) ?? ENTRY_GROUPS[0]);
  const sheets = group ? group.sheets : SHEET_ORDER;
  const keyword = String(b?.keyword ?? '').trim().slice(0, 100);
  const kw = keyword ? `%${keyword}%` : '';

  const { issue } = await issueFor(date);
  if (!issue) return NextResponse.json({ error: '该日期没有可用期号，无法补录' }, { status: 400, headers: NO_STORE });

  const plats = await query<any>(
    `SELECT id, plat_name, plat_predict_name, plat_type, source_sheet FROM platform_info
      WHERE deleted_at IS NULL AND plat_status = 1
        ${group ? 'AND source_sheet IN (?)' : ''} AND plat_type IN (?)
        ${focus ? 'AND plat_focus = 1' : ''}
        ${keyword ? 'AND (plat_name LIKE ? OR plat_predict_name LIKE ?)' : ''}
      ORDER BY (plat_sort_no IS NULL), plat_sort_no, id`,
    [
      ...(group ? [sheets] : []),
      type ? [type] : ENTRY_TYPES,
      ...(keyword ? [kw, kw] : []),
    ],
  );
  const exists = await query<any>(
    `SELECT DISTINCT platform_id pid FROM prediction_record WHERE draw_date = ? AND deleted_at IS NULL AND platform_id IS NOT NULL`,
    [date],
  );
  const have = new Set(exists.map((r) => Number(r.pid)));
  const missing = plats.filter((p) => !have.has(Number(p.id)));

  let inserted = 0;
  const batch = `fill:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  if (missing.length) {
    const drawYear = Number(date.slice(0, 4));
    const values = missing.map((p) => [
      Number(p.id), p.plat_name, p.plat_predict_name, p.source_sheet, p.plat_type,
      date, drawYear, issue, '不确定', null, '待开奖', '默认补录：未录入', '默认补录', batch,
    ]);
    const [res]: any = await pool.query(
      `INSERT IGNORE INTO prediction_record
         (platform_id, platform_name, channel_name, source_sheet, predict_type,
          draw_date, draw_year, issue_number, prediction_content, killed_content, hit_result, remark, source_file, import_batch)
       VALUES ?`,
      [values],
    );
    inserted = Number(res.affectedRows ?? 0);
  }

  const insertedRows = inserted
    ? await query<any>(
      `SELECT id, DATE_FORMAT(draw_date,'%Y-%m-%d') d, platform_id p FROM prediction_record
        WHERE import_batch = ? AND deleted_at IS NULL`,
      [batch],
    )
    : [];

  try {
    await writeActionLog({
      operator: auth.user, action: 'PRED_FILL_DEFAULT', module: 'prediction', ip: clientIp(req),
      detail: `补默认值「不确定」${date}（${focus ? '重点关注' : all ? '全部' : rawGroup}）：缺失 ${missing.length} 条，写入 ${inserted} 条`,
    });
  } catch { /* 审计失败不影响结果 */ }

  cacheInvalidate('platformCleanSummary');
  return NextResponse.json({
    ok: true, date, issue, candidates: plats.length, missing: missing.length, inserted, batch, insertedRows,
  }, { headers: NO_STORE });
}
