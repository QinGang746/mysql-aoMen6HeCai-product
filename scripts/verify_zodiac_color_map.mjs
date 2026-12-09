// 对照 1.3-逻辑整理记录/波色号码对照表.xlsx，校验 lib/lotteryMap.ts 的号码-生肖-波色规则
// 只读，不修改任何文件/数据库
import { execSync } from 'node:child_process';
import XLSX from 'xlsx';

const FILE = 'E:/qgTest_ClaudeCode/mysql-aoMen6HeCai/1.3-逻辑整理记录/波色号码对照表.xlsx';
const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const RED = new Set([1, 2, 7, 8, 12, 13, 18, 19, 23, 24, 29, 30, 34, 35, 40, 45, 46]);
const BLUE = new Set([3, 4, 9, 10, 14, 15, 20, 25, 26, 31, 36, 37, 41, 42, 47, 48]);
const colorOf = (n) => (RED.has(n) ? '红' : BLUE.has(n) ? '蓝' : '绿');
const zodiacOf = (n, year) => {
  const yi = ((year - 4) % 12 + 12) % 12;
  return ZODIAC[((yi - (n - 1)) % 12 + 12) % 12];
};
const pad2 = (n) => String(n).padStart(2, '0');

const wb = XLSX.readFile(FILE, { header: 1, raw: true, cellStyles: true });
const ws = wb.Sheets[wb.SheetNames[0]];
const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
const zodiacRows = new Map();
let numRowForYear = new Map();
for (let i = 0; i < rows.length; i++) {
  const a = rows[i]?.[0];
  if (typeof a !== 'string') continue;
  const m = a.match(/^农历(\d{4})年：肖$/);
  if (m) {
    const year = Number(m[1]);
    zodiacRows.set(year, rows[i].slice(1, 50).map(String));
    const next = rows[i + 1]?.[0];
    if (String(next).includes('：号码')) numRowForYear.set(year, i + 4);
  }
}

const failures = [];
for (const [year, sheetZodiacs] of [...zodiacRows.entries()].sort((a, b) => a[0] - b[0])) {
  if (sheetZodiacs.length !== 49) failures.push(`${year}: 生肖列数 ${sheetZodiacs.length}`);
  for (let n = 1; n <= 49; n++) {
    const expected = zodiacOf(n, year);
    const got = sheetZodiacs[n - 1];
    if (got !== expected) failures.push(`${year} 号码${pad2(n)}: 表=${got} 代码=${expected}`);
  }
  const yearZodiac = ZODIAC[((year - 4) % 12 + 12) % 12];
  const checkYear = zodiacRows.get(year).findIndex((z) => z === yearZodiac) + 1;
  if (checkYear !== 1) failures.push(`${year}: 1 号不是当年生肖 ${yearZodiac}`);
  const count = zodiacRows.get(year).filter((z) => z === yearZodiac).length;
  if (count !== 5) failures.push(`${year}: 当年生肖 ${yearZodiac} 有 ${count} 个号码（期望 5）`);
}

// 颜色：表里没有文本，用单元格填充色判断
const sheetXml = execSync(`unzip -p "${FILE}" xl/worksheets/sheet1.xml`, { maxBuffer: 30_000_000 }).toString();
const stylesXml = execSync(`unzip -p "${FILE}" xl/styles.xml`, { maxBuffer: 30_000_000 }).toString();
const xfs = [...(stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '').matchAll(/<xf\b[^>]*\bfillId="(\d+)"/g)].map((m) => Number(m[1]));
const fillsBlock = stylesXml.match(/<fills[^>]*>([\s\S]*?)<\/fills>/)?.[1] ?? '';
const fills = [...fillsBlock.matchAll(/<fill>([\s\S]*?)<\/fill>/g)].map((m) => {
  const rgb = m[1].match(/<fgColor[^>]*rgb="([0-9A-Fa-f]{8})"/)?.[1]?.toUpperCase();
  if (rgb === 'FFF1A2AB') return '红';
  if (rgb === 'FF81BBF8') return '蓝';
  if (rgb === 'FFC1E77E') return '绿';
  return rgb ? `?${rgb}` : null;
});
const colorByStyle = xfs.map((fillId) => fills[fillId] ?? null);
for (const [year, rowIndex] of numRowForYear.entries()) {
  const rowTag = `<row r="${rowIndex}"`;
  const start = sheetXml.indexOf(rowTag);
  const end = sheetXml.indexOf('</row>', start);
  const rowXml = start >= 0 ? sheetXml.slice(start, end) : '';
  if (!rowXml) { failures.push(`${year}: 未找到号码行 XML`); continue; }
  for (const m of rowXml.matchAll(/<c r="([A-Z]+)\d+" s="(\d+)"[^>]*><v>(\d+)<\/v><\/c>/g)) {
    if (m[1] === 'A') continue;
    const n = Number(m[3]);
    if (n < 1 || n > 49) continue;
    const styleColor = colorByStyle[Number(m[2])];
    const expected = colorOf(n);
    if (styleColor !== expected) failures.push(`${year} 号码${pad2(n)} 颜色: 表=${styleColor} 代码=${expected}`);
  }
}

const years = [...zodiacRows.keys()].sort((a, b) => a - b);
console.log('对照年份:', years[0], '-', years[years.length - 1], '共', years.length, '年');
console.log('2026 年对应:', Array.from({ length: 49 }, (_, i) => `${pad2(i + 1)}${zodiacOf(i + 1, 2026)}${colorOf(i + 1)}`).join(' '));
console.log('2026 马号码:', Array.from({ length: 49 }, (_, i) => i + 1).filter((n) => zodiacOf(n, 2026) === '马').map(pad2).join(','));
console.log('失败项:', failures.length);
if (failures.length) console.log(failures.slice(0, 40).join('\n'));
