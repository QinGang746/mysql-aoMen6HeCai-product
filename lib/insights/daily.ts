// 预测决策 · 信号日报：对比「最新一期」与「上一开奖日」的信号总表，输出变化摘要。
// 复用时间回放口径：两个截至日各算一份 SignalRow[]，按 key 对齐做新增/消失/升级/降级。
import type { SignalRow } from './signalsTable';
import type { SmartLevel } from './signal';

const RANK: Record<SmartLevel, number> = { high: 3, medium: 2, watch: 1, none: 0 };

export type DailyDiff = {
  date: string; prevDate: string;
  added: SignalRow[];
  removed: SignalRow[];
  upgraded: { row: SignalRow; from: SmartLevel }[];
  downgraded: { row: SignalRow; from: SmartLevel }[];
  counts: { added: number; removed: number; upgraded: number; downgraded: number; total: number; prevTotal: number };
};

export function buildDailyDiff(today: SignalRow[], prev: SignalRow[], date: string, prevDate: string): DailyDiff {
  const prevMap = new Map(prev.map((r) => [r.key, r]));
  const todayMap = new Map(today.map((r) => [r.key, r]));
  const added = today.filter((r) => !prevMap.has(r.key));
  const removed = prev.filter((r) => !todayMap.has(r.key));
  const upgraded: { row: SignalRow; from: SmartLevel }[] = [];
  const downgraded: { row: SignalRow; from: SmartLevel }[] = [];
  for (const r of today) {
    const p = prevMap.get(r.key);
    if (!p) continue;
    if (RANK[r.level] > RANK[p.level]) upgraded.push({ row: r, from: p.level });
    else if (RANK[r.level] < RANK[p.level]) downgraded.push({ row: r, from: p.level });
  }
  const byScore = (a: SignalRow, b: SignalRow) => b.score - a.score;
  added.sort(byScore); removed.sort(byScore);
  upgraded.sort((a, b) => byScore(a.row, b.row));
  downgraded.sort((a, b) => byScore(a.row, b.row));
  return {
    date, prevDate, added, removed, upgraded, downgraded,
    counts: { added: added.length, removed: removed.length, upgraded: upgraded.length, downgraded: downgraded.length, total: today.length, prevTotal: prev.length },
  };
}