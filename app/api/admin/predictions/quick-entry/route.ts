// 预测历史弹窗 · 占位快捷录入：只补录「不确定/不明确」记录，平台/期数保持不变。
// 可调整来源 URL，按玩法重算被杀内容与命中结果。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { cacheInvalidate } from '@/lib/cache';
import { checkContent, killedOf, normalizeContent } from '@/lib/entry';
import { isPlaceholderContent } from '@/lib/predictionValidate';
import { deriveHit, inferKillKeys, killKey, FOLLOW_ZODIAC, KILL_ZODIAC } from '@/lib/hit';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.predictions', 'admin.predictions.edit']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const id = Number(b?.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: '缺少记录 id' }, { status: 400, headers: NO_STORE });
  }
  const cur = (await query<any>(
    `SELECT id, platform_id, predict_type, platform_name, channel_name, draw_year, issue_number,
            prediction_content, url_display, url_target
       FROM prediction_record WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [id],
  ))[0];
  if (!cur) return NextResponse.json({ error: '记录不存在或已删除' }, { status: 404, headers: NO_STORE });
  if (!isPlaceholderContent(cur.prediction_content)) {
    return NextResponse.json({ error: '只有「不确定/不明确」占位记录可以快捷录入' }, { status: 400, headers: NO_STORE });
  }
  // 平台/期数是上下文，不允许在这个快捷弹窗里改，避免唯一键和历史日期错位
  if (b?.issue && String(b.issue) !== String(cur.issue_number ?? '')) {
    return NextResponse.json({ error: '期数不可在此修改' }, { status: 400, headers: NO_STORE });
  }
  if (b?.platformName && str(b.platformName, 255) !== String(cur.platform_name ?? '')) {
    return NextResponse.json({ error: '平台名称不可在此修改' }, { status: 400, headers: NO_STORE });
  }

  const type = String(cur.predict_type ?? '');
  const content = normalizeContent(type, str(b?.content, 255));
  if (!content || isPlaceholderContent(content)) {
    return NextResponse.json({ error: '请填写真实的预测内容' }, { status: 400, headers: NO_STORE });
  }
  const ce = checkContent(type, content);
  if (ce) return NextResponse.json({ error: ce }, { status: 400, headers: NO_STORE });
  const killed = killedOf(type, content) || null;

  const hasUrl = typeof b?.url === 'string';
  const url = hasUrl ? str(b.url, 500) : '';
  const urlTarget = hasUrl ? (url || null) : (cur.url_target ?? null);
  const urlDisplay = hasUrl ? (url || null) : (cur.url_display ?? null);

  // 开奖属性 + 杀肖口径反推（与自动结算/重算历史命中一致）
  const [draw] = await query<any>(
    `SELECT special_zodiac z, special_number n, special_color col, special_wuxing wx
       FROM draw_history WHERE draw_year = ? AND issue_number = ? AND status = 1 LIMIT 1`,
    [cur.draw_year, cur.issue_number],
  );
  let killMode = KILL_ZODIAC.has(type);
  if (FOLLOW_ZODIAC.has(type) && cur.platform_id != null) {
    const [hist] = await query<any>(
      `SELECT SUM(p.hit_result = '命中' AND INSTR(p.prediction_content, d.special_zodiac) > 0) in_hit,
              SUM(p.hit_result = '命中' AND d.special_zodiac IS NOT NULL AND d.special_zodiac <> ''
                  AND INSTR(p.prediction_content, d.special_zodiac) = 0) out_hit
         FROM prediction_record p
         JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
        WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中')
          AND p.prediction_content NOT IN ('不确定','不明确')
          AND p.platform_id = ? AND p.predict_type = ?`,
      [cur.platform_id, type],
    );
    const keys = inferKillKeys([{ pid: cur.platform_id, t: type, in_hit: hist?.in_hit ?? 0, out_hit: hist?.out_hit ?? 0 }]);
    killMode = keys.has(killKey(cur.platform_id, type));
  }

  const hit = draw ? deriveHit(type, content, {
    z: draw.z == null ? null : String(draw.z),
    n: draw.n == null ? null : Number(draw.n),
    color: draw.col == null ? null : String(draw.col),
    wuxing: draw.wx == null ? null : String(draw.wx),
  }, killMode) : null;
  const hitResult = hit ?? '待开奖';

  await pool.query(
    `UPDATE prediction_record
        SET prediction_content = ?, killed_content = ?, url_display = ?, url_target = ?,
            hit_result = ?, updated_at = NOW()
      WHERE id = ? AND deleted_at IS NULL`,
    [content, killed, urlDisplay, urlTarget, hitResult, id],
  );
  cacheInvalidate('signals:');
  cacheInvalidate('sysInsights:');
  cacheInvalidate('rank:');
  cacheInvalidate('platformCleanSummary');

  try {
    await writeActionLog({
      operator: auth.user, action: 'PRED_UPDATE', module: 'prediction', ip: clientIp(req),
      detail: `快捷录入预测 ${cur.platform_name}·${cur.channel_name ?? ''} 第${cur.issue_number}期：不确定 → ${content}（${hitResult}）`,
    });
  } catch { /* 审计失败不影响已保存 */ }

  return NextResponse.json({ ok: true, content, killed, hit: hitResult, url: urlTarget }, { headers: NO_STORE });
}