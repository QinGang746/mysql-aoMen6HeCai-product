// 数据雷达二期：新模块共享的信号分级与通用类型
// 灵敏度口径（用户定义版）：
//   阈值 = 触发临界点 —— 达阈值即「提醒(medium)」，恒定不受灵敏度影响；
//   灵敏度 = 只决定 watch（关注起点）与 high（强提醒门槛）两档边界：
//     严格：关注 90% 阈值 · 强提醒 130% 阈值（必须显著超阈值才算强）
//     标准：关注 75% 阈值 · 强提醒 110% 阈值（默认）
//     敏锐：关注 50% 阈值 · 强提醒 100% 阈值（达阈值即强提醒）
//   边界可由超管在阈值设置中自定义（conf_system_setting.insight_grade_bounds）。
//   一期（遗漏/连势）沿用 lib/insights.ts 的 SENSITIVITY_PRESETS。
import type { InsightSensitivity } from '../insights';

export type SmartLevel = 'high' | 'medium' | 'watch' | 'none';
export type SmartStatus = 'hit' | 'watch' | 'none';

export type SmartSignal = {
  key: string;
  level: SmartLevel;
  status: SmartStatus;
  score: number;
  threshold: number;
};

// 自定义档位边界（百分点；watch/high 为相对阈值的百分比，如 110 = 110% 阈值）
export type GradeBounds = Record<InsightSensitivity, { watch: number; high: number }>;

export const DEFAULT_GRADE_BOUNDS: GradeBounds = {
  low: { watch: 90, high: 130 },
  standard: { watch: 75, high: 110 },
  high: { watch: 50, high: 100 },
};

export const GRADE_PRESET_LABELS: Record<InsightSensitivity, string> = {
  low: '严格：关注 90% 阈值 · 提醒 100% · 强提醒 130% 阈值',
  standard: '标准：关注 75% 阈值 · 提醒 100% · 强提醒 110% 阈值',
  high: '敏锐：关注 50% 阈值 · 提醒 100% · 强提醒 达阈值即强',
};

// 解析 conf_system_setting 的自定义边界 JSON；非法/缺失回退默认
export function parseGradeBounds(raw: string | null | undefined): GradeBounds {
  if (!raw) return DEFAULT_GRADE_BOUNDS;
  try {
    const obj = JSON.parse(raw) as Record<string, { watch?: unknown; high?: unknown }>;
    const pick = (key: InsightSensitivity) => {
      const v = obj[key];
      const watch = Number(v?.watch);
      const high = Number(v?.high);
      if (!Number.isFinite(watch) || !Number.isFinite(high)) return DEFAULT_GRADE_BOUNDS[key];
      if (watch < 0 || watch > 200 || high < 10 || high > 500) return DEFAULT_GRADE_BOUNDS[key];
      return { watch, high };
    };
    return { low: pick('low'), standard: pick('standard'), high: pick('high') };
  } catch {
    return DEFAULT_GRADE_BOUNDS;
  }
}

// 正比指标：值越大信号越强（共识占比 / 复合遗漏期数 / 胜率偏离 / 位置遗漏）
// medium：值 ≥ 阈值（阈值原值，恒定）；high：值 ≥ 阈值×high%；watch：值 ≥ 阈值×watch%
// watchGap 为绝对间距（高基线指标如共识占比传绝对值，避免 watch 区扫进基线）
export function levelAbove(value: number, threshold: number, sensitivity: InsightSensitivity, bounds?: GradeBounds, watchGap?: number): { level: SmartLevel; status: SmartStatus } {
  const b = (bounds ?? DEFAULT_GRADE_BOUNDS)[sensitivity];
  if (value >= threshold * (b.high / 100)) return { level: 'high', status: 'hit' };
  if (value >= threshold) return { level: 'medium', status: 'hit' };
  if (value >= (watchGap != null ? threshold - watchGap : threshold * (b.watch / 100))) return { level: 'watch', status: 'watch' };
  return { level: 'none', status: 'none' };
}

// 反比指标：值越小信号越强（如极冷共识占比：value ≤ 阈值 触发）
// medium：值 ≤ 阈值；high：值 ≤ 阈值×(2 − high%)，正反比对称（严格 130% → 冷到 70% 阈值才算强；
//   敏锐 100% → 达阈值即强）；watch：距阈值不超过 watchGap（默认按 watch% 对称映射为阈值的 (100−watch)%）
export function levelBelow(value: number, threshold: number, sensitivity: InsightSensitivity, bounds?: GradeBounds, watchGap?: number): { level: SmartLevel; status: SmartStatus } {
  const b = (bounds ?? DEFAULT_GRADE_BOUNDS)[sensitivity];
  if (value <= threshold * (2 - b.high / 100)) return { level: 'high', status: 'hit' };
  if (value <= threshold) return { level: 'medium', status: 'hit' };
  if (value <= threshold + (watchGap ?? threshold * (100 - b.watch) / 100)) return { level: 'watch', status: 'watch' };
  return { level: 'none', status: 'none' };
}

// 评分：与一期同款基础分 + 相对阈值强度，保证总览混排时可比较
export function smartScore(level: SmartLevel, strength: number, threshold: number): number {
  const base = level === 'high' ? 1000 : level === 'medium' ? 700 : level === 'watch' ? 400 : 0;
  return Math.round((base + Math.min(200, (strength / Math.max(1, threshold)) * 100)) * 10) / 10;
}

export function pctStr(x: number | null, digits = 1): string {
  return x == null ? '—' : `${(x * 100).toFixed(digits)}%`;
}
