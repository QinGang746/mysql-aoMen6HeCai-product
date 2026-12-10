// 挑码工具：号码属性派生 + 条件过滤（纯函数，前端/接口共用）
// 规则：同一分类内多选 = OR；不同分类之间 = AND；复合 = (生肖 ∈ A AND 波色 ∈ B)，多条复合之间 = OR。
// 空分类 = 不限制。大小口径与重点关注一致：01-24 小、25-49 大。
import type { NumberMeta } from './lotteryMap';

export type PickNumber = {
  number: number;
  label: string;
  zodiac: string;
  color: string;
  wuxing: string;
  size: '大' | '小';
  parity: '单' | '双';
  head: number;
  tail: number;
};

export type PickCombo = { zodiac: string[]; color: string[] };

export type PickConditions = {
  zodiac: string[];
  color: string[];
  size: string[];
  parity: string[];
  wuxing: string[];
  head: number[];
  tail: number[];
  combos: PickCombo[];
};

export const EMPTY_PICK_CONDITIONS: PickConditions = {
  zodiac: [], color: [], size: [], parity: [], wuxing: [], head: [], tail: [], combos: [],
};

export function toPickNumber(m: NumberMeta): PickNumber {
  const n = Number(m.number);
  return {
    number: n,
    label: m.label ?? String(n).padStart(2, '0'),
    zodiac: m.zodiac,
    color: m.color,
    wuxing: m.wuxing ?? '',
    size: n <= 24 ? '小' : '大',
    parity: n % 2 ? '单' : '双',
    head: Math.floor(n / 10),
    tail: n % 10,
  };
}

const anyOf = <T,>(list: T[], v: T) => list.length === 0 || list.includes(v);

export function matchPick(n: PickNumber, c: PickConditions): boolean {
  if (!anyOf(c.zodiac, n.zodiac)) return false;
  if (!anyOf(c.color, n.color)) return false;
  if (!anyOf(c.size, n.size)) return false;
  if (!anyOf(c.parity, n.parity)) return false;
  if (!anyOf(c.wuxing, n.wuxing)) return false;
  if (!anyOf(c.head, n.head)) return false;
  if (!anyOf(c.tail, n.tail)) return false;
  // 复合 = 生肖 AND 波色；空数组表示该维度不限；多条复合之间 OR
  if (c.combos.length && !c.combos.some((x) => anyOf(x.zodiac, n.zodiac) && anyOf(x.color, n.color))) return false;
  return true;
}

export function filterPickNumbers(list: PickNumber[], c: PickConditions): PickNumber[] {
  return list.filter((n) => matchPick(n, c));
}

/** 任意条件命中（并集）：只要满足任一已选分类值 / 任一复合条件即展示；未选条件时与「计算结果」一致，返回全部号码。 */
export function matchPickAny(n: PickNumber, c: PickConditions): boolean {
  if (!countConditions(c)) return true;
  if (c.zodiac.length && c.zodiac.includes(n.zodiac)) return true;
  if (c.color.length && c.color.includes(n.color)) return true;
  if (c.size.length && c.size.includes(n.size)) return true;
  if (c.parity.length && c.parity.includes(n.parity)) return true;
  if (c.wuxing.length && c.wuxing.includes(n.wuxing)) return true;
  if (c.head.length && c.head.includes(n.head)) return true;
  if (c.tail.length && c.tail.includes(n.tail)) return true;
  return c.combos.some((x) => anyOf(x.zodiac, n.zodiac) && anyOf(x.color, n.color));
}

export function filterPickAny(list: PickNumber[], c: PickConditions): PickNumber[] {
  return list.filter((n) => matchPickAny(n, c));
}

export function countConditions(c: PickConditions): number {
  return c.zodiac.length + c.color.length + c.size.length + c.parity.length + c.wuxing.length
    + c.head.length + c.tail.length + c.combos.length;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 条件摘要（展示用）：每项为「分类：值1、值2」 */
export function conditionSummary(c: PickConditions): { key: string; label: string; values: string[] }[] {
  const out: { key: string; label: string; values: string[] }[] = [];
  const add = (key: string, label: string, values: string[]) => { if (values.length) out.push({ key, label, values }); };
  add('zodiac', '生肖', c.zodiac);
  add('color', '波色', c.color);
  add('size', '大小', c.size);
  add('parity', '单双', c.parity);
  add('wuxing', '五行', c.wuxing);
  add('head', '头数', c.head.map((h) => `${h}头`));
  add('tail', '尾数', c.tail.map((t) => `${t}尾`));
  c.combos.forEach((x, i) => out.push({
    key: `combo:${i}`,
    label: `复合 ${i + 1}`,
    values: [`生肖 ${x.zodiac.join('、') || '不限'} × 波色 ${x.color.join('、') || '不限'}`],
  }));
  return out;
}

export function numbersText(list: PickNumber[]): string {
  return list.map((x) => pad(x.number)).join(',');
}

/** 宽松解析粘贴文本：提取 1–49 号码；支持分隔符、连续两位数字；忽略年份/越界并计数 */
export function parseNumberText(text: string): { numbers: number[]; unique: number[]; invalid: number } {
  // 先去掉日期（2026-12-03 / 2026年12月3日），避免把日期里的 12、03 当成号码
  const cleaned = String(text ?? '')
    .replace(/\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}\s*日?/g, ' ');
  const tokens = cleaned.split(/[^0-9]+/).filter(Boolean);
  const nums: number[] = [];
  let invalid = 0;
  const take = (n: number) => {
    if (Number.isInteger(n) && n >= 1 && n <= 49) nums.push(n);
    else invalid += 1;
  };
  for (const tok of tokens) {
    if (/^(19|20)\d{2}$/.test(tok)) { invalid += 1; continue; } // 年份
    if (tok.length <= 2) { take(Number(tok)); continue; }
    if (tok.length % 2 === 0) {
      for (let i = 0; i < tok.length; i += 2) take(Number(tok.slice(i, i + 2)));
    } else {
      invalid += 1; // 3/5 位等无法确定拆分口径，按无效处理
    }
  }
  const unique = [...new Set(nums)].sort((a, b) => a - b);
  return { numbers: nums, unique, invalid };
}

export type CoverageRow = { value: string; count: number; numbers: string[] };
export type PickCoverage = { zodiac: CoverageRow[]; color: CoverageRow[]; wuxing: CoverageRow[] };

// ---------------- 方案比较（收藏方案 → 比较工具） ----------------
export type SchemeCompareInput = { id: number; name: string; numbers: number[] };
export type SchemeComparePair = { i: number; j: number; overlap: number; union: number; jaccard: number };
export type SchemeCompareResult = {
  labels: string[];
  counts: number[];
  union: number[];
  intersection: number[];
  /** 出现 2 ~ n-1 次的号码，按「具体包含它的方案组合」分组，size 从多到少 */
  partial: { k: number; indices: number[]; numbers: number[] }[];
  /** 只出现在某一个方案里的号码，与输入顺序一致 */
  exclusive: { id: number; name: string; numbers: number[] }[];
  /** 号码 → 包含它的方案下标（升序） */
  occurrences: Map<number, number[]>;
  pairs: SchemeComparePair[];
};

/**
 * 比较多个方案的号码集合：
 * - intersection：所有方案都有
 * - partial：被 2 ~ n-1 个方案包含
 * - exclusive：只属于某一个方案
 * 只按号码本身判断，不涉及生肖/波色（跨农历年也可比较）。
 */
export function compareSchemeSets(schemes: SchemeCompareInput[]): SchemeCompareResult {
  const sets = schemes.map((s) => new Set(
    (s.numbers ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 49),
  ));
  const occurrences = new Map<number, number[]>();
  sets.forEach((set, i) => {
    for (const n of set) {
      const arr = occurrences.get(n) ?? [];
      arr.push(i);
      occurrences.set(n, arr);
    }
  });
  const union = [...occurrences.keys()].sort((a, b) => a - b);
  const n = schemes.length;
  const intersection = n > 0 ? union.filter((x) => occurrences.get(x)!.length === n) : [];

  const partialMap = new Map<string, { k: number; indices: number[]; numbers: number[] }>();
  for (const x of union) {
    const occ = occurrences.get(x)!;
    const k = occ.length;
    if (k > 1 && k < n) {
      const key = occ.join(',');
      const g = partialMap.get(key) ?? { k, indices: [...occ], numbers: [] };
      g.numbers.push(x);
      partialMap.set(key, g);
    }
  }
  const partial = [...partialMap.values()].sort((a, b) => b.k - a.k || a.indices.join(',').localeCompare(b.indices.join(',')));

  const exclusive = schemes.map((s, i) => ({
    id: s.id,
    name: s.name,
    numbers: union.filter((x) => occurrences.get(x)!.length === 1 && occurrences.get(x)![0] === i),
  }));

  const pairs: SchemeComparePair[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = sets[i];
      const b = sets[j];
      let overlap = 0;
      for (const x of a) if (b.has(x)) overlap++;
      const uni = a.size + b.size - overlap;
      pairs.push({ i, j, overlap, union: uni, jaccard: uni ? overlap / uni : 0 });
    }
  }

  return { labels: schemes.map((s) => s.name), counts: sets.map((s) => s.size), union, intersection, partial, exclusive, occurrences, pairs };
}

const ZODIACS = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];

/** 号码覆盖：按当前农历年的号码属性，统计生肖 / 波色 / 五行覆盖与各分类号码 */
export function coverageOf(rows: PickNumber[], numbers: number[]): PickCoverage {
  const byNum = new Map(rows.map((r) => [r.number, r]));
  const picked = numbers.map((n) => byNum.get(n)).filter((x): x is PickNumber => !!x);
  const group = (values: string[], keyOf: (x: PickNumber) => string): CoverageRow[] => values.map((value) => {
    const hit = picked.filter((x) => keyOf(x) === value).map((x) => x.label).sort();
    return { value, count: hit.length, numbers: hit };
  });
  return {
    zodiac: group(ZODIACS, (x) => x.zodiac),
    color: group(['红', '蓝', '绿'], (x) => x.color),
    wuxing: group(['金', '木', '水', '火', '土'], (x) => x.wuxing),
  };
}
