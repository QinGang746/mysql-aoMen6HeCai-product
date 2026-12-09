// 数据雷达二期 · 日历效应：月末开出率统计 + 正码位置属性遗漏
// 1) 月末效应：每月最后 3 个开奖日，各生肖/波色特码开出率 vs 全样本基准（展示型弱信号，不做分级）
// 2) 位置遗漏：平码（正码）第 1-6 位（draw_history.numbers 前 6 位）的 波色/生肖/大小/单双 序列，
//    属性值连续遗漏 ≥ 阈值触发信号。特码位与一期 omission 重复，不在此重复统计。
import { type InsightRule, type InsightSensitivity } from '../insights';
import { levelAbove, smartScore, type GradeBounds, type SmartLevel, type SmartStatus } from './signal';

export type CalendarDraw = {
  date: string;
  specialZodiac: string;
  specialColor: string;
  positionAttrs: Record<string, string>[]; // 每期的正码属性：[{ 波色: '红', 生肖: '牛', 大小: '大', 单双: '双' }, ...×6]
};

export type MonthEndRow = {
  kind: 'zodiac' | 'color';
  value: string;
  monthEndCount: number;
  monthEndDraws: number;
  rate: number;       // 月末开出率
  baseRate: number;   // 全样本开出率
  lift: number;       // rate / baseRate
};

export type PositionRow = {
  key: string;
  position: string;     // 正码1..正码6
  attr: string;         // 波色/生肖/大小/单双
  value: string;
  current: number;
  average: number | null;
  max: number;
  level: SmartLevel;
  status: SmartStatus;
  score: number;
  threshold: number;
  lastDate: string | null;   // 最近开出该值的日期
};

export type CalendarResult = {
  monthEnd: MonthEndRow[];
  monthEndDraws: number;
  weekday: WeekdayColorRow[];
  positions: PositionRow[];
};

// 星期效应 · 波色：每个星期几的特码波色开出率 vs 全样本基准（展示型弱信号，与月末效应同口径）
export type WeekdayColorRow = {
  weekday: string;      // 周一..周日
  color: string;
  count: number;        // 该星期几开出该波色特码的次数
  draws: number;        // 该星期几的总开奖期数
  rate: number;
  baseRate: number;
  lift: number;
};

const ZODIACS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
const COLORS = ['红', '蓝', '绿'];
const ATTR_DEFS: { attr: string; values: string[]; valueOf: (a: Record<string, string>) => string }[] = [
  { attr: '波色', values: COLORS, valueOf: (a) => a['波色'] },
  { attr: '生肖', values: ZODIACS, valueOf: (a) => a['生肖'] },
  { attr: '大小', values: ['大', '小'], valueOf: (a) => a['大小'] },
  { attr: '单双', values: ['单', '双'], valueOf: (a) => a['单双'] },
];

export function buildCalendar(draws: CalendarDraw[], rules: InsightRule[], sensitivity: InsightSensitivity, bounds?: GradeBounds): CalendarResult {
  const rule = rules.find((r) => r.key === 'calendar.position');
  const n = draws.length;
  if (!n) return { monthEnd: [], monthEndDraws: 0, weekday: [], positions: [] };

  // ── 月末效应：每月最后 3 个开奖日 ──
  const byMonth = new Map<string, number[]>(); // 'YYYY-MM' -> 期下标（升序）
  draws.forEach((d, i) => {
    const m = d.date.slice(0, 7);
    const arr = byMonth.get(m) ?? [];
    arr.push(i);
    byMonth.set(m, arr);
  });
  const monthEndIdx = new Set<number>();
  for (const idxs of byMonth.values()) for (const i of idxs.slice(-3)) monthEndIdx.add(i);
  const monthEndDraws = monthEndIdx.size;

  const kinds: { kind: 'zodiac' | 'color'; pick: (d: CalendarDraw) => string; values: string[] }[] = [
    { kind: 'zodiac', pick: (d) => d.specialZodiac, values: ZODIACS },
    { kind: 'color', pick: (d) => d.specialColor, values: COLORS },
  ];
  const monthEnd: MonthEndRow[] = [];
  for (const k of kinds) {
    const totalCount = draws.reduce<Record<string, number>>((m, d) => { const v = k.pick(d); m[v] = (m[v] ?? 0) + 1; return m; }, {});
    for (const v of k.values) {
      const baseRate = (totalCount[v] ?? 0) / n;
      let cnt = 0;
      for (const i of monthEndIdx) if (k.pick(draws[i]) === v) cnt++;
      const rate = monthEndDraws ? cnt / monthEndDraws : 0;
      monthEnd.push({
        kind: k.kind, value: v,
        monthEndCount: cnt, monthEndDraws: monthEndDraws,
        rate, baseRate,
        lift: baseRate > 0 ? Math.round((rate / baseRate) * 100) / 100 : 0,
      });
    }
  }
  monthEnd.sort((a, b) => b.lift - a.lift);

  // ── 星期效应 · 波色：周一..周日 × 红蓝绿，开出率 vs 全样本基准 ──
  const WD_LABEL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const wdTotal = [0, 0, 0, 0, 0, 0, 0];
  const wdColor: number[][] = COLORS.map(() => [0, 0, 0, 0, 0, 0, 0]);
  const colorTotal: Record<string, number> = {};
  for (const d of draws) {
    const wd = new Date(`${d.date}T00:00:00`).getDay();
    wdTotal[wd]++;
    const ci = COLORS.indexOf(d.specialColor);
    if (ci >= 0) wdColor[ci][wd]++;
    colorTotal[d.specialColor] = (colorTotal[d.specialColor] ?? 0) + 1;
  }
  const weekday: WeekdayColorRow[] = [];
  for (const wd of [1, 2, 3, 4, 5, 6, 0]) {
    for (let ci = 0; ci < COLORS.length; ci++) {
      const baseRate = (colorTotal[COLORS[ci]] ?? 0) / n;
      const rate = wdTotal[wd] ? wdColor[ci][wd] / wdTotal[wd] : 0;
      weekday.push({
        weekday: WD_LABEL[wd], color: COLORS[ci],
        count: wdColor[ci][wd], draws: wdTotal[wd],
        rate, baseRate,
        lift: baseRate > 0 ? Math.round((rate / baseRate) * 100) / 100 : 0,
      });
    }
  }

  // ── 位置遗漏：正码 1-6 位 ──
  // 注意：早期开奖数据可能缺 numbers JSON；序列按“有该位置数据的期”对齐，posCount 取全期最大值
  const positions: PositionRow[] = [];
  if (rule?.enabled) {
    const posCount = draws.reduce((m, d) => Math.max(m, d.positionAttrs.length), 0);
    for (let p = 0; p < posCount; p++) {
      // 该位置的可用序列（剔除缺数据的期）
      const seqDraws = draws.filter((d) => d.positionAttrs[p] != null);
      const sn = seqDraws.length;
      if (!sn) continue;
      for (const def of ATTR_DEFS) {
        const seq = seqDraws.map((d) => def.valueOf(d.positionAttrs[p]));
        for (const v of def.values) {
          const occ: number[] = [];
          seq.forEach((x, i) => { if (x === v) occ.push(i); });
          const last = occ[occ.length - 1];
          const current = last == null ? sn : sn - 1 - last;
          const gaps: number[] = [];
          for (let i = 1; i < occ.length; i++) gaps.push(occ[i] - occ[i - 1] - 1);
          const average = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
          const runs: number[] = [];
          let prev = -1;
          for (const o of occ) { runs.push(o - prev - 1); prev = o; }
          runs.push(sn - 1 - prev);
          const max = Math.max(...runs);
          const g = levelAbove(current, rule.threshold, sensitivity, bounds);
          positions.push({
            lastDate: last == null ? null : seqDraws[last].date,
            key: `pos:${p + 1}:${def.attr}:${v}`,
            position: `平码${p + 1}`,
            attr: def.attr,
            value: v,
            current,
            average: average == null ? null : Math.round(average * 10) / 10,
            max,
            level: g.level, status: g.status,
            score: smartScore(g.level, current, rule.threshold),
            threshold: rule.threshold,
          });
        }
      }
    }
    positions.sort((a, b) => b.score - a.score || b.current - a.current);
  }

  return { monthEnd, monthEndDraws, weekday, positions };
}
