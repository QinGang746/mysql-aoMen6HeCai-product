// 数据雷达二期 · 复合遗漏：生肖×波色/大小/单双 二元组合遗漏扫描
// 关键口径：生肖↔号码映射随农历年变化（某生肖当年可能全是单/双或无某波色），
//   1) 组合只在“结构上可能出现”（当年号码映射含该组合号码）时才统计；
//   2) 遗漏序列限定在最新农历年内（跨年映射变化，组合定义实质不同，重新计数）；
//   3) 与一期 omission 相同：平均只统计两次出现之间的完整间隔，分位含当前进行段。
import { type InsightRule, type InsightSensitivity } from '../insights';
import type { NumberMeta } from '../lotteryMap';
import { levelAbove, smartScore, type GradeBounds, type SmartLevel, type SmartStatus } from './signal';

export type CompoundDraw = { date: string; issue: string; num: number; zodiac: string; color: string; lunarYear: number };

type Combo = { key: string; label: string; match: (m: NumberMeta, v1: string, v2: string) => boolean; valueOf: (d: CompoundDraw) => string };

const ZODIACS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
const COLORS = ['红', '蓝', '绿'];

const COMBOS: Combo[] = [
  {
    key: 'zodiac-color', label: '生肖×波色',
    match: (m, z, c) => m.zodiac === z && m.color === c,
    valueOf: (d) => `${d.zodiac}${d.color}`,
  },
  {
    key: 'zodiac-size', label: '生肖×大小',
    match: (m, z, s) => m.zodiac === z && (m.number <= 24 ? '小' : '大') === s,
    valueOf: (d) => `${d.zodiac}${d.num <= 24 ? '小' : '大'}`,
  },
  {
    key: 'zodiac-parity', label: '生肖×单双',
    match: (m, z, p) => m.zodiac === z && (m.number % 2 ? '单' : '双') === p,
    valueOf: (d) => `${d.zodiac}${d.num % 2 ? '单' : '双'}`,
  },
];

const SECOND_VALUES: Record<string, string[]> = {
  'zodiac-color': COLORS,
  'zodiac-size': ['小', '大'],
  'zodiac-parity': ['单', '双'],
};

export type CompoundRow = {
  key: string;
  combo: string;
  comboLabel: string;
  value: string;
  current: number;
  average: number | null;
  max: number;
  percentile: number;
  sample: number;        // 年内样本期数
  monthCount: number;
  lastDate: string | null;
  lastIssue: string | null;
  never: boolean;        // 年内从未出现
  numberCount: number;   // 当年该组合可用号码数
  numbers: string[];     // 当年该组合的具体号码（label，如 '04'），按号码对照表配色展示
  level: SmartLevel;
  status: SmartStatus;
  score: number;
  threshold: number;
};

export function buildCompound(
  draws: CompoundDraw[],
  month: string,
  rules: InsightRule[],
  sensitivity: InsightSensitivity,
  numberMap?: NumberMeta[],
  bounds?: GradeBounds,
): CompoundRow[] {
  const rule = rules.find((r) => r.key === 'compound.omission');
  if (!rule?.enabled) return [];
  const n = draws.length;
  if (!n) return [];
  const latestYear = draws[n - 1].lunarYear;
  const yearDraws = draws.filter((d) => d.lunarYear === latestYear);
  const y = yearDraws.length;
  if (!y) return [];
  const map = numberMap?.length === 49 ? numberMap : undefined;

  const out: CompoundRow[] = [];
  for (const combo of COMBOS) {
    const seq = yearDraws.map(combo.valueOf);
    for (const z of ZODIACS) {
      for (const v2 of SECOND_VALUES[combo.key]) {
        // 当年结构可能性：映射内不存在该组合的号码 → 不统计（如当年该生肖全为单）
        const matched = map ? map.filter((m) => combo.match(m, z, v2)) : [];
        const numberCount = matched.length;
        if (map && numberCount <= 0) continue;
        const value = `${z}${v2}`;
        const occ: number[] = [];
        seq.forEach((v, i) => { if (v === value) occ.push(i); });
        const last = occ[occ.length - 1];
        const current = last == null ? y : y - 1 - last;
        const gaps: number[] = [];
        for (let i = 1; i < occ.length; i++) gaps.push(occ[i] - occ[i - 1] - 1);
        const average = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
        const runs: number[] = [];
        let prev = -1;
        for (const o of occ) { runs.push(o - prev - 1); prev = o; }
        runs.push(y - 1 - prev);
        const max = Math.max(...runs);
        const percentile = runs.length ? runs.filter((x) => x <= current).length / runs.length : 0;
        const g = levelAbove(current, rule.threshold, sensitivity, bounds);
        out.push({
          key: `compound:${combo.key}:${value}`,
          combo: combo.key,
          comboLabel: combo.label,
          value: `${z} · ${v2}`,
          current,
          average: average == null ? null : Math.round(average * 10) / 10,
          max,
          percentile: Math.round(percentile * 1000) / 10,
          sample: y,
          monthCount: occ.filter((i) => yearDraws[i].date.startsWith(month)).length,
          lastDate: last == null ? null : yearDraws[last].date,
          lastIssue: last == null ? null : yearDraws[last].issue,
          never: occ.length === 0,
          numberCount,
          numbers: matched.map((m) => m.label),
          level: g.level,
          status: g.status,
          score: smartScore(g.level, current, rule.threshold),
          threshold: rule.threshold,
        });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score || b.current - a.current || a.key.localeCompare(b.key));
}
