// 投注成本测算：覆盖号码注数 × 单注 = 成本；命中时只有 1 注中奖。
// 买：特码 ∈ 覆盖号码 即命中；杀：特码 ∉ 覆盖号码 即命中。
export type BetMode = 'buy' | 'kill';
export type BetSourceType = 'signal' | 'scheme' | 'manual';

export type BetPayload = {
  numbers: string[];
  zodiacs?: string[];
  title?: string;
  platformName?: string;
  channelName?: string;
  dimension?: string;
  date?: string;
  issue?: string;
  anyNumbers?: string[];
  note?: string;
};

export type BetComputed = {
  hit: '命中' | '未命中' | '待开奖';
  cost: number;
  payout: number | null;
  net: number | null;
  drawNumber: string | null;
  drawZodiac: string | null;
};

export function normNumber(n: string | number | null | undefined): string {
  if (n == null) return '';
  const x = Number(String(n).trim());
  return Number.isInteger(x) && x >= 1 && x <= 49 ? String(x).padStart(2, '0') : '';
}

/** 标准化号码数组：去重、补零、升序，非法值丢弃 */
export function normalizeNumbers(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const set = new Set<string>();
  for (const x of list) {
    const v = normNumber(x as any);
    if (v) set.add(v);
  }
  return [...set].sort((a, b) => Number(a) - Number(b));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeBet(opts: {
  numbers: unknown;
  stake: number;
  odds: number;
  betMode: BetMode;
  drawNumber?: string | null;
  drawZodiac?: string | null;
}): BetComputed {
  const numbers = normalizeNumbers(opts.numbers);
  const stake = Math.max(0, Number(opts.stake) || 0);
  const odds = Math.max(0, Number(opts.odds) || 0);
  const cost = round2(stake * numbers.length);
  const draw = normNumber(opts.drawNumber);
  if (!draw) {
    return { hit: '待开奖', cost, payout: null, net: null, drawNumber: null, drawZodiac: opts.drawZodiac ?? null };
  }
  const inSet = numbers.includes(draw);
  const hit = opts.betMode === 'kill' ? !inSet : inSet;
  const payout = hit ? round2(stake * odds) : 0;
  const net = round2(payout - cost);
  return { hit: hit ? '命中' : '未命中', cost, payout, net, drawNumber: draw, drawZodiac: opts.drawZodiac ?? null };
}

export type BetSummary = {
  count: number;
  settled: number;
  hits: number;
  cost: number;
  payout: number;
  net: number;
  hitRate: number | null;
};

export function summarizeBets(rows: { cost: number; payout: number | null; net: number | null; hit: string }[]): BetSummary {
  let cost = 0, payout = 0, net = 0, settled = 0, hits = 0;
  for (const r of rows) {
    cost += Number(r.cost) || 0;
    if (r.payout != null && r.net != null) {
      payout += Number(r.payout);
      net += Number(r.net);
      settled += 1;
      if (r.hit === '命中') hits += 1;
    }
  }
  return {
    count: rows.length,
    settled,
    hits,
    cost: round2(cost),
    payout: round2(payout),
    net: round2(net),
    hitRate: settled ? Math.round((hits / settled) * 1000) / 10 : null,
  };
}