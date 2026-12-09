// 数据分析：分类规则与统计（纯函数，前后端共用，不依赖数据库）
// 规则已用历史 Excel 验证：小 = 1–24，大 = 25–49；单 = 奇数；波色按 DB 历史颜色（与 lib/lotteryMap 一致）

import { colorOf } from '@/lib/lotteryMap';

export type Draw = {
  draw_year: number;
  issue_number: string;
  draw_date: string;
  numbers: number[];      // 7 个：平一..平六、特码
  zodiacs: string[];
  colors: string[];       // 红/蓝/绿
  wuxings: string[] | null;
};

export const POS_LABELS = ['平一', '平二', '平三', '平四', '平五', '平六', '特码'];
export const ZODIACS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
export const COLOR_HEX: Record<string, string> = { 红: '#e53935', 蓝: '#1e88e5', 绿: '#43a047' };
// 号码的固定波色（1-49）：与 lib/lotteryMap 共用同一张表
export const numColor = (n: number) => colorOf(n);
export const WUXING_ORDER = ['金', '木', '水', '火', '土'];

// 「类别」列的浅底色：分组表格里用来区分不同类别（颜色尽量浅）
export const CAT_SOFT_BG: Record<CatKey, string> = {
  number: '#eef4fb',
  zodiac: '#f5eefa',
  wuxing: '#eef7ec',
  color: '#fdf2e8',
  head: '#eaf5f9',
  tail: '#fbf6e5',
  sum: '#edf7f0',
  size: '#f0f0fb',
  parity: '#eaf4fb',
  five: '#f1eefb',
  seg: '#e9f6f5',
  half: '#fceef3',
};

export type CatKey = 'number' | 'zodiac' | 'wuxing' | 'color' | 'head' | 'tail' | 'sum' | 'size' | 'parity' | 'five' | 'seg' | 'half';

const HALF_VALUES = ['红大单', '红大双', '红小单', '红小双', '蓝大单', '蓝大双', '蓝小单', '蓝小双', '绿大单', '绿大双', '绿小单', '绿小双'];

export const CATS: { key: CatKey; label: string; values: string[] }[] = [
  { key: 'number', label: '号码', values: Array.from({ length: 49 }, (_, i) => String(i + 1).padStart(2, '0')) },
  { key: 'zodiac', label: '生肖', values: ZODIACS },
  { key: 'wuxing', label: '五行', values: WUXING_ORDER },
  { key: 'color', label: '波色', values: ['红', '蓝', '绿'] },
  { key: 'head', label: '头数', values: ['0', '1', '2', '3', '4'] },
  { key: 'tail', label: '尾数', values: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] },
  { key: 'sum', label: '合数', values: Array.from({ length: 12 }, (_, i) => String(i + 1)) },
  { key: 'size', label: '大小', values: ['大', '小'] },
  { key: 'parity', label: '单双', values: ['单', '双'] },
  { key: 'five', label: '五门', values: ['一门', '二门', '三门', '四门', '五门'] },
  { key: 'seg', label: '七段', values: ['1段', '2段', '3段', '4段', '5段', '6段', '7段'] },
  { key: 'half', label: '半波', values: HALF_VALUES },
];

// 合并分组：组内各分类的统计放在同一张表、同一张热力图里
export const GROUPS = {
  wdx: { label: '五行/波色/单双/大小', cats: ['wuxing', 'color', 'parity', 'size'] as CatKey[] },
  htw: { label: '头数/尾数/合数', cats: ['head', 'tail', 'sum'] as CatKey[] },
  wdb: { label: '五门/七段/半波', cats: ['five', 'seg', 'half'] as CatKey[] },
};
export type GroupKey = keyof typeof GROUPS;
// 页面选择项：单个分类，或一个分组
export type Sel = CatKey | GroupKey;
export const isGroup = (s: Sel): s is GroupKey => s in GROUPS;
export const catsOf = (s: Sel): CatKey[] => (isGroup(s) ? GROUPS[s].cats : [s]);
export const selLabel = (s: Sel) => (isGroup(s) ? GROUPS[s].label : catDef(s).label);
// 合并显示时的标签前缀：头/尾/合 的数字会重复，必须加前缀区分
const LABEL_PREFIX: Partial<Record<CatKey, string>> = { head: '头-', tail: '尾-', sum: '合-' };

// 某一位（pos 0-6）上的号码，按分类得到值
export function valueOf(d: Draw, pos: number, cat: CatKey): string {
  const n = d.numbers[pos];
  switch (cat) {
    case 'number': return String(n).padStart(2, '0');
    case 'zodiac': return d.zodiacs[pos];
    case 'wuxing': return d.wuxings?.[pos] ?? '';
    case 'color': return d.colors[pos];
    case 'head': return String(Math.floor(n / 10));
    case 'tail': return String(n % 10);
    case 'sum': return String(Math.floor(n / 10) + (n % 10));
    case 'size': return n <= 24 ? '小' : '大';
    case 'parity': return n % 2 === 1 ? '单' : '双';
    case 'five': return ['一门', '二门', '三门', '四门', '五门'][(n - 1) % 5];
    case 'seg': return `${Math.ceil(n / 7)}段`;
    case 'half': return `${d.colors[pos]}${n <= 24 ? '小' : '大'}${n % 2 === 1 ? '单' : '双'}`;
  }
}

export function catDef(key: CatKey) {
  return CATS.find((c) => c.key === key)!;
}

// 统计：draws 必须按时间倒序（index 0 为最新）
export type Stat = {
  cat: CatKey;          // 所属分类
  value: string;        // 原始值（如 '2'）
  label: string;        // 显示名（合并时带前缀，如 '头-2'），同时作为唯一标识
  count: number;
  pct: number;          // 占比（0-1）
  lastIssue: string | null;
  lastDate: string | null; // 最近一次开出的开奖日期
  current: number;      // 当前连续遗漏（期）；窗口内从未出现时 = 窗口期数
  neverInWindow: boolean;
  maxOmit: number;      // 窗口内最大遗漏
};

export function statsFor(draws: Draw[], pos: number, cat: CatKey): Stat[] {
  const values = catDef(cat).values;
  const total = draws.length;
  return values.map((v) => {
    const occ: number[] = [];
    draws.forEach((d, i) => { if (valueOf(d, pos, cat) === v) occ.push(i); });
    const count = occ.length;
    const first = occ.length ? occ[0] : total;           // 最近一次出现的索引
    // 最大遗漏：开头到第一次、相邻两次之间、最后一次到末尾
    let maxOmit = occ.length ? occ[0] : total;
    for (let k = 0; k + 1 < occ.length; k++) maxOmit = Math.max(maxOmit, occ[k + 1] - occ[k] - 1);
    if (occ.length) maxOmit = Math.max(maxOmit, total - 1 - occ[occ.length - 1]);
    return {
      cat,
      value: v,
      label: (LABEL_PREFIX[cat] ?? '') + v,
      count,
      pct: total ? count / total : 0,
      lastIssue: occ.length ? draws[occ[0]].issue_number : null,
      lastDate: occ.length ? draws[occ[0]].draw_date : null,
      current: first,
      neverInWindow: count === 0,
      maxOmit,
    };
  });
}

// 选择项的统计：单分类 = statsFor；分组 = 组内各分类合并
export function statsForSel(draws: Draw[], pos: number, sel: Sel): Stat[] {
  return catsOf(sel).flatMap((c) => statsFor(draws, pos, c));
}

// 号码 -> 生肖：取窗口内每个号码最近一次出现时的对应关系（跨生肖年时以最新的为准）
export function numberZodiacMap(draws: Draw[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const d of draws) {
    for (let i = 0; i < d.numbers.length; i++) {
      const k = String(d.numbers[i]).padStart(2, '0');
      if (!map[k]) map[k] = d.zodiacs[i];
    }
  }
  return map;
}

// 某个统计项对应的“是否开出”判断（用于遗漏折线、历次遗漏）
export const matcherOf = (s: Stat, pos: number) => (d: Draw) => valueOf(d, pos, s.cat) === s.value;

// 走势：每期该分类的值（用于走势图，单分类）
export function trendSeries(draws: Draw[], pos: number, cat: CatKey) {
  return draws.map((d) => ({ issue: d.issue_number, date: d.draw_date, value: valueOf(d, pos, cat) }));
}

// 遗漏阈值：当前遗漏 ≥ 此值视为“超期”，标红
export const OMIT_THRESHOLD = 4;

// —— 当前遗漏的分档配色（绿 → 红）：每个分类使用自己的漏期区间 ——
const GREEN_RED_5 = ['#2e7d32', '#7cb342', '#f9a825', '#ef6c00', '#c62828'];

// bounds 为各档上界：如 number 的 [50,80,120,150] → 0-50 / 50-80 / 80-120 / 120-150 / 150+
export const OMIT_SCALES: Record<CatKey, { bounds: number[]; colors: string[] }> = {
  number: { bounds: [50, 80, 120, 150], colors: GREEN_RED_5 },
  zodiac: { bounds: [10, 25, 35, 45], colors: GREEN_RED_5 },
  wuxing: { bounds: [5, 10, 15, 20], colors: GREEN_RED_5 },
  color: { bounds: [5, 10, 15, 20], colors: GREEN_RED_5 },
  size: { bounds: [5, 10, 15, 20], colors: GREEN_RED_5 },
  parity: { bounds: [5, 10, 15, 20], colors: GREEN_RED_5 },
  head: { bounds: [5, 10, 15, 20], colors: GREEN_RED_5 },
  tail: { bounds: [20, 40, 50, 60], colors: GREEN_RED_5 },
  sum: { bounds: [20, 40, 60, 70], colors: GREEN_RED_5 },
  five: { bounds: [5, 15, 20, 30], colors: GREEN_RED_5 },
  seg: { bounds: [20, 30, 40, 50], colors: GREEN_RED_5 },
  half: { bounds: [20, 40, 50, 60], colors: GREEN_RED_5 },
};

export function omitBandIndex(cat: CatKey, current: number) {
  const { bounds } = OMIT_SCALES[cat];
  let i = 0;
  while (i < bounds.length && current >= bounds[i]) i++;
  return i;
}

export function omitColorOf(cat: CatKey, current: number) {
  return OMIT_SCALES[cat].colors[omitBandIndex(cat, current)];
}

export function omitBandLabels(cat: CatKey) {
  const { bounds } = OMIT_SCALES[cat];
  return [...bounds.map((b, i) => `${i === 0 ? 0 : bounds[i - 1]}-${b}`), `${bounds[bounds.length - 1]}+`];
}

// 遗漏序列（按期，最新在前）：出现时为 0，之后逐期 +1
export function omissionByPred(draws: Draw[], pred: (d: Draw) => boolean) {
  let run = 0;
  return draws.map((d) => {
    if (pred(d)) { run = 0; return { issue: d.issue_number, date: d.draw_date, omit: 0, hit: true }; }
    run += 1;
    return { issue: d.issue_number, date: d.draw_date, omit: run, hit: false };
  });
}

// 历次遗漏（按时间正序）：每两次出现之间相隔的期数
export function gapByPred(draws: Draw[], pred: (d: Draw) => boolean) {
  const asc = [...draws].reverse();
  const out: { issue: string; gap: number }[] = [];
  let last = -1;
  asc.forEach((d, i) => {
    if (!pred(d)) return;
    if (last >= 0) out.push({ issue: d.issue_number, gap: i - last - 1 });
    last = i;
  });
  return out;
}

// 累计次数（按时间正序，用于累计折线，单分类）
export function cumulativeSeries(draws: Draw[], pos: number, cat: CatKey, values: string[]) {
  const asc = [...draws].reverse();
  const acc: Record<string, number> = Object.fromEntries(values.map((v) => [v, 0]));
  return asc.map((d) => {
    const v = valueOf(d, pos, cat);
    if (v in acc) acc[v] += 1;
    return { issue: d.issue_number, ...acc };
  });
}

// 滚动占比：每期往前 win 期内，各值占比（按时间正序，单分类）
export function rollingPctSeries(draws: Draw[], pos: number, cat: CatKey, values: string[], win = 30) {
  const asc = [...draws].reverse();
  return asc.map((d, i) => {
    const from = Math.max(0, i - win + 1);
    const slice = asc.slice(from, i + 1);
    const row: Record<string, number | string> = { issue: d.issue_number };
    values.forEach((v) => {
      const c = slice.filter((x) => valueOf(x, pos, cat) === v).length;
      row[v] = slice.length ? Math.round((c / slice.length) * 1000) / 10 : 0;
    });
    return row;
  });
}
