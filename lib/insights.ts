// 重点关注 / 数据雷达：遗漏与平台连势的纯计算逻辑（不依赖数据库）
// 口径：只看特码；遗漏 = 截至最新一期连续未开出的期数。

import { numberMapOf, pad2, type NumberMeta } from './lotteryMap';
import { isPlaceholderContent } from './predictionValidate';
import { computeStreakStats } from './streak';

export const INSIGHT_ZODIACS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
export const INSIGHT_WUXINGS = ['金', '木', '水', '火', '土'];

export type InsightDraw = {
  date: string;
  issue: string;
  num: number;
  zodiac: string;
  color: string;
  wuxing: string | null;
  lunarYear: number;
};

export type OmissionCategory = {
  key: string;
  label: string;
  values: string[];
  valueOf: (d: InsightDraw) => string;
  unit?: string;
};

export const OMISSION_CATEGORIES: OmissionCategory[] = [
  { key: 'number', label: '号码', values: Array.from({ length: 49 }, (_, i) => pad2(i + 1)), valueOf: (d) => pad2(d.num) },
  { key: 'zodiac', label: '生肖', values: INSIGHT_ZODIACS, valueOf: (d) => d.zodiac },
  { key: 'color', label: '波色', values: ['红', '蓝', '绿'], valueOf: (d) => d.color },
  { key: 'head', label: '头数', values: ['0', '1', '2', '3', '4'], valueOf: (d) => String(Math.floor(d.num / 10)), unit: '头' },
  { key: 'tail', label: '尾数', values: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], valueOf: (d) => String(d.num % 10), unit: '尾' },
  { key: 'wuxing', label: '五行', values: INSIGHT_WUXINGS, valueOf: (d) => d.wuxing ?? '' },
  { key: 'size', label: '大小', values: ['小', '大'], valueOf: (d) => (d.num <= 24 ? '小' : '大') },
  { key: 'parity', label: '单双', values: ['单', '双'], valueOf: (d) => (d.num % 2 ? '单' : '双') },
];

export type InsightRuleGroup = 'omission' | 'streak' | 'consensus' | 'turning' | 'compound' | 'calendar' | 'backtest' | 'contrarian' | 'pattern';
export type InsightRule = {
  key: string;
  group: InsightRuleGroup;
  category: string | null;
  label: string;
  threshold: number;
  enabled: boolean;
  sortOrder: number;
};

// 灵敏度档位：只控制 watch/high 的分级系数；命中阈值本身在 conf_insight_rule。
// standard 与历史行为逐位一致（迁移 SQL 未执行时的默认档）。
export type InsightSensitivity = 'low' | 'standard' | 'high';
export const DEFAULT_SENSITIVITY: InsightSensitivity = 'standard';

export const SENSITIVITY_PRESETS: Record<InsightSensitivity, {
  label: string;
  hint: string;
  omission: { watchThresholdRatio: number; watchRatioToAvg: number; watchPercentile: number; highRatioToAvg: number; highPercentile: number };
  streak: { watchHitRatio: number; watchMissOffset: number; highHitMultiple: number; highMissMultiple: number };
}> = {
  low: {
    label: '严格',
    hint: '只看极端：关注 ≥60% 阈值，强提醒需 3.0 倍平均或 99% 分位',
    omission: { watchThresholdRatio: 0.6, watchRatioToAvg: 2.2, watchPercentile: 0.95, highRatioToAvg: 3.0, highPercentile: 0.99 },
    streak: { watchHitRatio: 0.7, watchMissOffset: 1, highHitMultiple: 1.8, highMissMultiple: 2.5 },
  },
  standard: {
    label: '标准',
    hint: '默认口径：关注 ≥75% 阈值，强提醒需 2.5 倍平均或 98% 分位',
    omission: { watchThresholdRatio: 0.75, watchRatioToAvg: 1.8, watchPercentile: 0.9, highRatioToAvg: 2.5, highPercentile: 0.98 },
    streak: { watchHitRatio: 0.8, watchMissOffset: 1, highHitMultiple: 1.5, highMissMultiple: 2 },
  },
  high: {
    label: '敏锐',
    hint: '早预警：关注 ≥90% 阈值，强提醒需 2.0 倍平均或 95% 分位',
    omission: { watchThresholdRatio: 0.9, watchRatioToAvg: 1.5, watchPercentile: 0.85, highRatioToAvg: 2.0, highPercentile: 0.95 },
    streak: { watchHitRatio: 0.9, watchMissOffset: 1, highHitMultiple: 1.2, highMissMultiple: 1.5 },
  },
};

export function normalizeSensitivity(v: unknown): InsightSensitivity {
  return v === 'low' || v === 'high' ? v : DEFAULT_SENSITIVITY;
}

// 迁移表未执行时的兜底规则；默认阈值：遗漏 30 期，平台 25 连中 / 4 连断
export const DEFAULT_INSIGHT_RULES: InsightRule[] = [
  { key: 'omission.number', group: 'omission', category: 'number', label: '号码遗漏', threshold: 30, enabled: true, sortOrder: 10 },
  { key: 'omission.zodiac', group: 'omission', category: 'zodiac', label: '生肖遗漏', threshold: 30, enabled: true, sortOrder: 20 },
  { key: 'omission.color', group: 'omission', category: 'color', label: '波色遗漏', threshold: 30, enabled: true, sortOrder: 30 },
  { key: 'omission.head', group: 'omission', category: 'head', label: '头数遗漏', threshold: 30, enabled: true, sortOrder: 40 },
  { key: 'omission.tail', group: 'omission', category: 'tail', label: '尾数遗漏', threshold: 30, enabled: true, sortOrder: 50 },
  { key: 'omission.wuxing', group: 'omission', category: 'wuxing', label: '五行遗漏', threshold: 30, enabled: true, sortOrder: 60 },
  { key: 'omission.size', group: 'omission', category: 'size', label: '大小遗漏', threshold: 30, enabled: true, sortOrder: 70 },
  { key: 'omission.parity', group: 'omission', category: 'parity', label: '单双遗漏', threshold: 30, enabled: true, sortOrder: 80 },
  { key: 'streak.hit', group: 'streak', category: null, label: '平台连中', threshold: 25, enabled: true, sortOrder: 90 },
  { key: 'streak.miss', group: 'streak', category: null, label: '平台连断', threshold: 4, enabled: true, sortOrder: 100 },
  { key: 'consensus.hot', group: 'consensus', category: 'hot', label: '共识极热·被荐占比(%)', threshold: 88, enabled: true, sortOrder: 110 },
  { key: 'consensus.cold', group: 'consensus', category: 'cold', label: '共识极冷·被荐占比(%)', threshold: 60, enabled: true, sortOrder: 120 },
  { key: 'turning.deviation', group: 'turning', category: 'winrate', label: '胜率火热·正偏离(百分点)', threshold: 20, enabled: true, sortOrder: 140 },
  { key: 'turning.deviation.cliff', group: 'turning', category: 'cliff', label: '胜率断崖·负偏离(百分点)', threshold: 20, enabled: true, sortOrder: 145 },
  { key: 'compound.omission', group: 'compound', category: 'compound', label: '复合遗漏·二元组合(期)', threshold: 30, enabled: true, sortOrder: 150 },
  { key: 'calendar.position', group: 'calendar', category: 'position', label: '位置遗漏·正码/特码位(期)', threshold: 15, enabled: true, sortOrder: 160 },
  { key: 'backtest.stoploss', group: 'backtest', category: 'stoploss', label: '倍投熔断·占本金(%)', threshold: 20, enabled: true, sortOrder: 170 },
];

export type SignalLevel = 'high' | 'medium' | 'watch' | 'none';
export type SignalStatus = 'hit' | 'watch' | 'none';

export type OmissionSignal = {
  key: string;
  category: string;
  categoryLabel: string;
  value: string;
  displayValue: string;
  current: number;
  average: number | null;
  max: number;
  ratio: number | null;
  percentile: number;
  sample: number;
  monthCount: number;
  lastDate: string | null;
  lastIssue: string | null;
  never: boolean;
  threshold: number;
  status: SignalStatus;
  level: SignalLevel;
  score: number;
  zodiac: string | null;
  color: string | null;
  relatedNumbers: string[];
  numberCount: number;
  relation: string;
};

type Occurrence = { index: number; date: string; issue: string };

function occurrenceStats(seq: string[], value: string, draws: InsightDraw[]) {
  const occ: Occurrence[] = [];
  seq.forEach((v, i) => {
    if (v === value) occ.push({ index: i, date: draws[i].date, issue: draws[i].issue });
  });
  return occ;
}

// 遗漏：当前遗漏 / 平均间隔 / 最大遗漏 / 历史分位 / 本月次数
export function buildOmissionSignals(draws: InsightDraw[], month: string, rules: InsightRule[], numberMap?: NumberMeta[], sensitivity: InsightSensitivity = DEFAULT_SENSITIVITY): OmissionSignal[] {
  const n = draws.length;
  if (!n) return [];
  const ruleByCategory = new Map(
    rules.filter((r) => r.group === 'omission' && r.enabled && r.category).map((r) => [r.category as string, r]),
  );
  const out: OmissionSignal[] = [];
  const lunarYear = draws[n - 1].lunarYear;
  const map = numberMap?.length === 49 ? numberMap : numberMapOf(lunarYear);
  const byNumber = new Map(map.map((x) => [x.label, x]));
  const byZodiac = new Map<string, NumberMeta[]>();
  const byColor = new Map<string, NumberMeta[]>();
  for (const x of map) {
    const z = byZodiac.get(x.zodiac) ?? [];
    z.push(x);
    byZodiac.set(x.zodiac, z);
    const c = byColor.get(x.color) ?? [];
    c.push(x);
    byColor.set(x.color, c);
  }

  for (const category of OMISSION_CATEGORIES) {
    const rule = ruleByCategory.get(category.key);
    if (!rule) continue;
    const seq = draws.map(category.valueOf);
    for (const value of category.values) {
      const occ = occurrenceStats(seq, value, draws);
      const last = occ[occ.length - 1];
      const current = last ? n - 1 - last.index : n;

      // 平均遗漏：只统计“两次出现之间”的完整间隔；包含开头/当前会导致平均值被样本边界放大
      const gaps: number[] = [];
      for (let i = 1; i < occ.length; i++) gaps.push(occ[i].index - occ[i - 1].index - 1);
      const average = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;

      // 最大遗漏与分位：开头、每次间隔、当前正在进行的遗漏都算一次遗漏
      const runs: number[] = [];
      let prev = -1;
      for (const o of occ) { runs.push(o.index - prev - 1); prev = o.index; }
      runs.push(n - 1 - prev);
      const max = Math.max(...runs);
      const percentile = runs.length ? runs.filter((x) => x <= current).length / runs.length : 0;
      const ratio = average && average > 0 ? current / average : null;

      const preset = SENSITIVITY_PRESETS[sensitivity].omission;
      const hit = current >= rule.threshold;
      const watch = !hit && (
        current >= Math.ceil(rule.threshold * preset.watchThresholdRatio)
        || (ratio != null && ratio >= preset.watchRatioToAvg)
        || percentile >= preset.watchPercentile
      );
      const level: SignalLevel = hit
        ? ((ratio != null && ratio >= preset.highRatioToAvg) || percentile >= preset.highPercentile ? 'high' : 'medium')
        : watch ? 'watch' : 'none';
      const score = (level === 'high' ? 1000 : level === 'medium' ? 700 : level === 'watch' ? 400 : 0)
        + Math.min(200, current) + (ratio ?? 0) * 20 + percentile * 30;

      const monthCount = occ.filter((o) => o.date.startsWith(month)).length;
      // 号码 ↔ 波色 ↔ 生肖：按最新一期所在农历年计算；当年生肖有 5 个号码，其余 4 个
      let relatedNumbers: string[] = [];
      let zodiac: string | null = null;
      let color: string | null = null;
      if (category.key === 'number') {
        const meta = byNumber.get(value);
        zodiac = meta?.zodiac ?? null;
        color = meta?.color ?? null;
        relatedNumbers = [value];
      } else if (category.key === 'zodiac') {
        relatedNumbers = (byZodiac.get(value) ?? []).map((x) => x.label);
      } else if (category.key === 'color') {
        relatedNumbers = (byColor.get(value) ?? []).map((x) => x.label);
        color = value;
      } else if (category.key === 'head') {
        relatedNumbers = map.filter((x) => String(Math.floor(x.number / 10)) === value).map((x) => x.label);
      } else if (category.key === 'tail') {
        relatedNumbers = map.filter((x) => String(x.number % 10) === value).map((x) => x.label);
      }
      const relation = category.key === 'number'
        ? `${zodiac ?? '—'} · ${color ?? '—'}波`
        : relatedNumbers.length
          ? `${relatedNumbers.length} 个号码`
          : '—';

      out.push({
        key: `omission:${category.key}:${value}`,
        category: category.key,
        categoryLabel: category.label,
        value,
        displayValue: category.unit ? `${value}${category.unit}` : category.key === 'number' ? value : value,
        current,
        average: average == null ? null : Math.round(average * 10) / 10,
        max,
        ratio: ratio == null ? null : Math.round(ratio * 100) / 100,
        percentile: Math.round(percentile * 1000) / 10,
        sample: n,
        monthCount,
        lastDate: last?.date ?? null,
        lastIssue: last?.issue ?? null,
        never: occ.length === 0,
        threshold: rule.threshold,
        status: hit ? 'hit' : watch ? 'watch' : 'none',
        level,
        score: Math.round(score * 10) / 10,
        zodiac,
        color,
        relatedNumbers,
        numberCount: relatedNumbers.length,
        relation,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score || b.current - a.current || a.key.localeCompare(b.key));
}

export type PredictionRow = {
  pid: number;
  type: string;
  platform: string;
  channel: string;
  date: string;
  hit: boolean;
  content?: string | null; // 占位内容（不确定）在连中里中断、在连断里忽略
  pending?: boolean;       // 真实预测但未结算：跳过
};

export type StreakSignal = {
  id: number;
  type: string;
  platform: string;
  channel: string;
  current: number;
  currentHit: boolean | null;
  averageHit: number | null;
  averageMiss: number | null;
  maxHit: number;
  maxMiss: number;
  maxHitDate: string | null;
  maxMissDate: string | null;
  hitRate: number;
  sample: number;
  lastDate: string;
  url?: string | null;
  active: boolean;
  thresholdHit: number;
  thresholdMiss: number;
  status: SignalStatus;
  level: SignalLevel;
  score: number;
};

// predict_type（中文）→ 阈值存储键（streak.type.*）里的短码。
// 早期直接拼中文（streak.type.9肖）匹配不到 streak.type.9x，导致按类型阈值一直走全局兜底。
const STREAK_TYPE_KEYS: Record<string, string> = {
  '9肖': '9x', '8肖': '8x', '7肖': '7x', '6肖': '6x', '5肖': '5x', '4肖': '4x', '3肖': '3x', '2肖': '2x',
  '大小': 'size', '单双': 'parity', '波色': 'color', '家野': 'jiaye',
};

// 平台连势：按平台（platform_id）汇总已结算记录；当前连势以最新一条记录为准
export function buildStreakSignals(rows: PredictionRow[], latestDate: string, rules: InsightRule[], sensitivity: InsightSensitivity = DEFAULT_SENSITIVITY, opts?: { replay?: boolean }): StreakSignal[] {
  const hitRule = rules.find((r) => r.key === 'streak.hit');
  const missRule = rules.find((r) => r.key === 'streak.miss');
  const typeOf = (t: string, miss: boolean) => {
    const suffix = miss ? '.miss' : '';
    const key = STREAK_TYPE_KEYS[t];
    // 兼容两种历史键：streak.type.9x（现行）和 streak.type.9肖（早期手工 SQL）
    return rules.find((r) => r.key === `streak.type.${key ?? t}${suffix}`)
      ?? rules.find((r) => r.key === `streak.type.${t}${suffix}`);
  };
  const byPlatform = new Map<number, PredictionRow[]>();
  for (const r of rows) {
    const arr = byPlatform.get(r.pid) ?? [];
    arr.push(r);
    byPlatform.set(r.pid, arr);
  }

  const out: StreakSignal[] = [];
  for (const [pid, list] of byPlatform) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const n = list.length;
    if (!n) continue;
    const stats = computeStreakStats(list.map((r) => ({
      hit: r.hit,
      placeholder: isPlaceholderContent(r.content),
      pending: !!r.pending,
    })));
    // 只有占位/未结算的渠道没有有效连势，不进入列表
    if (!stats.valid) continue;
    // 当前状态/阈值仍以最后一条「真实已结算」记录为准；占位和待开奖不参与 active 判断
    let last = list[n - 1];
    for (let i = n - 1; i >= 0; i--) {
      const r = list[i];
      if (r.pending || isPlaceholderContent(r.content)) continue;
      last = r;
      break;
    }
    const current = stats.current;
    const currentHit = stats.currentStatus === 'hit';
    const maxHitDate = stats.maxHitEndIndex >= 0 ? list[stats.maxHitEndIndex]?.date ?? null : null;
    const maxMissDate = stats.maxMissEndIndex >= 0 ? list[stats.maxMissEndIndex]?.date ?? null : null;
    // 历史回放（until）：该渠道最后一条预测 ≤ 所选日期即视为当日有效状态；
    // 实时视图仍要求最近记录日期 = 最新开奖日，避免展示已停更渠道。
    const active = opts?.replay ? true : last.date === latestDate;
    const preset = SENSITIVITY_PRESETS[sensitivity].streak;
    // 按预测类型区分阈值：4肖命中率高、连断更长，不能和 9肖共用一套
    const hitTypeRule = typeOf(last.type, false);
    const missTypeRule = typeOf(last.type, true);
    const thresholdHit = hitTypeRule?.enabled
      ? hitTypeRule.threshold
      : hitRule?.enabled ? hitRule.threshold : Number.MAX_SAFE_INTEGER;
    const thresholdMiss = missTypeRule?.enabled
      ? missTypeRule.threshold
      : missRule?.enabled ? missRule.threshold : Number.MAX_SAFE_INTEGER;
    const hitSignal = active && currentHit && current >= thresholdHit;
    const missSignal = active && !currentHit && current >= thresholdMiss;
    const watch = active && !hitSignal && !missSignal && (
      (currentHit && current >= Math.ceil(thresholdHit * preset.watchHitRatio))
      || (!currentHit && current >= Math.max(1, thresholdMiss - preset.watchMissOffset))
    );
    const level: SignalLevel = hitSignal || missSignal
      ? ((hitSignal && (current >= thresholdHit * preset.highHitMultiple || current === stats.maxHit))
        || (missSignal && (current >= thresholdMiss * preset.highMissMultiple || current === stats.maxMiss)) ? 'high' : 'medium')
      : watch ? 'watch' : 'none';
    const score = (level === 'high' ? 1000 : level === 'medium' ? 700 : level === 'watch' ? 400 : 0)
      + Math.min(200, current) + (stats.hits / stats.valid) * 50;

    out.push({
      id: pid,
      type: last.type,
      platform: last.platform,
      channel: last.channel,
      current,
      currentHit,
      averageHit: stats.averageHit,
      averageMiss: stats.averageMiss,
      maxHit: stats.maxHit,
      maxMiss: stats.maxMiss,
      maxHitDate,
      maxMissDate,
      hitRate: stats.hits / stats.valid,
      sample: stats.valid,
      lastDate: last.date,
      active,
      thresholdHit,
      thresholdMiss,
      status: hitSignal || missSignal ? 'hit' : watch ? 'watch' : 'none',
      level,
      score: Math.round(score * 10) / 10,
    });
  }
  return out.sort((a, b) => b.score - a.score || b.current - a.current || a.platform.localeCompare(b.platform));
}
