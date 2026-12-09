// 预测决策 · 重号/邻号/连号节奏：开奖号码的期间关联模式（观察工具，非预测依据）。
// 重号 = 本期号码在上期出现过；邻号 = 本期号码是上期某号的 ±1（且非重号）；
// 连号 = 本期号码排序后连续（差 1）的组。号码含特码共 7 个。
export type PatternDraw = { date: string; issue: string; numbers: number[]; zodiacs?: string[]; special?: { num: number; zodiac: string; color?: string; wuxing?: string } };

export type PatternRow = {
  date: string; issue: string; numbers: number[];
  repeats: number[]; adjacent: number[]; consecGroups: number[][];
};

// 重肖/重号 遗漏行：某对象连续两期都出现 = 一次「重」；统计当前未出现期数与历史最高
export type RepeatOmissionRow = {
  kind: '重肖' | '重号';
  label: string;          // 生肖 或 号码
  gap: number;            // 当前未出现期数（距上一次「重」的期数；最新一期刚重=0）
  maxGap: number;         // 历史最高连续未出现期数
  lastDate: string | null;// 最近一次「重」的日期
  count: number;          // 历史上「重」事件发生次数（0=从未重过）
};

// 汇总（特码/特肖 连续两期相同 = 一次「重」事件）
export type RepeatSummaryKind = '重号' | '重肖' | '重波' | '重行' | '重单双' | '重大小' | '重家野' | '重号头' | '重号尾';
export type RepeatSummaryRow = {
  kind: RepeatSummaryKind;
  lastVal: string | null;   // 最近一次重的值（如 33 / 猴）
  prevVal: string | null;   // 上一次重的值（如 11 / 猪）
  interval: number | null;  // 间隔期数 = 距今未重期数（最近一次重 → 最新一期；刚重=0）
  maxGap: number | null;    // 历史上两次重事件之间的最大间隔期数
  lastDate: string | null;  // 最近一次重的日期
  prevDate: string | null;  // 上一次重的日期
  gapNow: number;           // 距今未重期数（最近一次重到最新一期；最新一期刚重=0）→ 用于提醒阈值
};

export type PatternResult = {
  rows: PatternRow[];                 // 最近 N 期（倒序）
  omissions: RepeatOmissionRow[];     // 重肖/重号 遗漏表（按当前未出现期数倒序）
  summaries: RepeatSummaryRow[];      // 汇总：特码/特肖 连续两期相同事件
  stats: {
    draws: number;                    // 参与统计的期数（除首期）
    avgRepeat: number; avgAdjacent: number; avgConsec: number;
    repeatDist: number[];             // 重号个数 0..7 的期数分布
    zeroRepeatRate: number;           // 无重号期占比
  };
};

// 对象在连续两期特码/特肖都相同 → 记一次「重」；gap=距今未重的期数，maxGap=最长未重连续期数
// （重号 = 特码连续两期等于该号码；重肖 = 特肖连续两期等于该生肖）
export function buildRepeatOmission(draws: PatternDraw[]): RepeatOmissionRow[] {
  const asc = [...draws].filter((d) => d.special).sort((a, b) => a.date.localeCompare(b.date) || a.issue.localeCompare(b.issue));
  const track = (kind: '重肖' | '重号', labels: string[], val: (d: PatternDraw) => string): RepeatOmissionRow[] =>
    labels.map((label) => {
      let gap = 0, maxGap = 0, lastDate: string | null = null, count = 0;
      for (let i = 1; i < asc.length; i++) {
        if (val(asc[i]) === label && val(asc[i - 1]) === label) { maxGap = Math.max(maxGap, gap); gap = 0; lastDate = asc[i].date; count++; }
        else gap++;
      }
      maxGap = Math.max(maxGap, gap);
      if (!lastDate) maxGap = 0; // 从未重过：不参与"历史最高"比较，排到后面
      return { kind, label, gap, maxGap, lastDate, count };
    });
  const Z = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];
  const nums = Array.from({ length: 49 }, (_, i) => String(i + 1));
  return [
    ...track('重肖', Z, (d) => d.special!.zodiac),
    ...track('重号', nums, (d) => String(d.special!.num)),
  ].sort((a, b) => (a.lastDate == null ? 1 : 0) - (b.lastDate == null ? 1 : 0) || b.gap - a.gap || b.maxGap - a.maxGap);
}

// 汇总：特码/特肖 连续两期相同 = 一次「重」事件；输出 最近重 / 上次重 / 两次事件间隔 / 历史最大事件间隔
export function buildRepeatSummary(draws: PatternDraw[]): RepeatSummaryRow[] {
  const asc = [...draws].filter((d) => d.special).sort((a, b) => a.date.localeCompare(b.date) || a.issue.localeCompare(b.issue));
  const run = (kind: RepeatSummaryKind, val: (d: PatternDraw) => string | undefined): RepeatSummaryRow => {
    let lastVal: string | null = null, prevVal: string | null = null;
    let lastIdx = -1, prevIdx = -1, maxGap: number | null = null, lastDate: string | null = null, prevDate: string | null = null;
    for (let i = 1; i < asc.length; i++) {
      const a = val(asc[i]), b = val(asc[i - 1]);
      if (a != null && a === b) {
        if (lastIdx >= 0) {
          const between = i - lastIdx - 1;
          if (maxGap == null || between > maxGap) maxGap = between;
          prevVal = lastVal; prevIdx = lastIdx; prevDate = lastDate;
        }
        lastVal = a; lastIdx = i; lastDate = asc[i].date;
      }
    }
    const gapNow = lastIdx >= 0 ? asc.length - 1 - lastIdx : asc.length;
    // 间隔期数 = 距今未重期数（最近一次重 → 最新一期）；历史最大间隔 = 历史上两次重事件之间的最大间隔
    return { kind, lastVal, prevVal, interval: gapNow, maxGap, lastDate, prevDate, gapNow };
  };
  const JIA = new Set(['牛', '马', '羊', '鸡', '狗', '猪']);
  return [
    run('重号', (d) => String(d.special!.num)),
    run('重肖', (d) => d.special!.zodiac),
    run('重波', (d) => d.special!.color),
    run('重行', (d) => d.special!.wuxing),
    run('重单双', (d) => (Number(d.special!.num) % 2 ? '单' : '双')),
    run('重大小', (d) => (Number(d.special!.num) <= 24 ? '小' : '大')),
    run('重家野', (d) => (JIA.has(d.special!.zodiac) ? '家禽' : '野兽')),
    run('重号头', (d) => `${Math.floor(Number(d.special!.num) / 10)}头`),
    run('重号尾', (d) => `${Number(d.special!.num) % 10}尾`),
  ];
}

export function buildPattern(draws: PatternDraw[], recent = 60): PatternResult {
  const asc = [...draws].filter((d) => d.numbers.length >= 2).sort((a, b) => a.date.localeCompare(b.date) || a.issue.localeCompare(b.issue));
  const rows: PatternRow[] = [];
  let sumR = 0, sumA = 0, sumC = 0, n = 0;
  const repeatDist = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 1; i < asc.length; i++) {
    const cur = asc[i];
    const prevSet = new Set(asc[i - 1].numbers);
    const curSet = [...new Set(cur.numbers)].sort((a, b) => a - b);
    const repeats = curSet.filter((x) => prevSet.has(x));
    const adjacent = curSet.filter((x) => !prevSet.has(x) && (prevSet.has(x - 1) || prevSet.has(x + 1)));
    const consecGroups: number[][] = [];
    let run: number[] = [];
    for (const x of curSet) {
      if (run.length && x === run[run.length - 1] + 1) run.push(x);
      else { if (run.length >= 2) consecGroups.push(run); run = [x]; }
    }
    if (run.length >= 2) consecGroups.push(run);
    rows.push({ date: cur.date, issue: cur.issue, numbers: cur.numbers, repeats, adjacent, consecGroups });
    sumR += repeats.length; sumA += adjacent.length; sumC += consecGroups.length; n++;
    repeatDist[Math.min(7, repeats.length)]++;
  }
  const round = (x: number) => Math.round(x * 100) / 100;
  return {
    rows: rows.slice(-recent).reverse(),
    omissions: buildRepeatOmission(asc),
    summaries: buildRepeatSummary(asc),
    stats: {
      draws: n,
      avgRepeat: n ? round(sumR / n) : 0,
      avgAdjacent: n ? round(sumA / n) : 0,
      avgConsec: n ? round(sumC / n) : 0,
      repeatDist,
      zeroRepeatRate: n ? round(repeatDist[0] / n) : 0,
    },
  };
}