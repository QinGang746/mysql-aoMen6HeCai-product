// 数据雷达二期 · 策略回测：对每个信号策略用历史数据重放，输出真实命中率与期望值
// 口径：9肖预测产生于开奖之前 → 当日共识类信号无前视偏差；
//       连势类信号用“截至第 t 期”的状态预测第 t+1 期开奖。
// 赔率假设：特肖 1:9.5 固定；期望值为“单位注成本”口径，仅供策略间横向比较。
import { INSIGHT_ZODIACS, type InsightRule, type InsightSensitivity } from '../insights';

export type BacktestPred = {
  date: string; pid: number; platform: string; channel: string;
  content: string; killed: string | null; hit: boolean;
};

export type BacktestDraw = { date: string; issue: string; num: number; zodiac: string; color: string; lunarYear: number };

export type BacktestRow = {
  key: string;
  label: string;
  desc: string;
  triggers: number;
  hits: number;
  rate: number;
  baseline: number;       // 理论基准命中率
  edge: number;           // (rate - baseline) × 100，百分点
  recent100: { triggers: number; hits: number; rate: number };
  odds: number | null;    // 参考赔率
  stake: number | null;   // 每次投入注数
  ev: number | null;      // 每次期望（单位注）
  from: string;           // 回测窗口起点
  to: string;
};

const ZODIACS = INSIGHT_ZODIACS;
const ZODIAC_ODDS = 9.5; // 特肖赔率固定假设

type Ev = { date: string; hit: boolean };

function summarize(
  key: string, label: string, desc: string,
  events: Ev[], baseline: number,
  odds: number | null, stake: number | null,
  from: string, to: string,
): BacktestRow {
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const triggers = sorted.length;
  const hits = sorted.filter((e) => e.hit).length;
  const rate = triggers ? hits / triggers : 0;
  const recent = sorted.slice(-100);
  const recentHits = recent.filter((e) => e.hit).length;
  const ev = odds != null && stake != null
    ? Math.round((rate * (odds - stake) - (1 - rate) * stake) * 1000) / 1000
    : null;
  return {
    key, label, desc,
    triggers, hits,
    rate: Math.round(rate * 10000) / 100,
    baseline: Math.round(baseline * 10000) / 100,
    edge: Math.round((rate - baseline) * 10000) / 100,
    recent100: {
      triggers: recent.length,
      hits: recentHits,
      rate: recent.length ? Math.round((recentHits / recent.length) * 10000) / 100 : 0,
    },
    odds, stake, ev,
    from: sorted[0]?.date ?? from,
    to: sorted[sorted.length - 1]?.date ?? to,
  };
}

function runsByChannel(preds: BacktestPred[]): Map<number, BacktestPred[]> {
  const m = new Map<number, BacktestPred[]>();
  for (const p of preds) {
    const arr = m.get(p.pid) ?? [];
    arr.push(p);
    m.set(p.pid, arr);
  }
  for (const arr of m.values()) arr.sort((a, b) => a.date.localeCompare(b.date));
  return m;
}

export function buildBacktest(
  preds: BacktestPred[],
  draws: BacktestDraw[],
  rules: InsightRule[],
  _sensitivity: InsightSensitivity,
): BacktestRow[] {
  const rows: BacktestRow[] = [];
  if (!preds.length || !draws.length) return rows;
  const zodiacOfDate: Record<string, string> = {};
  const colorOfDate: Record<string, string> = {};
  const numByDate: Record<string, number> = {};
  const issueOfDate: Record<string, string> = {};
  for (const d of draws) {
    zodiacOfDate[d.date] = d.zodiac;
    colorOfDate[d.date] = d.color;
    numByDate[d.date] = d.num;
    issueOfDate[d.date] = d.issue;
  }
  const firstDate = draws[0].date;
  const lastDate = draws[draws.length - 1].date;
  const streakHitTh = rules.find((r) => r.key === 'streak.hit')?.threshold ?? 25;
  const streakMissTh = rules.find((r) => r.key === 'streak.miss')?.threshold ?? 4;
  const hotPct = rules.find((r) => r.key === 'consensus.hot')?.threshold ?? 88;
  const coldPct = rules.find((r) => r.key === 'consensus.cold')?.threshold ?? 60;
  const compoundTh = rules.find((r) => r.key === 'compound.omission')?.threshold ?? 30;

  // ── 策略1：连中打反（渠道连中 ≥ streak.hit 后，下一期买它杀的3肖）──
  {
    const events: Ev[] = [];
    for (const list of runsByChannel(preds).values()) {
      let run = 0;
      for (let i = 0; i < list.length; i++) {
        if (list[i].hit) run++;
        else run = 0;
        // 截至第 i 期连中达标，且下一期已开奖
        if (run >= streakHitTh && i + 1 < list.length) {
          const nx = list[i + 1];
          const zod = zodiacOfDate[nx.date];
          if (zod && nx.killed) {
            events.push({ date: nx.date, hit: nx.killed.includes(zod) });
          }
        }
      }
    }
    rows.push(summarize(
      'reverse-streak', '连中打反',
      `渠道连中 ≥${streakHitTh} 后，下一期买它杀的3肖（3注口径，赔率 ${ZODIAC_ODDS}）`,
      events, 3 / 12, ZODIAC_ODDS, 3, firstDate, lastDate,
    ));
  }

  // ── 策略2：连断跟随（渠道连断 ≥ streak.miss 后，下一期跟随买它的9肖）──
  {
    const events: Ev[] = [];
    for (const list of runsByChannel(preds).values()) {
      let run = 0;
      for (let i = 0; i < list.length; i++) {
        if (!list[i].hit) run++;
        else run = 0;
        if (run >= streakMissTh && i + 1 < list.length) {
          const nx = list[i + 1];
          const zod = zodiacOfDate[nx.date];
          if (zod) events.push({ date: nx.date, hit: nx.content.includes(zod) });
        }
      }
    }
    rows.push(summarize(
      'follow-break', '连断跟随',
      `渠道连断 ≥${streakMissTh} 后，下一期跟随买它的9肖；对比基线 9/12=75%`,
      events, 9 / 12, null, null, firstDate, lastDate,
    ));
  }

  // ── 每日共识（供 hot/cold 策略复用）──
  const byDate = new Map<string, BacktestPred[]>();
  for (const p of preds) {
    const arr = byDate.get(p.date) ?? [];
    arr.push(p);
    byDate.set(p.date, arr);
  }
  const drawDates = draws.map((d) => d.date);
  const dayRatio = (day: BacktestPred[], z: string) => day.length ? day.filter((p) => p.content.includes(z)).length / day.length : 0;

  // ── 策略3：大热必死验证（共识 ≥ hot 时，当日特码 ≠ 该肖）──
  {
    const events: Ev[] = [];
    for (const d of drawDates) {
      const day = byDate.get(d);
      const zod = zodiacOfDate[d];
      if (!day?.length || !zod) continue;
      for (const z of ZODIACS) {
        if (dayRatio(day, z) * 100 >= hotPct) {
          events.push({ date: d, hit: zod !== z });
        }
      }
    }
    rows.push(summarize(
      'hot-fade', '大热必死验证',
      `某肖被荐占比 ≥${hotPct}% 时，当日特码不开该肖；对比基线 11/12≈91.7%`,
      events, 11 / 12, null, null, firstDate, lastDate,
    ));
  }

  // ── 策略4：盲点爆冷验证（共识 ≤ cold 时，当日特码开出该肖）──
  {
    const events: Ev[] = [];
    for (const d of drawDates) {
      const day = byDate.get(d);
      const zod = zodiacOfDate[d];
      if (!day?.length || !zod) continue;
      for (const z of ZODIACS) {
        if (day.length && dayRatio(day, z) * 100 <= coldPct) {
          events.push({ date: d, hit: zod === z });
        }
      }
    }
    rows.push(summarize(
      'cold-catch', '盲点爆冷验证',
      `某肖被荐占比 ≤${coldPct}% 时，当日特码开出该肖；对比基线 1/12≈8.3%`,
      events, 1 / 12, null, null, firstDate, lastDate,
    ));
  }

  // ── 策略5：复合遗漏追击（生肖×波色 遗漏 ≥ 阈值后，下一期开出该组合）──
  // 年内口径：生肖映射随农历年变化，遗漏序列与触发都限定在农历年内（年初重置）。
  {
    const events: Ev[] = [];
    const byYear = new Map<number, BacktestDraw[]>();
    for (const d of draws) {
      const arr = byYear.get(d.lunarYear) ?? [];
      arr.push(d);
      byYear.set(d.lunarYear, arr);
    }
    for (const yearDraws of byYear.values()) {
      const y = yearDraws.length;
      for (const z of ZODIACS) {
        for (const c of ['红', '蓝', '绿'] as const) {
          const occ: number[] = [];
          yearDraws.forEach((d, i) => { if (d.zodiac === z && d.color === c) occ.push(i); });
          let oi = 0; let ptr = -1;
          for (let t = 1; t < y; t++) {
            while (oi < occ.length && occ[oi] < t) { ptr = oi; oi++; }
            const lastIdx = ptr >= 0 ? occ[ptr] : -1;
            const current = t - 1 - lastIdx; // 截至上一期的年内遗漏
            if (current >= compoundTh) {
              events.push({ date: yearDraws[t].date, hit: yearDraws[t].zodiac === z && yearDraws[t].color === c });
            }
          }
        }
      }
    }
    rows.push(summarize(
      'compound-chase', '复合遗漏追击',
      `生肖×波色组合年内遗漏 ≥${compoundTh} 期后追击（该组合约4个号码，4注口径，赔率 ${ZODIAC_ODDS}；年初重置）；基线 ≈2.8%`,
      events, 1 / 12 / 3, ZODIAC_ODDS, 4, firstDate, lastDate,
    ));
  }

  return rows;
}
