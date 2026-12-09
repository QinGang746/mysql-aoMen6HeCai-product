// 号码 ↔ 波色 ↔ 生肖 的纯规则（前后端共用，不依赖数据库）
// 口径：
//   - 波色按固定号码表：红/蓝，其余为绿
//   - 生肖按农历年倒推：1、13、25、37、49 属于当年生肖；因此当年生肖有 5 个号码，其余生肖 4 个
//   - 跨春节后按新的农历年重新计算

export const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
export const ZODIAC_ORDER = ZODIAC.split('');
export const ZODIAC_SET = new Set(ZODIAC_ORDER);

const RED = new Set([1, 2, 7, 8, 12, 13, 18, 19, 23, 24, 29, 30, 34, 35, 40, 45, 46]);
const BLUE = new Set([3, 4, 9, 10, 14, 15, 20, 25, 26, 31, 36, 37, 41, 42, 47, 48]);

export const pad2 = (n: number) => String(n).padStart(2, '0');

export function colorOf(n: number) {
  return RED.has(n) ? '红' : BLUE.has(n) ? '蓝' : '绿';
}

// 春节日期（春节当天起算农历新年）
export const CNY: Record<number, string> = {
  2000: '2000-02-05', 2001: '2001-01-24', 2002: '2002-02-12', 2003: '2003-02-01',
  2004: '2004-01-22', 2005: '2005-02-09', 2006: '2006-01-29', 2007: '2007-02-18',
  2008: '2008-02-07', 2009: '2009-01-26', 2010: '2010-02-14', 2011: '2011-02-03',
  2012: '2012-01-23', 2013: '2013-02-10', 2014: '2014-01-31', 2015: '2015-02-19',
  2016: '2016-02-08', 2017: '2017-01-28', 2018: '2018-02-16', 2019: '2019-02-05',
  2020: '2020-01-25', 2021: '2021-02-12', 2022: '2022-02-01', 2023: '2023-01-22',
  2024: '2024-02-10', 2025: '2025-01-29', 2026: '2026-02-17', 2027: '2027-02-06',
  2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-03', 2031: '2031-01-23',
  2032: '2032-02-11', 2033: '2033-01-31', 2034: '2034-02-19', 2035: '2035-02-08',
  2036: '2036-01-28', 2037: '2037-02-15', 2038: '2038-02-04', 2039: '2039-01-24',
  2040: '2040-02-12',
};

export function lunarYearOf(date: string) {
  const y = Number(date.slice(0, 4));
  const cny = CNY[y] ?? `${y}-02-04`; // 表外年份用近似值兜底
  return date < cny ? y - 1 : y;
}

export function zodiacOf(n: number, lunarYear: number) {
  const yi = ((lunarYear - 4) % 12 + 12) % 12;
  return ZODIAC[((yi - (n - 1)) % 12 + 12) % 12];
}

// 当年生肖（如 2026 → 马）
export function zodiacOfYear(lunarYear: number) {
  return ZODIAC[((lunarYear - 4) % 12 + 12) % 12];
}

export type NumberMeta = {
  number: number;
  label: string;
  color: string;
  zodiac: string;
  wuxing?: string;
};

export function numberMapOf(lunarYear: number): NumberMeta[] {
  return Array.from({ length: 49 }, (_, i) => {
    const number = i + 1;
    return { number, label: pad2(number), color: colorOf(number), zodiac: zodiacOf(number, lunarYear) };
  });
}

export function numbersOfZodiac(lunarYear: number, zodiac: string) {
  return numberMapOf(lunarYear).filter((x) => x.zodiac === zodiac).map((x) => x.label);
}

export function numbersOfColor(color: string) {
  return Array.from({ length: 49 }, (_, i) => i + 1).filter((n) => colorOf(n) === color).map(pad2);
}

export function numbersOfHead(head: string) {
  return Array.from({ length: 49 }, (_, i) => i + 1).filter((n) => String(Math.floor(n / 10)) === head).map(pad2);
}

export function numbersOfTail(tail: string) {
  return Array.from({ length: 49 }, (_, i) => i + 1).filter((n) => String(n % 10) === tail).map(pad2);
}

export function numbersOfWuxing(_wuxing: string) {
  // 五行由开奖数据维护，不同年份/来源可能有差异，不做本地硬编码推测
  return [] as string[];
}

export function relationOfNumber(number: number, lunarYear: number) {
  return { zodiac: zodiacOf(number, lunarYear), color: colorOf(number) };
}
