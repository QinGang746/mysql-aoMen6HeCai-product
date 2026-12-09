// 数据雷达二期 · 平台拐点：滑动胜率衰减与“断崖/火热”预警
// 口径：9肖 已结算记录，按渠道（platform_id）聚合；长期胜率 vs 近10/20/30期滑动胜率。
// 偏离 = 近10期胜率 - 全历史胜率（百分点）；断崖（负偏离）/ 火热（正偏离）。
import type { InsightRule, InsightSensitivity } from '../insights';
import { levelAbove, smartScore, type GradeBounds, type SmartLevel, type SmartStatus } from './signal';

export type TurningPred = { date: string; pid: number; platform: string; channel: string; type?: string; hit: boolean };

export type TurningRow = {
  pid: number;
  platform: string;
  channel: string;
  type: string;
  sample: number;
  longRate: number;
  rate10: number;
  rate20: number;
  rate30: number;
  deviation: number;      // (rate10 - longRate) × 100，百分点
  trend: 'cliff' | 'rising' | 'stable';
  level: SmartLevel;
  status: SmartStatus;
  score: number;
  threshold: number;
  lastDate: string;
  url?: string | null;
};

const MIN_SAMPLE = 30;

function rateOf(list: TurningPred[]): number {
  return list.length ? list.filter((r) => r.hit).length / list.length : 0;
}

export function buildTurning(preds: TurningPred[], rules: InsightRule[], sensitivity: InsightSensitivity, bounds?: GradeBounds): TurningRow[] {
  // 正偏离（火热）与负偏离（断崖）分规则取阈值；断崖规则缺失时回退火热规则（兼容旧迁移）
  const upRule = rules.find((r) => r.key === 'turning.deviation');
  const cliffRule = rules.find((r) => r.key === 'turning.deviation.cliff') ?? upRule;
  if (!upRule?.enabled && !cliffRule?.enabled) return [];
  const byPid = new Map<number, TurningPred[]>();
  for (const p of preds) {
    const arr = byPid.get(p.pid) ?? [];
    arr.push(p);
    byPid.set(p.pid, arr);
  }
  const out: TurningRow[] = [];
  for (const [pid, list0] of byPid) {
    const list = [...list0].sort((a, b) => a.date.localeCompare(b.date));
    const n = list.length;
    if (n < MIN_SAMPLE) continue; // 长期基准不足 30 期不评估
    const longRate = rateOf(list);
    const rate10 = rateOf(list.slice(-10));
    const rate20 = rateOf(list.slice(-20));
    const rate30 = rateOf(list.slice(-30));
    const deviation = (rate10 - longRate) * 100;
    const isCliff = deviation < 0;
    const rule = (isCliff ? cliffRule : upRule) ?? upRule!;
    const g = rule.enabled
      ? levelAbove(Math.abs(deviation), rule.threshold, sensitivity, bounds)
      : { level: 'none' as SmartLevel, status: 'none' as SmartStatus };
    const trend: 'cliff' | 'rising' | 'stable' = isCliff ? 'cliff' : 'rising';
    out.push({
      pid,
      platform: list[n - 1].platform,
      channel: list[n - 1].channel,
      type: list[n - 1].type ?? '9肖',
      sample: n,
      longRate, rate10, rate20, rate30, deviation,
      trend: g.level === 'none' ? 'stable' : trend,
      level: g.level,
      status: g.status,
      score: smartScore(g.level, Math.abs(deviation), rule.threshold),
      threshold: rule.threshold,
      lastDate: list[n - 1].date,
    });
  }
  return out.sort((a, b) => b.score - a.score || Math.abs(b.deviation) - Math.abs(a.deviation));
}
