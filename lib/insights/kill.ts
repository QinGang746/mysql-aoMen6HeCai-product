// 预测决策 · 杀肖准确率：按平台统计 2肖/4肖（小 N 生肖类）已结算预测的命中准确率。
// 口径：直接用库里的 hit_result（命中/未命中），不重新判定杀/跟随语义；
//   基线 = 该类型全局经验命中率，准确率高于基线 = 杀得准。Wilson 95% 区间标注可信度。
import { wilson, MIN_RELIABLE_SAMPLE } from '../stats';

export type KillPred = { pid: number; platform: string; channel: string; type: string; hit: boolean };

export type KillRow = {
  platform: string;
  channels: number;                 // 涉及的栏目（pid）数
  types: string[];                  // 含哪些类型（2肖/4肖）
  n: number; hits: number; rate: number;
  baseline: number;                 // 合并类型经验基线（加权）
  ciLo: number; ciHi: number;
  deviation: number;                // (rate - baseline) × 100
  reliable: boolean;                // n ≥ 30
};

export type KillResult = { rows: KillRow[]; total: { n: number; hits: number; baseline: number } };

export const KILL_TYPES = ['2肖', '4肖'];

// 预聚合行（SQL GROUP BY 结果）
export type KillAgg = { pid: number; platform: string; channel: string; type: string; n: number; hits: number };

function buildFromAgg(list: KillAgg[]): KillResult {
  let totalN = 0, totalHits = 0;
  const byPlatform = new Map<string, { pids: Set<number>; types: Set<string>; n: number; hits: number }>();
  for (const p of list) {
    if (!KILL_TYPES.includes(p.type)) continue;
    const n = Number(p.n), hits = Number(p.hits);
    totalN += n; totalHits += hits;
    const g = byPlatform.get(p.platform) ?? { pids: new Set(), types: new Set(), n: 0, hits: 0 };
    g.pids.add(p.pid); g.types.add(p.type); g.n += n; g.hits += hits;
    byPlatform.set(p.platform, g);
  }
  const baseline = totalN ? totalHits / totalN : 0;
  const rows: KillRow[] = [];
  for (const [platform, g] of byPlatform) {
    const rate = g.n ? g.hits / g.n : 0;
    const ci = wilson(g.hits, g.n) ?? { lo: 0, hi: 1 };
    rows.push({
      platform, channels: g.pids.size, types: [...g.types].sort(),
      n: g.n, hits: g.hits, rate, baseline,
      ciLo: ci.lo, ciHi: ci.hi,
      deviation: Math.round((rate - baseline) * 10000) / 100,
      reliable: g.n >= MIN_RELIABLE_SAMPLE,
    });
  }
  rows.sort((a, b) => b.rate - a.rate || b.n - a.n);
  return { rows, total: { n: totalN, hits: totalHits, baseline } };
}

export function buildKillAccuracyAgg(list: KillAgg[]): KillResult {
  return buildFromAgg(list);
}

export function buildKillAccuracy(preds: KillPred[]): KillResult {
  const list: KillAgg[] = preds.map((p) => ({ pid: p.pid, platform: p.platform, channel: p.channel, type: p.type, n: 1, hits: p.hit ? 1 : 0 }));
  return buildFromAgg(list);
}