import { query } from '@/lib/db';
import { orderIn, TYPE_ORDER } from '@/lib/platform';
import { dayNavData, issueFor } from '@/lib/daynav';
import { sameDayLastMonth, addDays, isDate } from '@/lib/dates';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 生肖提取器：选定某一天 + 分组(8-9肖 / 4-6-7肖 / 其它预测)，把当天各平台栏目汇总成一张表
const GROUPS: { key: string; sheets: string[]; order: string[] }[] = [
  { key: '8-9肖', sheets: ['9肖-精选版', '9肖-普通版01', '9肖-普通版02'], order: ['9肖', '8肖'] },
  { key: '4-6-7肖', sheets: ['4肖6肖7肖'], order: ['7肖', '6肖', '4肖'] },
  { key: '其它预测', sheets: ['其它预测'], order: ['波色', '4肖', '2肖', '家野', '大小', '单双'] },
];
// 其它预测里的 4肖/2肖 实际是"杀"某几肖
const isKill = (sheet: string, t: string) => sheet === '其它预测' && (t === '4肖' || t === '2肖');

type Cnt = { hit: number; miss: number; rate: number | null };
const r2 = (n: number) => Math.round(n * 100) / 100;
const toCnt = (hit: number, miss: number): Cnt => ({ hit, miss, rate: hit + miss ? r2((hit / (hit + miss)) * 100) : null });

export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['platform.extract']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const focus = sp.get('focus') === '1';
    const all = sp.get('all') === '1';
    const typeParam = str(sp.get('type'), 20);
    let group = GROUPS.find((g) => g.key === sp.get('group')) ?? GROUPS[0];
    // 选了具体类型时，用包含该类型的分组（日期导航仍按该分组的 sheet）
    if (typeParam) group = GROUPS.find((g) => g.order.includes(typeParam)) ?? group;
    const nav = await dayNavData(group.sheets, { usePlatformSheet: true, allSheets: true });
    const latest = (await query<any>('SELECT MAX(draw_date) d FROM prediction_record WHERE deleted_at IS NULL'))[0]?.d as string | null;
    const date = isDate(sp.get('date')) ? (sp.get('date') as string) : latest;
    const tabCounts: Record<string, number> = {};
    if (!date) return json({ date: null, group: group.key, ...nav, tabCounts, focusCount: 0, rows: [] });

    const monthStart = `${date.slice(0, 7)}-01`;          // 比例/命中：当月 1 日 ~ 前一天
    const winStart = sameDayLastMonth(date);              // 上月：前 30 天窗口，如 11-10 → 10-10 ~ 11-09
    const yesterday = addDays(date, -1);

    // 当天各分组条数（tab 角标）；分类以 platform_info 当前值为准
    const tc = await query<any>(
      `SELECT COALESCE(i.source_sheet, p.source_sheet) s, COUNT(*) n
         FROM prediction_record p LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
        WHERE p.draw_date = ? AND p.deleted_at IS NULL AND (i.id IS NULL OR i.plat_status = 1)
          ${focus ? 'AND i.plat_focus = 1' : ''}
          ${typeParam ? 'AND p.predict_type = ?' : ''}
        GROUP BY COALESCE(i.source_sheet, p.source_sheet)`, [date, ...(typeParam ? [typeParam] : [])]);
    GROUPS.forEach((g) => { tabCounts[g.key] = tc.filter((r) => g.sheets.includes(r.s)).reduce((a, r) => a + Number(r.n), 0); });

    // 当天预测
    const recs = await query<any>(
      `SELECT p.id, COALESCE(i.source_sheet, p.source_sheet) AS source_sheet, p.issue_number, p.predict_type, p.platform_id, p.platform_name, p.channel_name,
              p.prediction_content, p.killed_content, i.plat_sort_no sort_no, i.plat_web_url web_url, p.url_display url_display, p.url_target url_target
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
       WHERE p.deleted_at IS NULL AND p.draw_date = ?
         ${all ? '' : 'AND COALESCE(i.source_sheet, p.source_sheet) IN (?)'}
         AND (i.id IS NULL OR i.plat_status = 1)
         ${focus ? 'AND i.plat_focus = 1' : ''}
         ${typeParam ? 'AND p.predict_type = ?' : ''}
       ORDER BY p.id`, all ? [date, ...(typeParam ? [typeParam] : [])] : [date, group.sheets, ...(typeParam ? [typeParam] : [])]);
    const iss = await issueFor(date);

    // 栏目（按 platform_id）；类型顺序固定，类型内按首次出现顺序
    const chans = new Map<number, { id: number; type: string; sheet: string; platform: string; name: string; first: number; sortNo: number | null }>();
    for (const r of recs) if (!chans.has(r.platform_id)) chans.set(r.platform_id, { id: r.platform_id, type: r.predict_type, sheet: r.source_sheet, platform: r.platform_name, name: r.channel_name ?? '', first: r.id, sortNo: r.sort_no == null ? null : Number(r.sort_no) });
    const orderList = all ? TYPE_ORDER : group.order;
    const list = [...chans.values()].sort((a, b) =>
      orderIn(orderList, a.type) - orderIn(orderList, b.type)
      || (a.sortNo == null ? 1 : 0) - (b.sortNo == null ? 1 : 0)
      || (a.sortNo ?? 0) - (b.sortNo ?? 0)
      || a.first - b.first);
    if (!list.length) return json({ date, group: all ? 'all' : group.key, ...nav, tabCounts, issue: iss.issue, hasDraw: iss.hasDraw, rows: [] });
    const ids = list.map((c) => c.id);

    // 已结算历史：覆盖「上月窗口」与「当月」二者中较早的起点，一次取出
    const from = winStart < monthStart ? winStart : monthStart;
    const hist = await query<any>(
      `SELECT platform_id pid, DATE_FORMAT(draw_date,'%Y-%m-%d') d, hit_result h FROM prediction_record
       WHERE deleted_at IS NULL AND platform_id IN (?) AND draw_date >= ? AND draw_date < ? AND hit_result IN ('命中','未命中')
         AND prediction_content NOT IN ('不确定','不明确')
       ORDER BY platform_id, draw_date, id`, [ids, from, date]);
    const byPid = new Map<number, { d: string; h: string }[]>();
    hist.forEach((r) => { const a = byPid.get(r.pid) ?? []; a.push({ d: r.d, h: r.h }); byPid.set(r.pid, a); });
    // 「是否上车」需要往前看 7 期，当月初的数据可能不够，单独取每个栏目最近 7 条（不限月份）
    const recent = await query<any>(
      `SELECT pid, d, h FROM (
         SELECT platform_id pid, DATE_FORMAT(draw_date,'%Y-%m-%d') d, hit_result h,
                ROW_NUMBER() OVER (PARTITION BY platform_id ORDER BY draw_date DESC, id DESC) rn
         FROM prediction_record WHERE deleted_at IS NULL AND platform_id IN (?) AND draw_date < ? AND hit_result IN ('命中','未命中')
           AND prediction_content NOT IN ('不确定','不明确')) t
       WHERE rn <= 7 ORDER BY pid, d`, [ids, date]);
    const lastN = new Map<number, { d: string; h: string }[]>();
    recent.forEach((r) => { const a = lastN.get(r.pid) ?? []; a.push({ d: r.d, h: r.h }); lastN.set(r.pid, a); });

    const info = await query<any>(
      'SELECT id, plat_remark, plat_reminder, plat_hist_max_hit, plat_hist_max_miss FROM platform_info WHERE id IN (?) AND deleted_at IS NULL', [ids]);
    const infoById = new Map<number, any>(info.map((r) => [r.id, r]));

    // 上一期 = 开奖库里所选日期之前最近一期（用于「上期结果」取同一天的记录）
    const prev = (await query<any>('SELECT DATE_FORMAT(draw_date,\'%Y-%m-%d\') d, issue_number i FROM draw_history WHERE status = 1 AND draw_date < ? ORDER BY draw_date DESC, id DESC LIMIT 1', [date]))[0];
    const prevDate: string = prev?.d ?? yesterday;
    const prevIssue: string = prev?.i ?? '';

    const seq = new Map<string, number>();
    const rows = list.map((c) => {
      const h = byPid.get(c.id) ?? [];
      const cnt = (a: string, b: string) => { let x = 0, y = 0; h.forEach((r) => { if (r.d >= a && r.d <= b) (r.h === '命中' ? x++ : y++); }); return toCnt(x, y); };
      const cur = cnt(monthStart, yesterday);   // 当月（截至前一天）
      const last = cnt(winStart, yesterday);    // 前 30 天窗口
      // 上期结果：前一期的记录；没有则「无数据」
      const prevRec = [...h].reverse().find((r) => r.d === prevDate);
      const prevRes = prevRec ? prevRec.h : '无数据';
      // 是否上车：前 7 期（不足 7 期按实际）全命中 → 开车中；最近连续未命中 → N断；否则不统计
      const seq7 = lastN.get(c.id) ?? [];
      let ride = '不统计';
      if (seq7.length) {
        if (seq7.length >= 7 && seq7.every((x) => x.h === '命中')) ride = '开车中';
        else {
          let n = 0;
          for (let i = seq7.length - 1; i >= 0 && seq7[i].h === '未命中'; i--) n++;
          if (n > 0) ride = `${n}断`;
        }
      }
      const todayRec = recs.find((r) => r.platform_id === c.id);
      const idx = (seq.get(c.type) ?? 0) + 1; seq.set(c.type, idx);
      const pi = infoById.get(c.id);
      const kill = isKill(c.sheet, c.type);
      return {
        id: c.id, type: c.type, label: kill ? `杀${c.type}` : c.type, kill, group: orderList.indexOf(c.type) + 1, idx,
        platform: c.platform, name: c.name, webUrl: todayRec?.web_url || todayRec?.url_target || todayRec?.url_display || null, cur, last, prevRes, ride,
        issue: todayRec ? todayRec.issue_number : null,
        content: todayRec ? (kill ? (todayRec.killed_content ?? '') : todayRec.prediction_content) : null,
        remark: pi?.plat_remark ?? null, reminder: pi?.plat_reminder ?? null, histHit: pi?.plat_hist_max_hit ?? null, histMiss: pi?.plat_hist_max_miss ?? null,
      };
    });
    const [focusRow] = await query<any>(
      `SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1`,
    );
    return json({ date, group: all ? 'all' : group.key, ...nav, tabCounts, focusCount: Number(focusRow?.n ?? 0),
      issue: iss.issue, hasDraw: iss.hasDraw, prevIssue, prevDate,
      multiType: new Set(list.map((c) => c.type)).size > 1, rows });
  } catch (e) { return errorJson(e); }
}
