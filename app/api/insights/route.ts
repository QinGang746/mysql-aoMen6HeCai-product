import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import {
  DEFAULT_INSIGHT_RULES,
  DEFAULT_SENSITIVITY,
  buildOmissionSignals,
  buildStreakSignals,
  normalizeSensitivity,
  type InsightDraw,
  type InsightRule,
  type InsightSensitivity,
  type PredictionRow,
} from '@/lib/insights';
import { zodiacOfYear } from '@/lib/lotteryMap';
import { loadNumberMap } from '@/lib/numberMapDb';

export const runtime = 'nodejs';

type RuleRow = {
  rule_key: string;
  rule_group: 'omission' | 'streak';
  category: string | null;
  label: string;
  threshold: number;
  enabled: number;
  sort_order: number;
};

async function loadRules(): Promise<InsightRule[]> {
  try {
    const rows = await query<RuleRow>(
      `SELECT rule_key, rule_group, category, label, threshold, enabled, sort_order
         FROM conf_insight_rule ORDER BY sort_order, id`,
    );
    if (!rows.length) return DEFAULT_INSIGHT_RULES;
    return rows.map((r) => ({
      key: r.rule_key,
      group: r.rule_group,
      category: r.category,
      label: r.label,
      threshold: Number(r.threshold),
      enabled: Number(r.enabled) === 1,
      sortOrder: Number(r.sort_order),
    }));
  } catch {
    // 迁移 13 尚未执行时仍可查看，使用默认阈值
    return DEFAULT_INSIGHT_RULES;
  }
}

// 灵敏度档位存 conf_system_setting；表或键缺失时用 standard（与历史行为一致）
async function loadSensitivity(): Promise<InsightSensitivity> {
  try {
    const rows = await query<{ setting_value: string }>(
      `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'insight_sensitivity'`,
    );
    return normalizeSensitivity(rows[0]?.setting_value);
  } catch {
    return DEFAULT_SENSITIVITY;
  }
}

export async function GET() {
  try {
    const auth = await requireApiAuth(['overview.insights']);
    if (!auth.ok) return auth.res;

    const rules = await loadRules();
    const sensitivity = await loadSensitivity();
    const draws = (await query<any>(
      `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i, lunar_year ly,
              special_number n, special_zodiac z, special_color c, special_wuxing w
         FROM draw_history
        WHERE status = 1
        ORDER BY draw_date, id`,
    )).map<InsightDraw>((r) => ({
      date: r.d, issue: r.i, num: Number(r.n), zodiac: r.z ?? '', color: r.c ?? '', wuxing: r.w ?? null,
      lunarYear: Number(r.ly),
    }));

    if (!draws.length) {
      return json({
        latest: null, issue: null, month: '', drawCount: 0, rules, sensitivity,
        lunarYear: null, mapZodiac: null, numberMap: [],
        omissions: [], streaks: [], summary: { high: 0, medium: 0, watch: 0, omissionHit: 0, streakHit: 0, totalSignals: 0 },
        bestHit: null, bestMiss: null, generatedAt: new Date().toISOString(),
      });
    }

    const latest = draws[draws.length - 1];
    const month = latest.date.slice(0, 7);
    const lunarYear = latest.lunarYear;
    const mapZodiac = zodiacOfYear(lunarYear);
    const numberMap = await loadNumberMap(lunarYear);
    const omissions = buildOmissionSignals(draws, month, rules, numberMap, sensitivity);

    const predictionRows = (await query<any>(
      `SELECT platform_id pid, predict_type t, platform_name p, channel_name c,
              DATE_FORMAT(draw_date,'%Y-%m-%d') d, hit_result h
         FROM prediction_record
        WHERE deleted_at IS NULL AND platform_id IS NOT NULL
          AND hit_result IN ('命中','未命中')
        ORDER BY platform_id, draw_date, id`,
    )).map<PredictionRow>((r) => ({
      pid: Number(r.pid), type: r.t, platform: r.p, channel: r.c ?? '', date: r.d, hit: r.h === '命中',
    }));

    const streaks = buildStreakSignals(predictionRows, latest.date, rules, sensitivity);
    const high = [...omissions, ...streaks].filter((x) => x.level === 'high').length;
    const medium = [...omissions, ...streaks].filter((x) => x.level === 'medium').length;
    const watch = [...omissions, ...streaks].filter((x) => x.level === 'watch').length;
    const omissionHit = omissions.filter((x) => x.status === 'hit').length;
    const streakHit = streaks.filter((x) => x.status === 'hit').length;

    const bestHit = [...streaks].sort((a, b) => b.maxHit - a.maxHit || b.hitRate - a.hitRate)[0] ?? null;
    const bestMiss = [...streaks].sort((a, b) => b.maxMiss - a.maxMiss || b.hitRate - a.hitRate)[0] ?? null;

    return json({
      latest: latest.date,
      issue: latest.issue,
      month,
      drawCount: draws.length,
      lunarYear,
      mapZodiac,
      numberMap,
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
    });
  } catch (e) {
    return errorJson(e);
  }
}
