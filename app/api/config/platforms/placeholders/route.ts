// 平台信息 → 数据清洗 → 占位清理：分页查询「不确定 / 不明确」占位记录。
// 只读；批量删除走 placeholders/delete。
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };
const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const from = isDate(str(b?.from, 10)) ? str(b.from, 10) : '';
  const to = isDate(str(b?.to, 10)) ? str(b.to, 10) : '';
  const type = str(b?.type, 20);
  const scope = b?.scope === 'focus' ? 'focus' : 'all';
  const keyword = str(b?.keyword, 100);
  const page = Math.max(1, Math.min(1_000_000, Number(b?.page) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(b?.pageSize) || 20));

  const where = ["p.deleted_at IS NULL", "p.prediction_content IN ('不确定','不明确')"];
  const args: any[] = [];
  if (from) { where.push('p.draw_date >= ?'); args.push(from); }
  if (to) { where.push('p.draw_date <= ?'); args.push(to); }
  if (type) { where.push('p.predict_type = ?'); args.push(type); }
  if (scope === 'focus') where.push('p.platform_id IN (SELECT id FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1)');
  if (keyword) {
    where.push('(p.platform_name LIKE ? OR p.channel_name LIKE ?)');
    const kw = `%${keyword}%`;
    args.push(kw, kw);
  }
  const w = where.join(' AND ');

  const [cnt] = await query<{ n: number }>(`SELECT COUNT(*) n FROM prediction_record p WHERE ${w}`, args);
  const total = Number(cnt?.n ?? 0);
  const rows = await query<any>(
    `SELECT p.id, DATE_FORMAT(p.draw_date,'%Y-%m-%d') draw_date, p.issue_number, p.predict_type,
            p.platform_name, p.channel_name, p.prediction_content, p.hit_result, p.source_file, p.remark,
            COALESCE(i.source_sheet, p.source_sheet) AS source_sheet
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
      WHERE ${w}
      ORDER BY p.draw_date DESC, (i.plat_sort_no IS NULL), i.plat_sort_no, p.id DESC
      LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize],
  );

  return NextResponse.json({
    ok: true, total, page, pageSize,
    rows: rows.map((r) => ({
      id: Number(r.id), drawDate: r.draw_date, issue: r.issue_number, type: r.predict_type,
      platform: r.platform_name, channel: r.channel_name, content: r.prediction_content,
      hit: r.hit_result, sourceFile: r.source_file, sheet: r.source_sheet, remark: r.remark ?? null,
      status: String(r.prediction_content ?? '').trim() === '不明确' ? 'legacy' : 'placeholder',
    })),
  }, { headers: NO_STORE });
}