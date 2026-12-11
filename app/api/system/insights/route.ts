// 系统版重点关注：一期数据接口（遗漏 + 连势 + 总览）
// 与业务版 /api/insights 的唯一差异：阈值走系统域三层加载（按人 > conf_insight_rule_sys > 兜底），
// 灵敏度/档位边界走独立 KV（sys_insight_sensitivity / sys_insight_grade_bounds）。
import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { buildOmissionSignals, buildStreakSignals, type InsightDraw, type PredictionRow } from '@/lib/insights';
import { zodiacOfYear } from '@/lib/lotteryMap';
import { loadNumberMap } from '@/lib/numberMapDb';
import { loadSysRules, loadSysSensitivity, loadSysGradeBounds } from '@/lib/insights/sysRules';
import { loadPlatformUrlMap } from '@/lib/platformUrls';
import { cached } from '@/lib/cache';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['system.insights']);
    if (!auth.ok) return auth.res;

    // until：截止日（YYYY-MM-DD，含该日）——选中后只统计该日及之前的数据（历史状态回放）；非法则忽略
    const url = new URL(req.url);
    const untilRaw = url.searchParams.get('until') ?? '';
    const until = /^\d{4}-\d{2}-\d{2}$/.test(untilRaw) ? untilRaw : '';
    const untilSql = 'AND draw_date <= ?';
    const untilArgs = until ? [until] : [];

    // 系统版首屏聚合（全表预测 + 遗漏/连势重算 + 348KB 载荷）按 until+用户缓存 30s
    return json(await cached(`sysInsights:${until}:${auth.user.id}`, 30_000, async () => {
    // 时间列表（DayNav）：日期与期号来自历史开奖（哪年哪天哪期）；
    // 每天的“数量”= 当天预测记录条数（有预测内容才展示条数），月份完整/缺失标签也按预测覆盖判定
    const dayRows = await query<{ d: string; i: string; pc: number }>(
      `SELECT DATE_FORMAT(h.draw_date,'%Y-%m-%d') d, MAX(h.issue_number) i, COUNT(p.id) pc
         FROM draw_history h
         LEFT JOIN prediction_record p
           ON p.deleted_at IS NULL AND p.platform_id IS NOT NULL AND p.draw_date = h.draw_date
        WHERE h.status = 1
        GROUP BY DATE_FORMAT(h.draw_date,'%Y-%m-%d')
        ORDER BY d DESC`,
    );
    const days = dayRows.map((r) => ({ date: r.d, count: Number(r.pc), issue: r.i }));
    const minDate = days.length ? days[days.length - 1].date : null;
    const issueMap = Object.fromEntries(days.map((x) => [x.date, x.issue]));

    const rules = await loadSysRules(auth.user.id);
    const sensitivity = await loadSysSensitivity();
    const bounds = await loadSysGradeBounds();
    const draws = (await query<any>(
      `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i, lunar_year ly,
              special_number n, special_zodiac z, special_color c, special_wuxing w
         FROM draw_history
        WHERE status = 1 ${until ? untilSql : ''}
        ORDER BY draw_date, id`,
      untilArgs,
    )).map<InsightDraw>((r) => ({
      date: r.d, issue: r.i, num: Number(r.n), zodiac: r.z ?? '', color: r.c ?? '', wuxing: r.w ?? null,
      lunarYear: Number(r.ly),
    }));

    if (!draws.length) {
      return {
        latest: null, issue: null, month: '', drawCount: 0, rules, sensitivity, days, minDate, issueMap, until,
        lunarYear: null, mapZodiac: null, numberMap: [], monthDraws: [],
        omissions: [], streaks: [], summary: { high: 0, medium: 0, watch: 0, omissionHit: 0, streakHit: 0, totalSignals: 0 },
        bestHit: null, bestMiss: null, generatedAt: new Date().toISOString(),
      };
    }

    const latest = draws[draws.length - 1];
    const month = latest.date.slice(0, 7);
    const lunarYear = latest.lunarYear;
    const mapZodiac = zodiacOfYear(lunarYear);
    const numberMap = await loadNumberMap(lunarYear);
    // 一期（遗漏/连势）的分级系数沿用业务版 SENSITIVITY_PRESETS 口径；二期模块使用 bounds
    const omissions = buildOmissionSignals(draws, month, rules, numberMap, sensitivity);

    const predictionRows = (await query<any>(
      `SELECT platform_id pid, predict_type t, platform_name p, channel_name c,
              DATE_FORMAT(draw_date,'%Y-%m-%d') d, hit_result h, prediction_content pc
         FROM prediction_record
        WHERE deleted_at IS NULL AND platform_id IS NOT NULL
          AND hit_result IN ('命中','未命中','待开奖') ${until ? untilSql : ''}
        ORDER BY platform_id, draw_date, id`,
      untilArgs,
    )).map<PredictionRow>((r) => ({
      pid: Number(r.pid), type: r.t, platform: r.p, channel: r.c ?? '', date: r.d, hit: r.h === '命中',
      content: r.pc, pending: r.h === '待开奖',
    }));

    const streaks = buildStreakSignals(predictionRows, latest.date, rules, sensitivity, { replay: !!until });
    const platUrls = await loadPlatformUrlMap();
    for (const s of streaks) s.url = platUrls.get(s.id) ?? null;
    void bounds; // 系统版边界 KV 已加载（供响应一致性），一期分级不使用
    const high = [...omissions, ...streaks].filter((x) => x.level === 'high').length;
    const medium = [...omissions, ...streaks].filter((x) => x.level === 'medium').length;
    const watch = [...omissions, ...streaks].filter((x) => x.level === 'watch').length;
    const omissionHit = omissions.filter((x) => x.status === 'hit').length;
    const streakHit = streaks.filter((x) => x.status === 'hit').length;

    const bestHit = [...streaks].sort((a, b) => b.maxHit - a.maxHit || b.hitRate - a.hitRate)[0] ?? null;
    const bestMiss = [...streaks].sort((a, b) => b.maxMiss - a.maxMiss || b.hitRate - a.hitRate)[0] ?? null;

    return {
      latest: latest.date,
      issue: latest.issue,
      month,
      days,
      minDate,
      issueMap,
      until,
      drawCount: draws.length,
      lunarYear,
      mapZodiac,
      numberMap,
      monthDraws: draws.filter((d) => d.date.startsWith(month)).map((d) => ({ date: d.date, issue: d.issue, num: d.num, zodiac: d.zodiac, color: d.color })),
      rules,
      sensitivity,
      omissions,
      streaks,
      summary: {
        high, medium, watch, omissionHit, streakHit,
        totalSignals: high + medium + watch,
      },
      bestHit, bestMiss,
      generatedAt: new Date().toISOString(),
    };
    }));
  } catch (e) {
    return errorJson(e);
  }
}
