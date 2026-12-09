import { query, pool } from '@/lib/db';
import { lunarYearOf, zodiacOf, colorOf } from '@/lib/drawImport';
import { fetchRecent } from '@/lib/sync/upstream';
import { SYNC_CONFIG } from '@/lib/sync/config';

const ZODIAC_SET = new Set('鼠牛虎兔龙蛇马羊猴鸡狗猪'.split(''));
const WUXING_SET = new Set(['金', '木', '水', '火', '土']);

export type UpRow = {
  key: string;                 // `${year}-${issue}`
  id: number;
  year: number;
  issue: string;               // 与数据库一致的期数字符串，如 '315'
  date: string;                // YYYY-MM-DD
  numbers: number[];           // 前 7 个
  zodiacs: string[];
  colors: string[];
  wuxings: string[] | null;
  week_day: number;
  lunar_year: number;
  warnings: string[];          // 上游数据的疑点（不阻止比对，但需人工确认）
  error?: string;              // 无法入库的原因
};

export type Category = 'new' | 'changed' | 'fix' | 'same' | 'error';

export type DiffItem = {
  category: Category;
  up: UpRow;
  db: null | {
    id: number; numbers: number[]; zodiacs: string[]; colors: string[]; wuxings: string[] | null;
    status: number; draw_date: string;
  };
  fields: string[];            // 有差异的字段
};

// 上游一条记录 -> 标准化记录
export function normalizeUpstream(r: any): UpRow {
  const date = String(r.date ?? '').slice(0, 10);
  const issue = String(parseInt(String(r.qishu ?? ''), 10));
  const year = Number(date.slice(0, 4));
  const warnings: string[] = [];
  let error: string | undefined;

  const all = String(r.num ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => Number(s));
  if (all.some((n) => !Number.isInteger(n) || n < 1 || n > 49)) error = '号码含非法值';
  if (all.length > 7) warnings.push(`接口返回 ${all.length} 个号码，已取前 7 个（历史数据已验证此规则）`);
  if (all.length < 7) error = `号码只有 ${all.length} 个`;
  const numbers = all.slice(0, 7);

  const ly = lunarYearOf(date);
  const zodiacs = numbers.map((n) => zodiacOf(n, ly));
  const colors = numbers.map(colorOf);

  const wx = String(r.wuxing ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  let wuxings: string[] | null = null;
  if (wx.length >= 7 && wx.slice(0, 7).every((w) => WUXING_SET.has(w))) {
    wuxings = wx.slice(0, 7);
  } else {
    warnings.push('五行字段异常，入库时五行留空');
  }
  if (wx.length > 7) warnings.push(`五行返回 ${wx.length} 个，已取前 7 个`);

  const d = new Date(`${date}T00:00:00Z`);
  const week_day = ((d.getUTCDay() + 6) % 7) + 1; // 1=周一 … 7=周日

  return {
    key: `${year}-${issue}`, id: Number(r.id), year, issue, date, numbers, zodiacs, colors,
    wuxings, week_day, lunar_year: ly, warnings, error,
  };
}

function sameArr(a: unknown, b: unknown) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

// 拉取上游近期数据，和数据库比对（不写库）
export async function compareRecent(game = SYNC_CONFIG.game, count = SYNC_CONFIG.recentCount, base = SYNC_CONFIG.hosts[0].url) {
  const { records, ms } = await fetchRecent(base, game, count);
  const seen = new Set<string>();
  const ups: UpRow[] = [];
  for (const r of records) {
    const u = normalizeUpstream(r);
    if (seen.has(u.key)) continue;
    seen.add(u.key);
    ups.push(u);
  }

  // 数据库中对应的期
  const years = [...new Set(ups.map((u) => u.year))];
  const issues = [...new Set(ups.map((u) => u.issue))];
  const dbRows: any[] = issues.length && years.length
    ? await query(
        `SELECT id, draw_year, issue_number, draw_date, numbers, zodiacs, colors, wuxings, status
           FROM draw_history WHERE draw_year IN (?) AND issue_number IN (?)`,
        [years, issues])
    : [];
  const dbMap = new Map(dbRows.map((r) => [`${r.draw_year}-${r.issue_number}`, r]));

  const items: DiffItem[] = ups.map((u) => {
    const db = dbMap.get(u.key);
    if (u.error) return { category: 'error', up: u, db: db ? toDb(db) : null, fields: [] };
    if (!db) return { category: 'new', up: u, db: null, fields: [] };
    const fields: string[] = [];
    if (!sameArr(db.numbers, u.numbers)) fields.push('号码');
    if (!sameArr(db.zodiacs, u.zodiacs)) fields.push('生肖');
    if (!sameArr(db.colors, u.colors)) fields.push('波色');
    if (u.wuxings && !sameArr(db.wuxings, u.wuxings)) fields.push('五行');
    if (String(db.draw_date).slice(0, 10) !== u.date) fields.push('日期');
    if (Number(db.status) !== 1) return { category: 'fix', up: u, db: toDb(db), fields: ['状态(' + db.status + ')', ...fields] };
    if (fields.length) return { category: 'changed', up: u, db: toDb(db), fields };
    return { category: 'same', up: u, db: toDb(db), fields: [] };
  });

  const summary = items.reduce<Record<string, number>>((s, i) => ({ ...s, [i.category]: (s[i.category] ?? 0) + 1 }), {});
  return { game, count, fetchedMs: ms, upstreamCount: records.length, items, summary };
}

function toDb(r: any) {
  return {
    id: Number(r.id), numbers: r.numbers, zodiacs: r.zodiacs, colors: r.colors, wuxings: r.wuxings,
    status: Number(r.status), draw_date: String(r.draw_date).slice(0, 10),
  };
}

// 写入：只写入用户勾选的期（服务端重新拉取并重新比对，不信任前端传来的数据）
export async function applyDiff(keys: string[], game = SYNC_CONFIG.game, base = SYNC_CONFIG.hosts[0].url) {
  const cmp = await compareRecent(game, SYNC_CONFIG.recentCount, base);
  const want = new Set(keys);
  const results: { key: string; ok: boolean; action?: string; message: string }[] = [];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const it of cmp.items) {
      if (!want.has(it.up.key)) continue;
      const u = it.up;
      if (it.category === 'same') { results.push({ key: u.key, ok: true, action: '跳过', message: '已与上游一致' }); continue; }
      if (it.category === 'error') { results.push({ key: u.key, ok: false, message: u.error ?? '数据异常' }); continue; }
      if (u.numbers.length !== 7) { results.push({ key: u.key, ok: false, message: '号码不是 7 个' }); continue; }

      if (it.category === 'new') {
        // 检查上游 id 是否与已有记录冲突
        const [clash] = await conn.query('SELECT draw_year, issue_number FROM draw_history WHERE id=? LIMIT 1', [u.id]);
        if ((clash as any[]).length) { results.push({ key: u.key, ok: false, message: `id ${u.id} 已被其它期占用，已跳过` }); continue; }
        await conn.query(
          `INSERT INTO draw_history (id, draw_year, issue_number, draw_date, week_day, lunar_year, numbers, zodiacs, colors, wuxings, status, remark)
           VALUES (?,?,?,?,?,?,?,?,?,?,1,NULL)`,
          [u.id, u.year, u.issue, u.date, u.week_day, u.lunar_year, JSON.stringify(u.numbers),
           JSON.stringify(u.zodiacs), JSON.stringify(u.colors), u.wuxings ? JSON.stringify(u.wuxings) : null]);
        results.push({ key: u.key, ok: true, action: '新增', message: '已新增' });
      } else {
        // changed / fix：更新已有记录（保留原 id）
        await conn.query(
          `UPDATE draw_history SET draw_date=?, week_day=?, lunar_year=?, numbers=?, zodiacs=?, colors=?, wuxings=?, status=1, remark=NULL
            WHERE draw_year=? AND issue_number=?`,
          [u.date, u.week_day, u.lunar_year, JSON.stringify(u.numbers), JSON.stringify(u.zodiacs),
           JSON.stringify(u.colors), u.wuxings ? JSON.stringify(u.wuxings) : null, u.year, u.issue]);
        results.push({ key: u.key, ok: true, action: it.category === 'fix' ? '修复' : '更新', message: '已更新' });
      }
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return results;
}

export const CATEGORY_LABEL: Record<Category, string> = {
  new: '新增', changed: '有差异', fix: '异常待修复', same: '一致', error: '无法入库',
};
