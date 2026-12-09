// 数据雷达二期 · 生肖共识：全网共识度监控（极热/极冷）
// 口径：仅统计 9肖 预测；每个渠道（platform_id）当日至多一条。
// 共识占比 = 当日推荐某肖的渠道数 / 当日总渠道数，基线 9/12 = 75%。
// 回测口径：当日共识 → 当日特码生肖是否开出（预测产生于开奖前，无前视偏差）。
import { INSIGHT_ZODIACS, type InsightRule, type InsightSensitivity } from '../insights';
import { levelAbove, levelBelow, smartScore, type GradeBounds, type SmartLevel, type SmartStatus } from './signal';

export type ConsensusPred = {
  date: string;
  pid: number;
  platform: string;
  channel: string;
  content: string;
  hit: boolean | null; // null = 待开奖
};

export type ZodiacConsensus = {
  zodiac: string;
  recommend: number;
  total: number;
  ratio: number;          // 0-1
  kind: 'hot' | 'cold' | null;
  level: SmartLevel;
  status: SmartStatus;
  score: number;
  threshold: number;
};

export type ConsensusBucket = {
  label: string;
  samples: number;
  hits: number;
  rate: number; // 开出率
};

export type ConsensusResult = {
  date: string;
  total: number;
  rows: ZodiacConsensus[];
  hotTop: string[];
  coldTop: string[];
  hotBacktest: ConsensusBucket;
  coldBacktest: ConsensusBucket;
};

const ZODIACS = INSIGHT_ZODIACS;

function emptyResult(): ConsensusResult {
  return {
    date: '', total: 0, rows: [], hotTop: [], coldTop: [],
    hotBacktest: { label: '', samples: 0, hits: 0, rate: 0 },
    coldBacktest: { label: '', samples: 0, hits: 0, rate: 0 },
  };
}

function ratioOfDay(preds: ConsensusPred[]): { total: number; rec: Record<string, number> } {
  const rec: Record<string, number> = {};
  for (const z of ZODIACS) rec[z] = 0;
  for (const p of preds) for (const z of ZODIACS) if (p.content.includes(z)) rec[z]++;
  return { total: preds.length, rec };
}

export function buildConsensus(
  preds: ConsensusPred[],
  zodiacOfDate: Record<string, string>, // 开奖日 -> 特码生肖
  rules: InsightRule[],
  sensitivity: InsightSensitivity,
  bounds?: GradeBounds,
): ConsensusResult {
  const hotRule = rules.find((r) => r.key === 'consensus.hot');
  const coldRule = rules.find((r) => r.key === 'consensus.cold');

  const byDate = new Map<string, ConsensusPred[]>();
  for (const p of preds) {
    const arr = byDate.get(p.date) ?? [];
    arr.push(p);
    byDate.set(p.date, arr);
  }
  const dates = [...byDate.keys()].sort();
  if (!dates.length) return emptyResult();
  const latestDate = dates[dates.length - 1];
  const latest = byDate.get(latestDate)!;

  // ── 最新预测日共识榜 ──
  const { total, rec } = ratioOfDay(latest);
  const rows: ZodiacConsensus[] = ZODIACS.map((z) => {
    const recommend = rec[z];
    const ratio = total ? recommend / total : 0;
    const pct = ratio * 100;
    // watch 用 ±5 百分点绝对间距：9肖共识基线为 75%，若按比例缩放 watch 区会把基线整体扫进极热/极冷
    const hot = hotRule?.enabled ? levelAbove(pct, hotRule.threshold, sensitivity, bounds, 5) : { level: 'none' as SmartLevel, status: 'none' as SmartStatus };
    const cold = coldRule?.enabled ? levelBelow(pct, coldRule.threshold, sensitivity, bounds, 5) : { level: 'none' as SmartLevel, status: 'none' as SmartStatus };
    // hot/cold 阈值互斥，取触发的那个
    const useHot = hot.level !== 'none';
    const useCold = cold.level !== 'none';
    const kind: 'hot' | 'cold' | null = useHot ? 'hot' : useCold ? 'cold' : null;
    const g = useHot ? hot : cold;
    const strength = useHot ? pct : (coldRule?.enabled ? Math.max(0, coldRule.threshold - pct) : 0);
    const th = (useHot ? hotRule?.threshold : coldRule?.threshold) ?? 0;
    return {
      zodiac: z, recommend, total, ratio,
      kind, level: g.level, status: g.status,
      score: smartScore(g.level, strength, th),
      threshold: th,
    };
  });
  const ranked = [...rows].sort((a, b) => b.ratio - a.ratio);
  const hotTop = ranked.slice(0, 3).map((r) => r.zodiac);
  const coldTop = ranked.slice(-3).reverse().map((r) => r.zodiac);

  // ── 回测：极热/极冷共识 → 当日开出率（仅统计有开奖结果的预测日）──
  let hotSamples = 0, hotHits = 0, coldSamples = 0, coldHits = 0;
  const hotPct = hotRule?.threshold ?? 88;
  const coldPct = coldRule?.threshold ?? 60;
  for (const d of dates) {
    const zod = zodiacOfDate[d];
    if (!zod) continue; // 当日未开奖（含待开奖的最新日）不参与回测
    const day = byDate.get(d)!;
    if (!day.length) continue;
    const { total: t, rec: r } = ratioOfDay(day);
    for (const z of ZODIACS) {
      const ratio = r[z] / t;
      const opened = zod === z;
      if (ratio * 100 >= hotPct) { hotSamples++; if (opened) hotHits++; }
      if (ratio * 100 <= coldPct) { coldSamples++; if (opened) coldHits++; }
    }
  }

  return {
    date: latestDate,
    total,
    rows: ranked, // 按共识占比降序
    hotTop,
    coldTop,
    hotBacktest: { label: `被荐 ≥${hotPct}%`, samples: hotSamples, hits: hotHits, rate: hotSamples ? hotHits / hotSamples : 0 },
    coldBacktest: { label: `被荐 ≤${coldPct}%`, samples: coldSamples, hits: coldHits, rate: coldSamples ? coldHits / coldSamples : 0 },
  };
}
