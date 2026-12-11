// 重点推荐页：特码相关统计与渠道连势（纯函数，不依赖数据库）
export const ZODS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
const JIA = new Set('牛马羊鸡狗猪'.split(''));

export type SpecialDraw = { date: string; issue: string; num: number; zodiac: string; color: string; wuxing: string };

export const ATTR_ORDER = ['特肖', '波色', '大小', '单双', '家野', '五行', '头数', '尾数'];
export const ATTR_VALUES: Record<string, string[]> = {
  特肖: ZODS, 波色: ['红', '蓝', '绿'], 大小: ['大', '小'], 单双: ['单', '双'], 家野: ['家', '野'],
  五行: ['金', '木', '水', '火', '土'], 头数: ['0', '1', '2', '3', '4'],
  尾数: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
};

// 特码各属性取值
export function attrsOf(d: SpecialDraw): Record<string, string> {
  return {
    特肖: d.zodiac, 波色: d.color, 五行: d.wuxing,
    大小: d.num >= 25 ? '大' : '小', 单双: d.num % 2 ? '单' : '双', 家野: JIA.has(d.zodiac) ? '家' : '野',
    头数: String(Math.floor(d.num / 10)), 尾数: String(d.num % 10),
  };
}

// 各属性：当前连开、历史最长连开、各值当前遗漏 / 本月次数 / 历史占比
export function attributeBoard(draws: SpecialDraw[], month: string) {
  const n = draws.length;
  const seqs = draws.map(attrsOf);
  const inMonth = draws.map((d) => d.date.startsWith(month));
  return ATTR_ORDER.map((key) => {
    const seq = seqs.map((a) => a[key]);
    const last = seq[n - 1];
    let run = 1;
    while (run < n && seq[n - 1 - run] === last) run++;
    let maxRun = 1, r = 1;
    for (let i = 1; i < n; i++) { r = seq[i] === seq[i - 1] ? r + 1 : 1; if (r > maxRun) maxRun = r; }
    const items = ATTR_VALUES[key].map((v) => {
      let miss = 0;
      while (miss < n && seq[n - 1 - miss] !== v) miss++;
      const total = seq.filter((x) => x === v).length;
      const monthCount = seq.filter((x, i) => inMonth[i] && x === v).length;
      return { value: v, miss, monthCount, histPct: Math.round((total / n) * 1000) / 10 };
    });
    return { key, current: { value: last, run }, maxRun, items };
  });
}

// 连肖：特肖与上期特肖相同
export function repeatStats(draws: SpecialDraw[]) {
  const n = draws.length;
  const rep: number[] = [];
  for (let i = 1; i < n; i++) if (draws[i].zodiac === draws[i - 1].zodiac) rep.push(i);
  const gaps = rep.slice(1).map((v, i) => v - rep[i]);
  // 最大间隔对应的“结束连肖”那一期（并列取最近一次）
  let gmIdx = -1, gmVal = 0;
  gaps.forEach((g, i) => { if (g >= gmVal) { gmVal = g; gmIdx = rep[i + 1]; } });
  const sorted = [...gaps].sort((a, b) => a - b);
  let maxRun = 1, r = 1, maxEnd = 0;
  for (let i = 1; i < n; i++) { r = draws[i].zodiac === draws[i - 1].zodiac ? r + 1 : 1; if (r >= maxRun && r > 1) { maxRun = r; maxEnd = i; } }
  const recent = draws.slice(-36).map((d, k, arr) => ({
    date: d.date, issue: d.issue, zodiac: d.zodiac,
    rep: (k > 0 ? arr[k - 1].zodiac : draws[n - 37]?.zodiac) === d.zodiac,
  }));
  const lastIdx = rep.length ? rep[rep.length - 1] : -1;
  return {
    count: rep.length,
    pct: n > 1 ? Math.round((rep.length / (n - 1)) * 10000) / 100 : 0,
    sinceLast: lastIdx < 0 ? null : n - 1 - lastIdx,
    lastDate: lastIdx < 0 ? null : draws[lastIdx].date,
    lastZodiac: lastIdx < 0 ? null : draws[lastIdx].zodiac,
    gapAvg: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null,
    gapMedian: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
    gapMax: sorted.length ? sorted[sorted.length - 1] : null,
    gapMaxDate: gmIdx >= 0 ? draws[gmIdx].date : null,
    maxRun, maxRunZodiac: draws[maxEnd]?.zodiac ?? null, maxRunDate: draws[maxEnd]?.date ?? null, recent,
  };
}

// 渠道连势：seq 为按时间升序的 命中(true)/未命中(false)；null = 占位/未结算。
// 占位中断连中；连断忽略占位，继续按真实未命中累计。
export function streakOf(seq: (boolean | null)[]) {
  let maxHit = 0, maxMiss = 0, hitRun = 0, missRun = 0;
  for (const v of seq) {
    if (v === null) { hitRun = 0; continue; }
    if (v) { missRun = 0; hitRun++; if (hitRun > maxHit) maxHit = hitRun; }
    else { hitRun = 0; missRun++; if (missRun > maxMiss) maxMiss = missRun; }
  }
  const currentStatus = hitRun > 0 ? 'hit' : missRun > 0 ? 'miss' : 'none';
  const curLen = currentStatus === 'hit' ? hitRun : currentStatus === 'miss' ? missRun : 0;
  const curHit: boolean | null = currentStatus === 'none' ? null : currentStatus === 'hit';
  // 是否上车：只看真实预测（占位/未结算不参与「前7期全中」）
  const real = seq.filter((v): v is boolean => v !== null);
  const last7 = real.slice(-7);
  const ride = !real.length ? '不统计'
    : last7.length >= 7 && last7.every(Boolean) ? '开车中'
    : curHit === false ? `${curLen}断` : '不统计';
  return { curLen, curHit, maxHit, maxMiss, ride, n: real.length };
}
