import { query } from '@/lib/db';
import { SHEET_ORDER, TYPE_ORDER, orderIn } from '@/lib/platform';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { cached } from '@/lib/cache';
import { isPlaceholderContent } from '@/lib/predictionValidate';

type Cnt = { hit: number; miss: number };
const rate = (c: Cnt) => (c.hit + c.miss ? (c.hit / (c.hit + c.miss)) * 100 : null);
const r2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

// 平台排行分析：每个栏目的历史连中/连断、月均命中率、排行、波动幅度，以及逐月命中/未命中。
// 同一栏目可能在不同分类(sheet)之间转移，因此按「类型+平台+栏目」整体统计，
// 在它出现过的每个分类下都展示完整月份数据。
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['platform.rank']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const type = sp.get('type') ?? '';
    const focus = sp.get('focus') === '1';
    const all = sp.get('all') === '1';
    // 整体统计对所有用户相同且需全表扫描（连中/连断需逐期序列），按所选 sheet 缓存 60s
    return json(await cached(`rank:${all ? 'all' : sp.get('sheet') ?? ''}:${type}:${focus ? 1 : 0}`, 60_000, async () => {
    // 栏目在各分类中的出现顺序（用于分类归属和【NN】序号）；排序号在 JS 里按 platform_info 映射
    const chanRows = await query<any>(
      `SELECT COALESCE(i.source_sheet, p.source_sheet) s, p.predict_type t, p.platform_name pl, IFNULL(p.channel_name,'') ch, MIN(p.id) mid
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
       WHERE p.deleted_at IS NULL AND (i.id IS NULL OR i.plat_status = 1)
         ${focus ? 'AND i.plat_focus = 1' : ''}
         ${type ? 'AND p.predict_type = ?' : ''}
       GROUP BY COALESCE(i.source_sheet, p.source_sheet), p.predict_type, p.platform_name, p.channel_name`,
      ...(type ? [[type]] as any : []));
    const sortRows = await query<any>('SELECT plat_name, plat_predict_name, plat_sort_no FROM platform_info WHERE deleted_at IS NULL');
    const sortMap = new Map<string, number>(
      sortRows.filter((r) => r.plat_sort_no != null).map((r) => [`${r.plat_name}\u0001${r.plat_predict_name ?? ''}`, Number(r.plat_sort_no)]),
    );
    chanRows.sort((a, b) => {
      const as = sortMap.get(`${a.pl}\u0001${a.ch}`);
      const bs = sortMap.get(`${b.pl}\u0001${b.ch}`);
      if (as == null && bs == null) return a.mid - b.mid;
      if (as == null) return 1;
      if (bs == null) return -1;
      return as - bs || a.mid - b.mid;
    });
    // 已开奖的预测（命中/未命中），按开奖顺序；prediction_record 自带 draw_date，不需要再 JOIN draw_history
    const recs = await query<any>(
      `SELECT p.predict_type t, p.platform_name pl, IFNULL(p.channel_name,'') ch, p.hit_result h,
              p.prediction_content c, DATE_FORMAT(p.draw_date,'%Y-%m') ym
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
       WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中','待开奖')
         AND (i.id IS NULL OR i.plat_status = 1)
         ${focus ? 'AND i.plat_focus = 1' : ''}
         ${type ? 'AND p.predict_type = ?' : ''}
       ORDER BY p.draw_date, p.id`, ...(type ? [[type]] as any : []));

    const sheets: string[] = [...new Set<string>(chanRows.map((r) => r.s))].sort((a, b) => orderIn(SHEET_ORDER, a) - orderIn(SHEET_ORDER, b));
    const sheet = type || all ? '' : (sheets.includes(sp.get('sheet') ?? '') ? (sp.get('sheet') as string) : sheets[0]);

    type Ch = { t: string; platform: string; channel: string; months: Map<string, Cnt>; maxHit: number; maxMiss: number; curHit: number; curMiss: number };
    const key = (t: string, pl: string, ch: string) => `${t}\u0001${pl}\u0001${ch}`;
    const chans = new Map<string, Ch>();
    for (const r of chanRows) {
      const k = key(r.t, r.pl, r.ch);
      if (!chans.has(k)) chans.set(k, { t: r.t, platform: r.pl, channel: r.ch, months: new Map(), maxHit: 0, maxMiss: 0, curHit: 0, curMiss: 0 });
    }
    for (const r of recs) {
      const c = chans.get(key(r.t, r.pl, r.ch));
      if (!c) continue;
      if (isPlaceholderContent(r.c)) {
        // 占位中断连中；连断忽略，不累计
        c.curHit = 0;
        continue;
      }
      if (r.h === '待开奖') continue;
      const mc = c.months.get(r.ym) ?? { hit: 0, miss: 0 };
      if (r.h === '命中') {
        mc.hit++; c.curHit++; c.curMiss = 0;
        if (c.curHit > c.maxHit) c.maxHit = c.curHit;
      } else if (r.h === '未命中') {
        mc.miss++; c.curMiss++; c.curHit = 0;
        if (c.curMiss > c.maxMiss) c.maxMiss = c.curMiss;
      }
      c.months.set(r.ym, mc);
    }

    // 月均命中率、波动幅度；排行在“同一预测类型”的全部栏目中比较
    const stat = new Map<Ch, { avg: number | null; swing: number | null }>();
    for (const c of chans.values()) {
      const rs = [...c.months.values()].map(rate).filter((x): x is number => x !== null);
      stat.set(c, rs.length ? { avg: rs.reduce((a, b) => a + b, 0) / rs.length, swing: Math.max(...rs) - Math.min(...rs) } : { avg: null, swing: null });
    }
    const rankOf = new Map<Ch, number>();
    for (const t of new Set([...chans.values()].map((c) => c.t))) {
      [...chans.values()].filter((c) => c.t === t && stat.get(c)!.avg !== null)
        .sort((a, b) => stat.get(b)!.avg! - stat.get(a)!.avg!)
        .forEach((c, i) => rankOf.set(c, i + 1));
    }

    // 当前分类下出现过的栏目；序号 = 该分类内、同类型下按首次出现的顺序
    const seq = new Map<string, number>();
    const mine: { c: Ch; idx: number }[] = [];
    for (const r of chanRows) {
      if (type ? r.t !== type : all ? false : r.s !== sheet) continue;
      const idx = (seq.get(r.t) ?? 0) + 1;
      seq.set(r.t, idx);
      mine.push({ c: chans.get(key(r.t, r.pl, r.ch))!, idx });
    }
    const months = [...new Set(mine.flatMap(({ c }) => [...c.months.keys()]))].sort().reverse();

    const groups = [...new Set(mine.map(({ c }) => c.t))].sort((a, b) => orderIn(TYPE_ORDER, a) - orderIn(TYPE_ORDER, b)).map((t) => ({
      type: t,
      rows: mine.filter(({ c }) => c.t === t).sort((a, b) => a.idx - b.idx).map(({ c, idx }) => ({
        idx, platform: c.platform, channel: c.channel,
        maxHit: c.maxHit, maxMiss: c.maxMiss,
        avg: r2(stat.get(c)!.avg), swing: r2(stat.get(c)!.swing), rank: rankOf.get(c) ?? null,
        months: Object.fromEntries([...c.months.entries()].map(([ym, v]) => [ym, { hit: v.hit, miss: v.miss, rate: r2(rate(v)) }])),
      })),
    }));

    const [focusRow] = await query<any>(
      `SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1`,
    );
    return { sheets, sheet, type, all, months, groups, focusCount: Number(focusRow?.n ?? 0) };
    }));
  } catch (e) { return errorJson(e); }
}
