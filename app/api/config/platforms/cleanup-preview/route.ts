// 平台信息 → 数据清洗 → 补录与结算：只查「有问题的内容 + 空置」。
// 有问题的内容：格式异常 / 空值 / 旧占位「不明确」；空置：可补日期上未录入的平台。
// 只读查询，不写库；编辑/补录由前端调用预测录入接口。
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { addDays, localToday } from '@/lib/dates';
import { validatePredictionContent } from '@/lib/predictionValidate';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };
const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isMonth = (s: string) => /^\d{4}-\d{2}$/.test(s) && Number(s.slice(5)) >= 1 && Number(s.slice(5)) <= 12;
const STATUS_ORDER: Record<string, number> = { missing: 0, filled: 0, invalid: 1, empty: 2, legacy: 3 };

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const mode = b?.mode === 'month' ? 'month' : 'date';
  const today = localToday();
  let from = '';
  let to = '';
  let fillFrom = '';
  let fillTo = '';
  let date = '';

  if (mode === 'date') {
    date = str(b?.date, 10);
    if (!isDate(date)) return NextResponse.json({ error: '日期格式不正确' }, { status: 400, headers: NO_STORE });
    from = date; to = date; fillFrom = date; fillTo = date;
  } else {
    const month = str(b?.month, 7);
    if (!isMonth(month)) return NextResponse.json({ error: '月份格式不正确' }, { status: 400, headers: NO_STORE });
    const [y, m] = month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    from = `${month}-01`;
    to = `${month}-${String(last).padStart(2, '0')}`;
    fillFrom = from;
    fillTo = month === today.slice(0, 7) ? addDays(today, -2) : to;
    if (fillTo > to) fillTo = to;
  }

  const scope = b?.scope === 'focus' ? 'focus' : 'all';
  const type = str(b?.type, 20);
  const keyword = str(b?.keyword, 100);
  const filledBatch = str(b?.filledBatch, 100);
  const page = Math.max(1, Math.min(1_000_000, Number(b?.page) || 1));
  const pageSize = Math.max(1, Math.min(200, Number(b?.pageSize) || 20));

  const plats = await query<any>(
    `SELECT id, plat_name, plat_predict_name, plat_type, source_sheet, plat_sort_no
       FROM platform_info
      WHERE deleted_at IS NULL AND plat_status = 1
        ${scope === 'focus' ? 'AND plat_focus = 1' : ''}
        ${type ? 'AND plat_type = ?' : ''}
      ORDER BY (plat_sort_no IS NULL), plat_sort_no, id`,
    type ? [type] : [],
  );
  const pids = plats.map((p) => Number(p.id));
  if (!pids.length) {
    return NextResponse.json({
      ok: true, mode, from, to, fillFrom, fillTo, total: 0, platforms: 0, problemCount: 0, missing: 0,
      summary: { invalid: 0, empty: 0, legacy: 0, missing: 0, filled: 0 }, page, pageSize, rows: [],
    }, { headers: NO_STORE });
  }
  const kw = keyword.toLowerCase();
  const matchKw = (platform: string, channel: string | null, content: string | null) =>
    !kw || `${platform}${channel ?? ''}${content ?? ''}`.toLowerCase().includes(kw);

  // 1) 有问题的已有记录：异常 / 空值 / 待清洗
  const recParams: any[] = [pids, from, to];
  const recWhere = ['p.deleted_at IS NULL', 'p.platform_id IN (?)', 'p.draw_date >= ?', 'p.draw_date <= ?'];
  if (type) { recWhere.push('p.predict_type = ?'); recParams.push(type); }
  const recs = await query<any>(
    `SELECT p.id, DATE_FORMAT(p.draw_date,'%Y-%m-%d') draw_date, p.issue_number, p.predict_type,
            p.platform_id, p.platform_name, p.channel_name, p.prediction_content, p.hit_result, p.remark, p.source_file, p.import_batch,
            COALESCE(i.source_sheet, p.source_sheet) AS source_sheet
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
      WHERE ${recWhere.join(' AND ')}
      ORDER BY p.draw_date DESC, (i.plat_sort_no IS NULL), i.plat_sort_no, p.id`,
    recParams,
  );

  const summary = { invalid: 0, empty: 0, legacy: 0, missing: 0, filled: 0 };
  const rows: any[] = [];
  // 空置判断按平台级：该平台当天有任意类型记录即不算空置（与补默认值口径一致）
  const filled = await query<any>(
    `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, platform_id pid FROM prediction_record
      WHERE deleted_at IS NULL AND platform_id IN (?) AND draw_date BETWEEN ? AND ?`,
    [pids, from, to],
  );
  const have = new Set<string>(filled.map((r) => `${r.d}|${Number(r.pid)}`));

  for (const r of recs) {
    const chk = validatePredictionContent(r.predict_type, r.prediction_content);
    let status: 'invalid' | 'empty' | 'legacy' | 'filled' | null = null;
    let statusLabel = '';
    let reason = chk.reason;
    if (chk.status === 'invalid' || chk.status === 'empty' || chk.status === 'legacy') {
      status = chk.status;
      statusLabel = chk.status === 'invalid' ? '异常' : chk.status === 'empty' ? '空值' : '待清洗';
    } else if (chk.status === 'placeholder' && filledBatch && String(r.import_batch ?? '') === filledBatch) {
      // 补默认值后的记录保留在查询结果里，便于确认补录内容
      status = 'filled';
      statusLabel = '已补录';
      reason = '默认补录值「不确定」';
    }
    if (!status) continue;
    if (!matchKw(String(r.platform_name ?? ''), r.channel_name, r.prediction_content)) continue;
    summary[status]++;
    rows.push({
      key: `p-${r.id}`,
      id: Number(r.id),
      placeholder: false,
      drawDate: r.draw_date,
      issue: r.issue_number,
      type: r.predict_type,
      platformId: Number(r.platform_id),
      platform: r.platform_name,
      channel: r.channel_name,
      content: r.prediction_content,
      hit: r.hit_result,
      remark: r.remark,
      sheet: r.source_sheet,
      status,
      statusLabel,
      reason,
    });
  }

  // 2) 空置：可补日期上没有任何记录的平台
  let dates: { d: string; issue: string }[] = [];
  if (mode === 'date') {
    const dr = await query<any>(
      `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i FROM draw_history
        WHERE status = 1 AND draw_date = ? ORDER BY id LIMIT 1`, [date]);
    if (dr[0]) dates = [{ d: dr[0].d, issue: String(dr[0].i) }];
  } else if (fillTo >= fillFrom) {
    const dr = await query<any>(
      `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i FROM draw_history
        WHERE status = 1 AND draw_date BETWEEN ? AND ? ORDER BY draw_date, id`,
      [fillFrom, fillTo],
    );
    const seen = new Set<string>();
    for (const x of dr) {
      if (seen.has(x.d)) continue;
      seen.add(x.d);
      dates.push({ d: x.d, issue: String(x.i) });
    }
  }

  for (const { d, issue } of dates) {
    for (const p of plats) {
      if (have.has(`${d}|${Number(p.id)}`)) continue;
      if (!matchKw(String(p.plat_name ?? ''), p.plat_predict_name ?? null, null)) continue;
      summary.missing++;
      rows.push({
        key: `m-${d}-${p.id}`,
        id: null,
        placeholder: true,
        drawDate: d,
        issue,
        type: p.plat_type,
        platformId: Number(p.id),
        platform: p.plat_name,
        channel: p.plat_predict_name,
        content: null,
        hit: '—',
        remark: null,
        sheet: p.source_sheet,
        status: 'missing',
        statusLabel: '缺失',
        reason: '该日期未录入预测',
      });
    }
  }

  rows.sort((a, b) => (a.drawDate < b.drawDate ? 1 : a.drawDate > b.drawDate ? -1 : 0)
    || ((STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9))
    || String(a.platform).localeCompare(String(b.platform), 'zh')
    || String(a.channel ?? '').localeCompare(String(b.channel ?? ''), 'zh'));

  const total = rows.length;
  const offset = (page - 1) * pageSize;
  return NextResponse.json({
    ok: true, mode, from, to, fillFrom, fillTo,
    total, platforms: pids.length,
    problemCount: summary.invalid + summary.empty + summary.legacy,
    missing: summary.missing,
    summary,
    page, pageSize,
    rows: rows.slice(offset, offset + pageSize),
  }, { headers: NO_STORE });
}
