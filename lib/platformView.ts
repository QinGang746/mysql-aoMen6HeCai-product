import { query } from '@/lib/db';
import { dayNavData, issueFor } from '@/lib/daynav';
import { isDate } from '@/lib/dates';
import { SHEET_ORDER as SHEETS } from '@/lib/platform';
import { SHEET_ORDER, TYPE_ORDER, orderIn } from '@/lib/platform';

// 预测查看的取数：某天有预测内容的 4/6/7/8/9 肖平台 + 近 10 期开奖。
// 「预测查看」与「重点推荐 → 预测查看 tab」共用，避免两处各写一份 SQL。
const killType = (sheet: string, type: string) => sheet === '其它预测' && (type === '4肖' || type === '2肖');

export async function loadPredictionView(date: string, withRecent = true) {
  const rows = await query<any>(
    `SELECT id, type, platform, channel, post, sheet, issue, content, killed, risk, remark, histHit, histMiss, focus
       FROM (
         SELECT p.platform_id AS id, p.predict_type AS type, p.platform_name AS platform,
                p.channel_name AS channel, i.plat_predict_name AS post, p.source_sheet AS sheet, p.issue_number AS issue,
                p.prediction_content AS content, p.killed_content AS killed,
                i.ai_04_fengxian_dengji AS risk, i.plat_remark AS remark, i.plat_focus AS focus,
                i.plat_hist_max_hit AS histHit, i.plat_hist_max_miss AS histMiss,
                ROW_NUMBER() OVER (PARTITION BY p.platform_id ORDER BY p.issue_number DESC, p.id DESC) AS rn
           FROM prediction_record p
           JOIN platform_info i ON i.id = p.platform_id
          WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND p.draw_date = ?
            AND p.prediction_content IS NOT NULL AND p.prediction_content <> ''
            AND p.source_sheet <> '其它预测'
            AND p.predict_type IN ('4肖', '6肖', '7肖', '8肖', '9肖')
       ) t
      WHERE rn = 1`,
    [date],
  );

  rows.sort((a, b) =>
    (Number(b.focus) === 1 ? 1 : 0) - (Number(a.focus) === 1 ? 1 : 0)
    || orderIn(SHEET_ORDER, a.sheet) - orderIn(SHEET_ORDER, b.sheet)
    || orderIn(TYPE_ORDER, a.type) - orderIn(TYPE_ORDER, b.type)
    || String(a.platform).localeCompare(String(b.platform), 'zh')
    || String(a.channel ?? '').localeCompare(String(b.channel ?? ''), 'zh'));

  const recent = !withRecent ? [] : await query<any>(
    `SELECT id, draw_year, issue_number, draw_date, week_day, numbers, zodiacs, colors, wuxings,
            special_number, special_zodiac, special_color, special_wuxing
       FROM draw_history WHERE status = 1
      ORDER BY draw_date DESC, id DESC LIMIT 10`,
  );

  return {
    platforms: rows.map((r) => ({
      id: r.id, type: r.type, platform: r.platform, channel: r.channel ?? '', post: r.post ?? '', sheet: r.sheet, focus: Number(r.focus) === 1,
      issue: r.issue, content: r.content ?? '', killed: r.killed ?? '', kill: killType(r.sheet, r.type),
      risk: r.risk ?? null, remark: r.remark ?? null, histHit: r.histHit ?? null, histMiss: r.histMiss ?? null,
    })),
    recent,
  };
}

// 完整接口响应：日期（缺省取最近有预测的一天）+ 左侧日期导航 + 平台列表（可选近 10 期开奖）
export async function buildPredictionViewResponse(want: string, withRecent: boolean) {
  let date: string | null = isDate(want) ? want : null;
  if (!date) {
    const latest = (await query<any>(
      `SELECT MAX(draw_date) d FROM prediction_record
        WHERE deleted_at IS NULL AND prediction_content IS NOT NULL AND prediction_content <> ''
          AND source_sheet <> '其它预测'
          AND predict_type IN ('4肖', '6肖', '7肖', '8肖', '9肖')`,
    ))[0]?.d as string | null;
    date = latest ?? null;
  }
  if (!date) return { date: null, issue: null, hasDraw: false, platforms: [], recent: [] };
  const { platforms, recent } = await loadPredictionView(date, withRecent);
  const nav = await dayNavData(SHEETS, { nonEmpty: true, types: ['4肖', '6肖', '7肖', '8肖', '9肖'], excludeSheets: ['其它预测'] });
  const iss = await issueFor(date);
  return { date, issue: iss.issue, hasDraw: iss.hasDraw, nav, platforms, recent };
}
