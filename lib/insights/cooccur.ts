// 预测决策 · 号码同现矩阵：号码对同现频率 vs 均匀期望 + 卡方残差（观察工具）。
// 期望口径：每期从 49 号开 7 个，两号同现概率 = (7×6)/(49×48)；期望次数 = 期数 × 该概率。
// 残差 = (实际 − 期望)/√期望，|残差|>2 粗略视为偏离显著。2443 期下多数「规律」是噪声，仅作观察。
export type CooccurDraw = { date: string; numbers: number[] };

export type PairRow = {
  a: number; b: number;
  count: number; expected: number; lift: number; residual: number;
  lastTogether: string | null; gap: number;   // 最近同现日期 / 距今多少期未同现
};

export type CooccurResult = {
  hot: PairRow[]; cold: PairRow[];
  totalDraws: number; expectedPerPair: number; pairCount: number;
};

export function buildCooccur(draws: CooccurDraw[], top = 40): CooccurResult {
  const asc = [...draws].filter((d) => d.numbers.length >= 2).sort((a, b) => a.date.localeCompare(b.date));
  const n = asc.length;
  const expectedPerPair = n * (7 * 6) / (49 * 48);
  const count = new Map<number, number>();
  const lastIdx = new Map<number, number>();
  asc.forEach((d, i) => {
    const nums = [...new Set(d.numbers)].sort((a, b) => a - b);
    for (let x = 0; x < nums.length; x++) {
      for (let y = x + 1; y < nums.length; y++) {
        const key = nums[x] * 100 + nums[y];
        count.set(key, (count.get(key) ?? 0) + 1);
        lastIdx.set(key, i);
      }
    }
  });
  const rows: PairRow[] = [];
  const sqrtExp = Math.sqrt(expectedPerPair) || 1;
  for (const [key, c] of count) {
    const a = Math.floor(key / 100), b = key % 100;
    const li = lastIdx.get(key) ?? -1;
    rows.push({
      a, b, count: c,
      expected: Math.round(expectedPerPair * 100) / 100,
      lift: expectedPerPair ? Math.round((c / expectedPerPair) * 100) / 100 : 0,
      residual: Math.round(((c - expectedPerPair) / sqrtExp) * 100) / 100,
      lastTogether: li >= 0 ? asc[li].date : null,
      gap: li >= 0 ? n - 1 - li : n,
    });
  }
  const byResidual = [...rows].sort((x, y) => y.residual - x.residual);
  return {
    hot: byResidual.slice(0, top),
    cold: byResidual.slice(-top).reverse(),
    totalDraws: n,
    expectedPerPair: Math.round(expectedPerPair * 100) / 100,
    pairCount: rows.length,
  };
}