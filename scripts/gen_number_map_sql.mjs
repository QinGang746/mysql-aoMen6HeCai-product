// 从 1.3-逻辑整理记录/波色号码对照表.xlsx 生成号码对照落库 SQL
// 不手工抄表；生肖取“肖”行，波色取号码单元格底色
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import XLSX from 'xlsx';

const root = path.resolve(import.meta.dirname, '..');
const FILE = 'E:/qgTest_ClaudeCode/mysql-aoMen6HeCai/1.3-逻辑整理记录/波色号码对照表.xlsx';
const OUT = path.join(root, '..', 'mysql-aoMen6HeCai', '2.1-DB-Init数据库SQL', 'lottery_14-号码对照落库.sql');
const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const pad2 = (n) => String(n).padStart(2, '0');

const wb = XLSX.readFile(FILE, { header: 1, raw: true, cellStyles: true });
const ws = wb.Sheets[wb.SheetNames[0]];
const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
const zodiacRows = new Map();
const numRows = new Map();
for (let i = 0; i < rows.length; i++) {
  const a = rows[i]?.[0];
  if (typeof a !== 'string') continue;
  const m = a.match(/^农历(\d{4})年：肖$/);
  if (!m) continue;
  const year = Number(m[1]);
  zodiacRows.set(year, rows[i].slice(1, 50).map(String));
  if (String(rows[i + 1]?.[0]).includes('：号码')) numRows.set(year, i + 4);
}

const sheetXml = execSync(`unzip -p "${FILE}" xl/worksheets/sheet1.xml`, { maxBuffer: 30_000_000 }).toString();
const stylesXml = execSync(`unzip -p "${FILE}" xl/styles.xml`, { maxBuffer: 30_000_000 }).toString();
const xfs = [...(stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '').matchAll(/<xf\b[^>]*\bfillId="(\d+)"/g)].map((m) => Number(m[1]));
const fillsBlock = stylesXml.match(/<fills[^>]*>([\s\S]*?)<\/fills>/)?.[1] ?? '';
const fills = [...fillsBlock.matchAll(/<fill>([\s\S]*?)<\/fill>/g)].map((m) => {
  const rgb = m[1].match(/<fgColor[^>]*rgb="([0-9A-Fa-f]{8})"/)?.[1]?.toUpperCase();
  if (rgb === 'FFF1A2AB') return '红';
  if (rgb === 'FF81BBF8') return '蓝';
  if (rgb === 'FFC1E77E') return '绿';
  return null;
});
const colorByStyle = xfs.map((fillId) => fills[fillId] ?? null);

const years = [...zodiacRows.keys()].sort((a, b) => a - b);
const values = [];
const errors = [];
for (const year of years) {
  const zs = zodiacRows.get(year);
  const rowIndex = numRows.get(year);
  const start = sheetXml.indexOf(`<row r="${rowIndex}"`);
  const end = sheetXml.indexOf('</row>', start);
  const rowXml = start >= 0 ? sheetXml.slice(start, end) : '';
  const colorsByNum = new Map();
  for (const m of rowXml.matchAll(/<c r="([A-Z]+)\d+" s="(\d+)"[^>]*><v>(\d+)<\/v><\/c>/g)) {
    if (m[1] === 'A') continue;
    const n = Number(m[3]);
    if (n >= 1 && n <= 49) colorsByNum.set(n, colorByStyle[Number(m[2])]);
  }
  for (let n = 1; n <= 49; n++) {
    const z = zs[n - 1];
    const c = colorsByNum.get(n);
    if (!ZODIAC.includes(z)) errors.push(`${year} ${pad2(n)} 生肖=${z}`);
    if (!['红', '蓝', '绿'].includes(c)) errors.push(`${year} ${pad2(n)} 波色=${c}`);
    values.push({ year, num: n, zodiac: z, color: c });
  }
}
if (errors.length) {
  console.error('Excel 解析异常：');
  console.error(errors.slice(0, 30).join('\n'));
  process.exit(1);
}

const chunks = [];
for (let i = 0; i < values.length; i += 100) {
  const part = values.slice(i, i + 100).map((x) => `  (${x.year}, ${x.num}, '${x.zodiac}', '${x.color}')`).join(',\n');
  chunks.push(part);
}

const sql = `-- ============================================================
-- lottery_14 号码 · 波色 · 生肖对照落库
--
-- 数据来源：1.3-逻辑整理记录/波色号码对照表.xlsx
-- 范围：2020-2043 共 24 个农历年，每年 49 个号码，共 1176 行
-- 规则：1、13、25、37、49 属于当年生肖（当年生肖 5 码，其余 4 码）
--       波色按固定号码表，红/蓝，其余绿
--
-- 幂等：可重复执行；已存在的年份/号码会同步生肖和波色
-- ============================================================
SET NAMES utf8mb4;
USE lottery;

CREATE TABLE IF NOT EXISTS \`conf_number_map\` (
  \`lunar_year\` smallint unsigned NOT NULL COMMENT '农历年',
  \`num\` tinyint unsigned NOT NULL COMMENT '号码 1-49',
  \`zodiac\` char(1) NOT NULL COMMENT '生肖',
  \`color\` char(1) NOT NULL COMMENT '波色：红/蓝/绿',
  \`created_at\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`lunar_year\`, \`num\`),
  KEY \`idx_year_zodiac\` (\`lunar_year\`, \`zodiac\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='号码-波色-生肖对照（按农历年）';

INSERT INTO \`conf_number_map\` (\`lunar_year\`, \`num\`, \`zodiac\`, \`color\`) VALUES
${chunks.join(',\n')}
ON DUPLICATE KEY UPDATE
  \`zodiac\` = VALUES(\`zodiac\`),
  \`color\` = VALUES(\`color\`);

-- 配置管理 → 号码对照
INSERT INTO \`conf_menu\`
  (\`code\`, \`parent_code\`, \`title\`, \`path\`, \`menu_type\`, \`menu_scope\`, \`sort_order\`, \`status\`, \`mobile_visible\`)
VALUES
  ('config.numberMap', 'group.config', '号码对照', '/config/number-map', 'item', 'business', 50, 1, 0)
ON DUPLICATE KEY UPDATE
  \`parent_code\` = VALUES(\`parent_code\`),
  \`title\` = VALUES(\`title\`),
  \`path\` = VALUES(\`path\`),
  \`menu_type\` = VALUES(\`menu_type\`),
  \`menu_scope\` = VALUES(\`menu_scope\`),
  \`sort_order\` = VALUES(\`sort_order\`),
  \`status\` = VALUES(\`status\`),
  \`mobile_visible\` = VALUES(\`mobile_visible\`);

SELECT COUNT(*) AS total_rows, COUNT(DISTINCT lunar_year) AS years,
       MIN(lunar_year) AS min_year, MAX(lunar_year) AS max_year
FROM \`conf_number_map\`;

SELECT lunar_year, zodiac, COUNT(*) AS n
FROM \`conf_number_map\`
GROUP BY lunar_year, zodiac
HAVING n = 5
ORDER BY lunar_year, zodiac;
`;
fs.writeFileSync(OUT, sql, 'utf8');
console.log('generated:', OUT, 'rows=', values.length, 'years=', years.length);
