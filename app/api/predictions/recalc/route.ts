// 手动更新预测结果：按开奖数据重算指定日期 / 月份的 hit_result（含「待开奖」→ 命中/未命中）。
// 供「预测数据（录入）」和「平台预测」页面的「更新结果」按钮使用。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { cacheInvalidate } from '@/lib/cache';
import { deriveHit, inferKillKeys, killKey } from '@/lib/hit';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

type Row = {
  id: number; pid: number | string; t: string; c: string | null; h: string;
  z: string | null; n: number | null; col: string | null; wx: string | null;
};

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(['admin.predictions.recalc', 'platform.monthly', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const date = typeof b?.date === 'string' ? b.date.trim() : '';
  const month = typeof b?.month === 'string' ? b.month.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) && !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: '请传 date（YYYY-MM-DD）或 month（YYYY-MM）' }, { status: 400, headers: NO_STORE });
  }
  const scopeSql = date ? 'AND p.draw_date = ?' : "AND DATE_FORMAT(p.draw_date, '%Y-%m') = ?";
  const scopeArg = date || month;
  // 数据清洗页传可选筛选，只重算当前查询范围，避免整月/整日全量重算
  const focus = b?.scope === 'focus';
  const type = typeof b?.type === 'string' ? b.type.trim().slice(0, 20) : '';
  const keyword = typeof b?.keyword === 'string' ? b.keyword.trim().slice(0, 100) : '';
  const extraSql: string[] = [];
  const extraArgs: any[] = [];
  if (focus) extraSql.push('AND p.platform_id IN (SELECT id FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1)');
  if (type) { extraSql.push('AND p.predict_type = ?'); extraArgs.push(type); }
  if (keyword) {
    extraSql.push('AND (p.platform_name LIKE ? OR p.channel_name LIKE ? OR p.prediction_content LIKE ?)');
    const kw = `%${keyword}%`;
    extraArgs.push(kw, kw, kw);
  }

  // 杀肖口径反推（与自动结算一致）
  const hist = await query<{ pid: number | string; t: string; in_hit: number | string | null; out_hit: number | string | null }>(
    `SELECT p.platform_id pid, p.predict_type t,
            SUM(p.hit_result = '命中' AND INSTR(p.prediction_content, d.special_zodiac) > 0) in_hit,
            SUM(p.hit_result = '命中' AND d.special_zodiac IS NOT NULL AND d.special_zodiac <> ''
                AND INSTR(p.prediction_content, d.special_zodiac) = 0) out_hit
       FROM prediction_record p
       JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
      WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中')
        AND p.prediction_content NOT IN ('不确定','不明确')
        AND p.predict_type IN ('9肖','8肖','7肖','6肖','4肖')
      GROUP BY p.platform_id, p.predict_type`,
  );
  const killKeys = inferKillKeys(hist);

  const rows = await query<Row>(
    `SELECT p.id, p.platform_id pid, p.predict_type t, p.prediction_content c, p.hit_result h,
            d.special_zodiac z, d.special_number n, d.special_color col, d.special_wuxing wx
       FROM prediction_record p
       JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
      WHERE p.deleted_at IS NULL
        AND p.prediction_content NOT IN ('不确定','不明确') ${scopeSql} ${extraSql.join(' ')}`,
    [scopeArg, ...extraArgs],
  );

  const changes: { id: number; to: '命中' | '未命中'; from: string; type: string }[] = [];
  for (const r of rows) {
    const hit = deriveHit(r.t, String(r.c ?? ''), {
      z: r.z == null ? null : String(r.z),
      n: r.n == null ? null : Number(r.n),
      color: r.col == null ? null : String(r.col),
      wuxing: r.wx == null ? null : String(r.wx),
    }, killKeys.has(killKey(r.pid, r.t)));
    if (!hit || hit === r.h) continue;
    changes.push({ id: Number(r.id), to: hit, from: r.h, type: r.t });
  }

  if (changes.length) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const ch of changes) {
        await conn.query(`UPDATE prediction_record SET hit_result = ? WHERE id = ?`, [ch.to, ch.id]);
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    cacheInvalidate('signals:');
    cacheInvalidate('platformCleanSummary');
  }

  const byType: Record<string, number> = {};
  for (const ch of changes) byType[ch.type] = (byType[ch.type] ?? 0) + 1;
  const settled = changes.filter((c) => c.from === '待开奖').length;
  const scopeLabel = date || month;

  try {
    await writeActionLog({
      operator: auth.user, action: 'PRED_RECALC', module: 'prediction', ip: clientIp(req),
      detail: `手动更新预测结果 ${scopeLabel}：检查 ${rows.length} 条，修改 ${changes.length} 条（待开奖结算 ${settled} 条）`,
    });
  } catch { /* 审计失败不影响结果 */ }

  return NextResponse.json({
    ok: true, scope: scopeLabel, scanned: rows.length, changed: changes.length, settled, byType,
    changes: changes.map((c) => ({ id: c.id, from: c.from, to: c.to })),
  }, { headers: NO_STORE });
}
