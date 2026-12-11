// 系统版重点关注：系统域阈值配置加载
// 三层结构（优先级从高到低）：
//   1. conf_user_insight_rule      —— 按人阈值（user_id + scope='system'），预留“不同的人看不同阈值”
//   2. conf_insight_rule_sys       —— 系统域默认规则（与业务域 conf_insight_rule 完全独立）
//   3. lib/insights DEFAULT_INSIGHT_RULES —— 兜底（系统表未建时）
// 系统域灵敏度 / 档位边界使用独立 KV：sys_insight_sensitivity / sys_insight_grade_bounds
import { query } from '@/lib/db';
import { cached, cacheInvalidate } from '@/lib/cache';
import {
  DEFAULT_INSIGHT_RULES, DEFAULT_SENSITIVITY, normalizeSensitivity,
  type InsightRule, type InsightSensitivity,
} from '@/lib/insights';
import { DEFAULT_GRADE_BOUNDS, parseGradeBounds, type GradeBounds } from '@/lib/insights/signal';

type RuleRow = {
  rule_key: string; rule_group: string; category: string | null;
  label: string; threshold: number; enabled: number; sort_order: number;
};

export function loadSysRules(userId?: number): Promise<InsightRule[]> {
  return cached(`sysRules:${userId ?? 'default'}`, 30_000, () => loadSysRulesRaw(userId));
}
export async function loadSysRulesRaw(userId?: number): Promise<InsightRule[]> {
  try {
    // 按人覆盖（仅覆盖显式配置的规则）
    const overrides = new Map<string, { threshold: number; enabled: boolean }>();
    if (userId) {
      const rows = await query<{ rule_key: string; threshold: number; enabled: number }>(
        `SELECT rule_key, threshold, enabled
           FROM conf_user_insight_rule
          WHERE user_id = ? AND scope = 'system'`,
        [userId],
      );
      for (const r of rows) overrides.set(r.rule_key, { threshold: Number(r.threshold), enabled: Number(r.enabled) === 1 });
    }
    const rows = (await query<RuleRow>(
      `SELECT rule_key, rule_group, category, label, threshold, enabled, sort_order
         FROM conf_insight_rule_sys ORDER BY sort_order, id`,
    )).filter((r) => r.rule_key !== 'consensus.divergence');
    const vals = await loadExtraRuleValues();
    if (!rows.length) return withExtraSysRules(DEFAULT_INSIGHT_RULES, vals);
    return withExtraSysRules(rows.map((r) => {
      const o = overrides.get(r.rule_key);
      return {
        key: r.rule_key, group: r.rule_group as InsightRule['group'], category: r.category,
        label: r.label,
        threshold: o ? o.threshold : Number(r.threshold),
        enabled: o ? o.enabled : Number(r.enabled) === 1,
        sortOrder: Number(r.sort_order),
      };
    }), vals);
  } catch {
    return withExtraSysRules(DEFAULT_INSIGHT_RULES, await loadExtraRuleValues());
  }
}

// 内置兜底规则（不走 conf_insight_rule_sys：其 rule_group 为 ENUM）：
//   明灯门槛 → conf_system_setting.sys_contrarian_rule = {"minN":30,"enabled":true}
//   重肖/重号 4 条 → conf_system_setting.sys_pattern_rules = {"pattern.zodiac":{"threshold":100,"enabled":true},...}
export type ExtraRuleDef = { key: string; group: InsightRule['group']; label: string; sortOrder: number; def: number; settingKey: string };
export const EXTRA_SYS_RULES: ExtraRuleDef[] = [
  { key: 'contrarian.minN', group: 'contrarian', label: '明灯样本门槛（已结算条数≥该值才下强结论）', sortOrder: 70, def: 30, settingKey: 'sys_contrarian_rule' },
  { key: 'contrarian.signalsOnly', group: 'contrarian', label: '信号总表只收真明灯（关闭后偏暗关注也进入信号总表）', sortOrder: 71, def: 1, settingKey: 'sys_contrarian_rule' },
  { key: 'pattern.zodiac', group: 'pattern', label: '单个重肖提醒（某生肖特肖距今未重 ≥ N 期）', sortOrder: 75, def: 300, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.number', group: 'pattern', label: '单个重号提醒（某号码特码距今未重 ≥ N 期）', sortOrder: 76, def: 999, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summaryZodiac', group: 'pattern', label: '汇总重肖提醒（任意特肖距今未重 ≥ N 期）', sortOrder: 77, def: 40, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summaryNumber', group: 'pattern', label: '汇总重号提醒（任意特码距今未重 ≥ N 期）', sortOrder: 78, def: 150, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summaryColor', group: 'pattern', label: '汇总重波提醒（任意特波色距今未重 ≥ N 期）', sortOrder: 79, def: 10, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summaryWuxing', group: 'pattern', label: '汇总重行提醒（任意五行距今未重 ≥ N 期）', sortOrder: 80, def: 15, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summaryParity', group: 'pattern', label: '汇总重单双提醒（特码单双连续两期相同距今 ≥ N 期）', sortOrder: 81, def: 8, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summarySize', group: 'pattern', label: '汇总重大小提醒（特码大小连续两期相同距今 ≥ N 期）', sortOrder: 82, def: 8, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summaryJiaYe', group: 'pattern', label: '汇总重家野提醒（特肖家/野连续两期相同距今 ≥ N 期）', sortOrder: 83, def: 10, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summaryHead', group: 'pattern', label: '汇总重号头提醒（特码头数连续两期相同距今 ≥ N 期）', sortOrder: 84, def: 40, settingKey: 'sys_pattern_rules' },
  { key: 'pattern.summaryTail', group: 'pattern', label: '汇总重号尾提醒（特码尾数连续两期相同距今 ≥ N 期）', sortOrder: 85, def: 20, settingKey: 'sys_pattern_rules' },
];

// 平台连势按预测类型区分阈值（4肖命中率高、连断更长，不能和 9肖共用一套）
// key 里的 9x/size 等是历史存储键；中文 type 用于和 prediction_record.predict_type 对齐。
export const STREAK_TYPE_RULES: { key: string; type: string; label: string; hit: number; miss: number }[] = [
  { key: 'streak.type.9x', type: '9肖', label: '9肖', hit: 15, miss: 3 },
  { key: 'streak.type.8x', type: '8肖', label: '8肖', hit: 18, miss: 4 },
  { key: 'streak.type.7x', type: '7肖', label: '7肖', hit: 20, miss: 5 },
  { key: 'streak.type.6x', type: '6肖', label: '6肖', hit: 22, miss: 6 },
  { key: 'streak.type.4x', type: '4肖', label: '4肖', hit: 25, miss: 8 },
  { key: 'streak.type.size', type: '大小', label: '大小', hit: 9, miss: 6 },
  { key: 'streak.type.parity', type: '单双', label: '单双', hit: 9, miss: 6 },
  { key: 'streak.type.color', type: '波色', label: '波色', hit: 10, miss: 6 },
  { key: 'streak.type.jiaye', type: '家野', label: '家野', hit: 8, miss: 6 },
];

// 读取内置规则的当前值（threshold/enabled）
export function loadExtraRuleValues(): Promise<Map<string, { threshold: number; enabled: boolean }>> {
  return cached('extraRules', 30_000, () => loadExtraRuleValuesRaw());
}
async function loadExtraRuleValuesRaw(): Promise<Map<string, { threshold: number; enabled: boolean }>> {
  const out = new Map<string, { threshold: number; enabled: boolean }>();
  for (const e of EXTRA_SYS_RULES) out.set(e.key, { threshold: e.def, enabled: true });
  try {
    const rows = await query<{ setting_key: string; setting_value: string }>(
      `SELECT setting_key, setting_value FROM conf_system_setting
        WHERE setting_key IN ('sys_contrarian_rule','sys_pattern_rules','sys_streak_type_rules')
           OR setting_key LIKE 'sys_pattern_rule.%'`,
    );
    const by = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
    // 明灯（兼容旧结构 {minN,enabled}）
    const c = JSON.parse(by.get('sys_contrarian_rule') ?? '{}');
    const minN = Number(c.minN);
    out.set('contrarian.minN', { threshold: Number.isInteger(minN) && minN >= 1 && minN <= 999 ? minN : 30, enabled: c.enabled !== false });
    const signalsOnly = Number(c.signalsOnly);
    out.set('contrarian.signalsOnly', { threshold: signalsOnly === 0 || signalsOnly === 1 ? signalsOnly : 1, enabled: signalsOnly !== 0 });
    // 平台连势：按预测类型的连中/连断阈值，存 sys_streak_type_rules
    const streakType = JSON.parse(by.get('sys_streak_type_rules') ?? '{}');
    for (const t of STREAK_TYPE_RULES) {
      const v = streakType?.[t.type];
      out.set(t.key, { threshold: v?.hit ?? t.hit, enabled: v?.enabled !== false });
      const miss = v?.miss ?? t.miss;
      out.set(`${t.key}.miss`, { threshold: miss, enabled: v?.enabled !== false });
    }
    // 重肖/重号：优先逐条 sys_pattern_rule.<key>（新存储），兼容旧合并 JSON sys_pattern_rules
    const p = JSON.parse(by.get('sys_pattern_rules') ?? '{}');
    for (const k of Object.keys(p)) {
      const t = Number(p[k]?.threshold);
      if (out.has(k) && Number.isInteger(t) && t >= 1 && t <= 999) out.set(k, { threshold: t, enabled: p[k]?.enabled !== false });
    }
    for (const [settingKey, raw] of by) {
      if (!settingKey.startsWith('sys_pattern_rule.')) continue;
      const k = settingKey.slice('sys_pattern_rule.'.length);
      try {
        const v = JSON.parse(raw) as { threshold?: unknown; enabled?: unknown };
        const t = Number(v.threshold);
        if (out.has(k) && Number.isInteger(t) && t >= 1 && t <= 999) {
          out.set(k, { threshold: t, enabled: v.enabled !== false });
        }
      } catch { /* 忽略坏 JSON */ }
    }
  } catch { /* 读失败用默认 */ }
  return out;
}

export async function loadContrarianRule(): Promise<{ threshold: number; enabled: boolean }> {
  return (await loadExtraRuleValues()).get('contrarian.minN')!;
}

function withExtraSysRules(list: InsightRule[], vals: Map<string, { threshold: number; enabled: boolean }>): InsightRule[] {
  const have = new Set(list.map((r) => r.key));
  const typeRules = STREAK_TYPE_RULES.map((t) => ({ key: t.key, label: `${t.type} 连中`, def: t.hit, sortOrder: 95, group: 'streak' as const }));
  const missRules = STREAK_TYPE_RULES.map((t) => ({ key: `${t.key}.miss`, label: `${t.type} 连断`, def: t.miss, sortOrder: 96, group: 'streak' as const }));
  const extra = [...EXTRA_SYS_RULES, ...typeRules, ...missRules]
    .filter((e) => !have.has(e.key))
    .map((e) => {
      const v = vals.get(e.key) ?? { threshold: e.def, enabled: true };
      return { key: e.key, group: e.group as InsightRule['group'], category: null, label: e.label, threshold: v.threshold, enabled: v.enabled, sortOrder: e.sortOrder };
    });
  return extra.length ? [...list, ...extra] : list;
}

export function loadSysSensitivity(): Promise<InsightSensitivity> {
  return cached('sysSens', 30_000, async () => {
    try {
      const rows = await query<{ setting_value: string }>(
        `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_insight_sensitivity'`,
      );
      return normalizeSensitivity(rows[0]?.setting_value);
    } catch {
      return DEFAULT_SENSITIVITY;
    }
  });
}

export function loadSysGradeBounds(): Promise<GradeBounds> {
  return cached('sysBounds', 30_000, async () => {
    try {
      const rows = await query<{ setting_value: string }>(
        `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_insight_grade_bounds'`,
      );
      return parseGradeBounds(rows[0]?.setting_value);
    } catch {
      return DEFAULT_GRADE_BOUNDS;
    }
  });
}

// 阈值/灵敏度保存后立即失效（否则要等 TTL 到期才生效）
export function invalidateSysRuleCache() {
  cacheInvalidate('sysRules:');
  cacheInvalidate('extraRules');
  cacheInvalidate('sysSens');
  cacheInvalidate('sysBounds');
  cacheInvalidate('sysInsights:'); // 一期聚合（含按类型阈值）保存后立即重算，不等 30s TTL
  cacheInvalidate('signals:'); // 信号总表 30s 快照依赖规则（停用明灯等需立即生效）
}
