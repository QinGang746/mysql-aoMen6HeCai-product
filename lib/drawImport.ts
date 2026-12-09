import { pool, query } from '@/lib/db';
import { ZODIAC, ZODIAC_SET, colorOf, lunarYearOf, zodiacOf } from '@/lib/lotteryMap';

export { ZODIAC, colorOf, lunarYearOf, zodiacOf };

// 开奖数据入库：把接口 / JSON 里的原始记录规范化后写入 draw_history
// 原始字段（与 fetch_data.py 保存的格式一致）：
//   { id, year, qishu, date, num: "31,46,04,...", shengxiao: "鼠,鸡,...", wuxing: "水,木,...", nyear, nqi }
// 注意：
//   - 波色接口没有返回，按号码固定表推算
//   - 农历年不以接口的 nyear 为准（脚本注释明确说不可靠），按公历日期 + 春节日期推算
//   - 生肖优先用接口返回值；缺失时按号码和农历年推算

const WUXING_SET = new Set(['金', '木', '水', '火', '土']);

export type DrawRow = {
  id: number;
  draw_year: number;
  issue_number: string;
  draw_date: string;
  week_day: number;
  lunar_year: number;
  numbers: number[];
  zodiacs: string[];
  colors: string[];
  wuxings: string[] | null;
};

export type Normalized = { row?: DrawRow; warning?: string; error?: string };

const isDateStr = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

function splitList(v: unknown): string[] | null {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
  return null;
}

function numberList(v: unknown): number[] | null {
  const parts = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,，、\s]+/).filter(Boolean) : null;
  if (!parts) return null;
  const out = parts.map((x) => Number(x));
  return out.every((n) => Number.isInteger(n) && n >= 1 && n <= 49) ? out : null;
}

const pick = (raw: any, ...keys: string[]) => {
  for (const k of keys) if (raw?.[k] !== undefined && raw?.[k] !== null) return raw[k];
  return undefined;
};

// 把一条原始记录规范化为 draw_history 的一行；不合法时返回 error
export function normalizeDraw(raw: any, idx: number): Normalized {
  const tag = `第 ${idx + 1} 条`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: `${tag}：不是 JSON 对象` };

  const id = Number(pick(raw, 'id', 'draw_id'));
  if (!Number.isInteger(id) || id <= 0) return { error: `${tag}：id 缺失或不是正整数` };

  const year = Number(pick(raw, 'year', 'draw_year'));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: `${tag}（id=${id}）：year 不合法` };

  const rawIssue = pick(raw, 'qishu', 'issue_number');
  if (rawIssue === undefined || rawIssue === null || String(rawIssue).trim() === '') return { error: `${tag}（id=${id}）：期号缺失` };
  const issue = String(rawIssue).trim();
  if (!/^\d{1,10}$/.test(issue)) return { error: `${tag}（id=${id}）：期号只能是数字` };

  const date = String(pick(raw, 'date', 'draw_date') ?? '').trim();
  if (!isDateStr(date)) return { error: `${tag}（id=${id}）：date 不是合法的 YYYY-MM-DD` };

  const numbers = numberList(pick(raw, 'num', 'numbers'));
  if (!numbers) return { error: `${tag}（id=${id}）：num 必须是 1-49 的号码列表` };
  if (numbers.length !== 7) return { error: `${tag}（id=${id}）：num 应为 7 个号码，实际 ${numbers.length} 个` };

  const lunarYear = lunarYearOf(date);
  const colors = numbers.map(colorOf);

  const zsRaw = pick(raw, 'shengxiao', 'zodiacs');
  let zodiacs: string[];
  let warning: string | undefined;
  if (zsRaw === undefined || zsRaw === null || zsRaw === '') {
    zodiacs = numbers.map((n) => zodiacOf(n, lunarYear));
    warning = `${tag}（id=${id}）：缺少生肖，已按号码推算`;
  } else {
    const zs = splitList(zsRaw);
    if (!zs || zs.length !== 7) return { error: `${tag}（id=${id}）：生肖应为 7 个` };
    if (!zs.every((z) => ZODIAC_SET.has(z))) return { error: `${tag}（id=${id}）：生肖含非法值` };
    zodiacs = zs;
  }

  const wxRaw = pick(raw, 'wuxing', 'wuxings');
  let wuxings: string[] | null = null;
  if (wxRaw !== undefined && wxRaw !== null && wxRaw !== '') {
    const wx = splitList(wxRaw);
    if (!wx || wx.length !== 7) return { error: `${tag}（id=${id}）：五行应为 7 个` };
    if (!wx.every((x) => WUXING_SET.has(x))) return { error: `${tag}（id=${id}）：五行含非法值` };
    wuxings = wx;
  } else {
    warning = `${warning ? `${warning}；` : ''}${tag}（id=${id}）：缺少五行，已留空`;
  }

  const weekDay = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

  return {
    row: {
      id, draw_year: year, issue_number: issue.padStart(3, '0'), draw_date: date,
      week_day: weekDay, lunar_year: lunarYear, numbers, zodiacs, colors, wuxings,
    },
    warning,
  };
}

export type ImportInput = {
  records: unknown[];
  overwrite?: boolean; // 已存在的记录是否覆盖更新（默认只新增）
  dryRun?: boolean;
};

export type ImportResult = {
  received: number;
  valid: number;
  inserted: number;
  updated: number;
  skipped: number;
  duplicates: number;
  invalid: number;
  warnings: string[];
  errors: string[];
  dryRun: boolean;
  overwrite: boolean;
};

export type PreviewRow = DrawRow & { exists: boolean };

export type PreviewResult = ImportResult & {
  rows: PreviewRow[];
  byYear: { year: number; count: number }[];
  minDate: string | null;
  maxDate: string | null;
};

const MAX_RECORDS = 5000;

function checkInput(records: unknown) {
  if (!Array.isArray(records)) throw new Error('records 必须是数组');
  if (records.length === 0) throw new Error('没有可导入的记录');
  if (records.length > MAX_RECORDS) throw new Error(`单次最多导入 ${MAX_RECORDS} 条，当前 ${records.length} 条`);
}

// 规范化 + 按 id 去重（同一次输入里重复的只保留第一条）
function prepare(records: unknown[]) {
  const rows: DrawRow[] = [];
  const seen = new Set<number>();
  const errors: string[] = [];
  const warnings: string[] = [];
  let duplicates = 0;
  let invalid = 0;

  records.forEach((r, i) => {
    const n = normalizeDraw(r, i);
    if (n.error) {
      invalid++;
      if (errors.length < 20) errors.push(n.error);
      return;
    }
    if (n.warning && warnings.length < 10) warnings.push(n.warning);
    const row = n.row!;
    if (seen.has(row.id)) { duplicates++; return; }
    seen.add(row.id);
    rows.push(row);
  });
  return { rows, errors, warnings, duplicates, invalid };
}

// 查库里已存在的记录：主键 id 或 唯一键（年份 + 期号）
async function classify(rows: DrawRow[]) {
  const existingIds = new Set<number>();
  const existingPairs = new Set<string>();
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const pairs = chunk.map(() => '(?,?)').join(',');
    const found = await query<any>(
      `SELECT id, draw_year, issue_number FROM draw_history WHERE id IN (?) OR (draw_year, issue_number) IN (${pairs})`,
      [chunk.map((r) => r.id), ...chunk.flatMap((r) => [r.draw_year, r.issue_number])],
    );
    found.forEach((r) => {
      existingIds.add(Number(r.id));
      existingPairs.add(`${r.draw_year}-${r.issue_number}`);
    });
  }
  const isExisting = (r: DrawRow) => existingIds.has(r.id) || existingPairs.has(`${r.draw_year}-${r.issue_number}`);
  const toInsert: DrawRow[] = [];
  const toUpdate: DrawRow[] = [];
  for (const r of rows) (isExisting(r) ? toUpdate : toInsert).push(r);
  return { toInsert, toUpdate, isExisting };
}

// 只校验 / 预览，不写库
export async function previewDraws(input: { records: unknown[]; overwrite?: boolean }): Promise<PreviewResult> {
  checkInput(input.records);
  const overwrite = !!input.overwrite;
  const p = prepare(input.records);
  const { toInsert, toUpdate, isExisting } = await classify(p.rows);

  const dates = p.rows.map((r) => r.draw_date).sort();
  const yearCount = new Map<number, number>();
  p.rows.forEach((r) => yearCount.set(r.draw_year, (yearCount.get(r.draw_year) ?? 0) + 1));
  const byYear = [...yearCount.entries()].sort((a, b) => a[0] - b[0]).map(([year, count]) => ({ year, count }));

  // 预览按日期倒序，方便先看最新的
  const rows = p.rows
    .slice()
    .sort((a, b) => (a.draw_date === b.draw_date ? b.issue_number.localeCompare(a.issue_number) : a.draw_date < b.draw_date ? 1 : -1))
    .map((r) => ({ ...r, exists: isExisting(r) }));

  return {
    received: input.records.length,
    valid: p.rows.length,
    inserted: toInsert.length,
    updated: overwrite ? toUpdate.length : 0,
    skipped: overwrite ? 0 : toUpdate.length,
    duplicates: p.duplicates,
    invalid: p.invalid,
    warnings: p.warnings,
    errors: p.errors,
    dryRun: true,
    overwrite,
    rows,
    byYear,
    minDate: dates[0] ?? null,
    maxDate: dates[dates.length - 1] ?? null,
  };
}

export async function importDraws(input: ImportInput): Promise<ImportResult> {
  checkInput(input.records);
  const overwrite = !!input.overwrite;
  const dryRun = !!input.dryRun;

  const p = prepare(input.records);
  const { toInsert, toUpdate } = await classify(p.rows);

  const written = overwrite ? [...toInsert, ...toUpdate] : toInsert; // 只新增时不碰已有记录

  if (!dryRun && written.length) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const sql = overwrite
        ? `INSERT INTO draw_history (id, draw_year, issue_number, draw_date, week_day, lunar_year, numbers, zodiacs, colors, wuxings, status)
           VALUES ? ON DUPLICATE KEY UPDATE
           draw_year=VALUES(draw_year), issue_number=VALUES(issue_number), draw_date=VALUES(draw_date),
           week_day=VALUES(week_day), lunar_year=VALUES(lunar_year), numbers=VALUES(numbers),
           zodiacs=VALUES(zodiacs), colors=VALUES(colors), wuxings=VALUES(wuxings), status=VALUES(status)`
        : `INSERT INTO draw_history (id, draw_year, issue_number, draw_date, week_day, lunar_year, numbers, zodiacs, colors, wuxings, status)
           VALUES ? ON DUPLICATE KEY UPDATE id=id`;
      for (let i = 0; i < written.length; i += 200) {
        const chunk = written.slice(i, i + 200).map((r) => [
          r.id, r.draw_year, r.issue_number, r.draw_date, r.week_day, r.lunar_year,
          JSON.stringify(r.numbers), JSON.stringify(r.zodiacs), JSON.stringify(r.colors),
          r.wuxings ? JSON.stringify(r.wuxings) : null, 1,
        ]);
        await conn.query(sql, [chunk]);
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  return {
    received: input.records.length,
    valid: p.rows.length,
    inserted: toInsert.length,
    updated: overwrite ? toUpdate.length : 0,
    skipped: overwrite ? 0 : toUpdate.length,
    duplicates: p.duplicates,
    invalid: p.invalid,
    warnings: p.warnings,
    errors: p.errors,
    dryRun,
    overwrite,
  };
}
