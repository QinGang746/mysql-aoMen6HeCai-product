// 平台信息 · 重算历史命中：按玩法重新判定已结算记录（命中/未命中）。
// 先 dry-run 返回不一致条数，前端确认后再 apply 写库；写库后自动刷新平台历史连势。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { deriveHit, inferKillKeys, killKey } from '@/lib/hit';
import { recalcPlatformHist } from '@/lib/platformHist';
import { cacheInvalidate } from '@/lib/cache';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

type SettledRow = {
  id: number; pid: number | string; t: string; c: string | null; h: '命中' | '未命中' | '待开奖';
  z: string | null; n: number | null; col: string | null; wx: string | null;
  dt: string; issue: string; platform: string; channel: string | null;
};

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;

  const body = await req.json().catch(() => ({}));
  const apply = body?.apply === true;
  const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  const from = isDate(str(body?.from, 10)) ? str(body.from, 10) : '';
  const to = isDate(str(body?.to, 10)) ? str(body.to, 10) : '';
  const type = str(body?.type, 20);
  const focus = body?.scope === 'focus';
  const rowWhere = ['p.deleted_at IS NULL', "p.hit_result IN ('命中','未命中','待开奖')", "p.prediction_content NOT IN ('不确定','不明确')"];
  const rowArgs: any[] = [];
  if (from) { rowWhere.push('p.draw_date >= ?'); rowArgs.push(from); }
  if (to) { rowWhere.push('p.draw_date <= ?'); rowArgs.push(to); }
  if (type) { rowWhere.push('p.predict_type = ?'); rowArgs.push(type); }
  if (focus) rowWhere.push('p.platform_id IN (SELECT id FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1)');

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

  const rows = await query<SettledRow>(
    `SELECT p.id, p.platform_id pid, p.predict_type t, p.prediction_content c, p.hit_result h,
            d.special_zodiac z, d.special_number n, d.special_color col, d.special_wuxing wx,
            DATE_FORMAT(p.draw_date,'%Y-%m-%d') dt, p.issue_number issue,
            p.platform_name platform, p.channel_name channel
       FROM prediction_record p
       JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
      WHERE ${rowWhere.join(' AND ')}`,
    rowArgs,
  );

  const changes: { id: number; to: '命中' | '未命中'; from: string; type: string; content: string; date: string; issue: string; platform: string; channel: string | null }[] = [];
  const byType: Record<string, number> = {};
  for (const r of rows) {
    const type = String(r.t ?? '');
    const hit = deriveHit(type, String(r.c ?? ''), {
      z: r.z == null ? null : String(r.z),
      n: r.n == null ? null : Number(r.n),
      color: r.col == null ? null : String(r.col),
      wuxing: r.wx == null ? null : String(r.wx),
    }, killKeys.has(killKey(r.pid, type)));
    if (!hit || hit === r.h) continue;
    changes.push({
      id: r.id, to: hit, from: r.h, type, content: String(r.c ?? ''),
      date: r.dt, issue: r.issue, platform: r.platform, channel: r.channel,
    });
    byType[type] = (byType[type] ?? 0) + 1;
  }

  if (!apply) {
    return NextResponse.json({
      ok: true, applied: false, scanned: rows.length, changed: changes.length, byType,
      samples: changes.slice(0, 200).map((c) => ({
        id: c.id, date: c.date, issue: c.issue, type: c.type, platform: c.platform,
        channel: c.channel, content: c.content, from: c.from, to: c.to,
      })),
    }, { headers: NO_STORE });
  }

  const started = Date.now();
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

  const streak = await recalcPlatformHist();
  cacheInvalidate('platformCleanSummary');
  try {
    await writeActionLog({
      operator: auth.user, action: 'PLAT_RECALC_HIT', module: 'platform', ip: clientIp(req),
      detail: `重算历史命中：检查 ${rows.length} 条，修改 ${changes.length} 条（${Object.entries(byType).map(([k, v]) => `${k} ${v}`).join('、') || '无'}），耗时 ${Date.now() - started}ms`,
    });
  } catch { /* 审计失败不影响结果 */ }

  return NextResponse.json({
    ok: true, applied: true, scanned: rows.length, changed: changes.length, byType, streak,
  }, { headers: NO_STORE });
}
