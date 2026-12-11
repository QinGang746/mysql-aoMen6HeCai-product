// 平台信息 → 数据清洗 → 数据检测（只读）。
// 按平台类型校验预测内容；支持类型/日期范围/关键字筛选，分批扫描，不写库。
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import {
  VALIDATE_STATUS_LABEL, validatePredictionContent, type PredictionStatus,
} from '@/lib/predictionValidate';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };
const BATCH = 2000;
const DETAIL_LIMIT = 2000;
const STATUSES: PredictionStatus[] = ['normal', 'placeholder', 'legacy', 'empty', 'invalid', 'unknown'];

const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const types = Array.isArray(b?.types)
    ? b.types.map((t: unknown) => str(t, 20)).filter(Boolean).slice(0, 30)
    : [];
  const from = isDate(str(b?.from, 10)) ? str(b.from, 10) : '';
  const to = isDate(str(b?.to, 10)) ? str(b.to, 10) : '';
  const keyword = str(b?.keyword, 100);

  const where = ['p.deleted_at IS NULL'];
  const params: any[] = [];
  if (types.length) { where.push('p.predict_type IN (?)'); params.push(types); }
  if (from) { where.push('p.draw_date >= ?'); params.push(from); }
  if (to) { where.push('p.draw_date <= ?'); params.push(to); }
  if (keyword) {
    where.push('(p.platform_name LIKE ? OR p.channel_name LIKE ? OR p.prediction_content LIKE ?)');
    const kw = `%${keyword}%`;
    params.push(kw, kw, kw);
  }
  const w = where.join(' AND ');

  const summary: Record<PredictionStatus, number> = {
    normal: 0, placeholder: 0, legacy: 0, empty: 0, invalid: 0, unknown: 0,
  };
  const byType: Record<string, Record<PredictionStatus, number>> = {};
  const rows: any[] = [];
  let scanned = 0;
  let lastId = 0;
  let truncated = false;

  while (true) {
    const batch = await query<any>(
      `SELECT p.id, DATE_FORMAT(p.draw_date,'%Y-%m-%d') draw_date, p.issue_number, p.predict_type,
              p.platform_name, p.channel_name, p.prediction_content, p.remark,
              COALESCE(i.source_sheet, p.source_sheet) AS source_sheet
         FROM prediction_record p
         LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
        WHERE ${w} AND p.id > ?
        ORDER BY p.id
        LIMIT ?`,
      [...params, lastId, BATCH],
    );
    if (!batch.length) break;
    scanned += batch.length;
    lastId = Number(batch[batch.length - 1].id);

    for (const r of batch) {
      const chk = validatePredictionContent(r.predict_type, r.prediction_content);
      summary[chk.status]++;
      const t = String(r.predict_type ?? '');
      if (!byType[t]) byType[t] = { normal: 0, placeholder: 0, legacy: 0, empty: 0, invalid: 0, unknown: 0 };
      byType[t][chk.status]++;

      // 正常/合法占位只计数，不返回明细；待清洗/空值/异常/无法校验供页面筛选处理
      if (chk.status === 'normal' || chk.status === 'placeholder') continue;
      if (rows.length >= DETAIL_LIMIT) { truncated = true; continue; }
      rows.push({
        id: Number(r.id),
        drawDate: r.draw_date,
        issue: r.issue_number,
        type: r.predict_type,
        platform: r.platform_name,
        channel: r.channel_name,
        sheet: r.source_sheet,
        content: r.prediction_content,
        remark: r.remark,
        status: chk.status,
        statusLabel: VALIDATE_STATUS_LABEL[chk.status],
        reason: chk.reason,
        suggestion: chk.suggestion,
      });
    }

    if (batch.length < BATCH) break;
  }

  return NextResponse.json({
    ok: true,
    scanned,
    truncated,
    summary,
    pending: summary.legacy + summary.empty + summary.invalid + summary.unknown,
    byType: Object.entries(byType)
      .map(([type, n]) => ({ type, ...n, total: STATUSES.reduce((a, s) => a + n[s], 0) }))
      .sort((a, b) => b.total - a.total || a.type.localeCompare(b.type, 'zh')),
    rows,
  }, { headers: NO_STORE });
}
