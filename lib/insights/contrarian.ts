// 预测决策 · 反向明灯榜：找出命中率「显著低于本类型基线」的渠道（反着买 = 明灯）
// 基线口径：用各 predict_type 的全局经验命中率（总命中/总结算）做参照，
//   避开「杀/跟随」理论语义歧义——低于本类型平均即偏暗，Wilson 上界仍低于基线 = 显著明灯。
// 显著性：95% Wilson 区间；样本 <30 不下强结论（仅 watch）。
import { wilson, MIN_RELIABLE_SAMPLE } from '../stats';
import type { SmartLevel } from './signal';

export type ContrarianPred = { pid: number; platform: string; channel: string; type: string; hit: boolean };

export type ContrarianRow = {
  pid: number; platform: string; channel: string; type: string;
  n: number; hits: number; rate: number;
  baseline: number;                 // 本类型经验基线
  ciLo: number; ciHi: number;       // 95% Wilson 区间
  deviation: number;                // (rate - baseline) × 100，百分点（负=偏暗）
  lamp: boolean;                    // 显著明灯（n≥30 且 ciHi < baseline）
  level: SmartLevel;
  url?: string | null;
};

export type ContrarianResult = {
  rows: ContrarianRow[];
  types: { type: string; baseline: number; n: number }[];
};

// 预聚合行（SQL GROUP BY 结果）：避免把 5 万行明细拉到 JS
export type ContrarianAgg = { pid: number; platform: string; channel: string; type: string; n: number; hits: number };

function buildFromAgg(list: ContrarianAgg[], minN: number): ContrarianResult {
  const byType = new Map<string, { hits: number; n: number }>();
  for (const c of list) {
    const t = byType.get(c.type) ?? { hits: 0, n: 0 };
    t.n += Number(c.n); t.hits += Number(c.hits);
    byType.set(c.type, t);
  }
  const types = [...byType.entries()]
    .map(([type, v]) => ({ type, baseline: v.n ? v.hits / v.n : 0, n: v.n }))
    .sort((a, b) => b.n - a.n);
  const baselineOf = new Map(types.map((t) => [t.type, t.baseline]));

  const rows: ContrarianRow[] = [];
  for (const c of list) {
    const n = Number(c.n), hits = Number(c.hits);
    const baseline = baselineOf.get(c.type) ?? 0;
    const rate = n ? hits / n : 0;
    const ci = wilson(hits, n) ?? { lo: 0, hi: 1 };
    const enough = n >= minN;
    const lamp = enough && ci.hi < baseline;
    let level: SmartLevel = 'none';
    if (lamp) level = 'high';
    else if (enough && rate < baseline) level = 'medium';
    else if (!enough && rate < baseline) level = 'watch';
    rows.push({
      pid: c.pid, platform: c.platform, channel: c.channel, type: c.type,
      n, hits, rate, baseline,
      ciLo: ci.lo, ciHi: ci.hi,
      deviation: Math.round((rate - baseline) * 10000) / 100,
      lamp, level,
    });
  }
  // 明灯优先，其次偏暗程度（deviation 越负越靠前）
  rows.sort((a, b) => Number(b.lamp) - Number(a.lamp) || a.deviation - b.deviation);
  return { rows, types };
}

// 直接用 SQL 预聚合结果构建（推荐：接口层 GROUP BY 后传入）
export function buildContrarianAgg(list: ContrarianAgg[], opts?: { minN?: number }): ContrarianResult {
  const minN = opts?.minN && opts.minN > 0 ? opts.minN : MIN_RELIABLE_SAMPLE;
  return buildFromAgg(list, minN);
}

export function buildContrarian(preds: ContrarianPred[], opts?: { minN?: number }): ContrarianResult {
  const minN = opts?.minN && opts.minN > 0 ? opts.minN : MIN_RELIABLE_SAMPLE;
  const byChan = new Map<number, ContrarianAgg>();
  for (const p of preds) {
    const c = byChan.get(p.pid) ?? { pid: p.pid, platform: p.platform, channel: p.channel, type: p.type, n: 0, hits: 0 };
    c.n++; if (p.hit) c.hits++;
    byChan.set(p.pid, c);
  }
  return buildFromAgg([...byChan.values()], minN);
}