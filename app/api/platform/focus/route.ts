import { query } from '@/lib/db';
import { dayNavData, issueFor } from '@/lib/daynav';
import { SHEET_ORDER } from '@/lib/platform';
import { isDate } from '@/lib/dates';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth, requireApiAuthAll } from '@/lib/auth/guard';
import { ZODS, attributeBoard, repeatStats, streakOf, type SpecialDraw } from '@/lib/analysis/focus';

export const runtime = 'nodejs';

// 重点推荐：按页内 Tab 返回数据（stats / ride / view 的公共头部）
const TYPES = ['9肖', '8肖', '7肖', '6肖', '4肖'];
const TAB_CODES = {
  stats: 'platform.focus.stats',
  ride: 'platform.focus.ride',
  view: 'platform.focus.view',
} as const;
type TabKey = keyof typeof TAB_CODES;

const zodsIn = (s: string) => {
  const out: string[] = [];
  for (const c of s) if (ZODS.includes(c) && !out.includes(c)) out.push(c);
  return out;
};

const zeroVotes = () => Object.fromEntries(ZODS.map((z) => [z, 0]));
const EMPTY_REPEAT = {
  count: 0, pct: 0, sinceLast: null, lastDate: null, lastZodiac: null,
  gapAvg: null, gapMedian: null, gapMax: null, gapMaxDate: null,
  maxRun: 0, maxRunZodiac: null, maxRunDate: null, recent: [] as any[],
};

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const tab = (sp.get('tab') ?? 'stats') as TabKey;
    if (!(tab in TAB_CODES)) return json({ error: '未知的 tab' }, 400);

    // stats 允许被「重点关注·系统版」复用（system.insights.calendar）；
    // 其它 tab 仍要求页面权限 + 页内 Tab 权限。
    const auth = tab === 'stats'
      ? await requireApiAuth(['platform.focus.stats', 'system.insights.calendar'])
      : await requireApiAuthAll(['platform.focus', TAB_CODES[tab]]);
    if (!auth.ok) return auth.res;

    const want = sp.get('date') ?? '';
    const latest = (await query<any>(
      `SELECT MAX(p.draw_date) d FROM prediction_record p
         LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
        WHERE p.deleted_at IS NULL AND COALESCE(i.source_sheet, p.source_sheet) <> '其它预测'
         AND p.predict_type IN (?) AND p.prediction_content <> '' AND (i.id IS NULL OR i.plat_status = 1)`, [TYPES]))[0]?.d as string | null;
    const date = isDate(want) ? want : latest;
    if (!date) {
      return json({
        tab, date: null, latest: null, nav: null, issue: null, hasDraw: false, drawCount: 0, month: '',
        monthDraws: [], board: [], repeat: EMPTY_REPEAT, channels: [], consensus: { voters: 0, votes: zeroVotes() },
      });
    }

    const month = date.slice(0, 7);
    const iss = await issueFor(date);
    const nav = (tab === 'view' || sp.get('nav') === '0') ? undefined : await dayNavData(SHEET_ORDER, {
      nonEmpty: true, types: TYPES, excludeSheets: ['其它预测'], usePlatformSheet: true,
    });

    if (tab === 'stats') {
      // 开奖：截至所选日期之前的全部特码
      const ds = await query<any>(
        `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i, special_number n, special_zodiac z, special_color c, special_wuxing w
           FROM draw_history WHERE status = 1 AND draw_date < ? ORDER BY draw_date, id`, [date]);
      const draws: SpecialDraw[] = ds.map((r) => ({ date: r.d, issue: r.i, num: Number(r.n), zodiac: r.z, color: r.c, wuxing: r.w }));
      const board = attributeBoard(draws, month);
      const repeat = repeatStats(draws);
      return json({
        tab, date, latest, nav, issue: iss.issue, hasDraw: iss.hasDraw, drawCount: draws.length, month,
        monthDraws: draws.filter((d) => d.date.startsWith(month)).map((d) => ({ date: d.date, issue: d.issue, num: d.num, zodiac: d.zodiac, color: d.color })),
        board, repeat,
        channels: [], consensus: { voters: 0, votes: zeroVotes() },
      });
    }

    if (tab === 'ride') {
      const drawCount = Number((await query<any>(
        'SELECT COUNT(*) n FROM draw_history WHERE status = 1 AND draw_date < ?', [date]))[0]?.n ?? 0);

      // 当日各渠道（非杀肖，4/6/7/8/9 肖）
      const today = await query<any>(
        `SELECT p.platform_id pid, p.predict_type t, p.platform_name p, p.channel_name c, p.prediction_content content,
                i.plat_focus focus
           FROM prediction_record p
           LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
          WHERE p.deleted_at IS NULL AND p.draw_date = ? AND COALESCE(i.source_sheet, p.source_sheet) <> '其它预测'
            AND p.predict_type IN (?) AND p.prediction_content REGEXP '[鼠牛虎兔龙蛇马羊猴鸡狗猪]'
            AND (i.id IS NULL OR i.plat_status = 1) ORDER BY p.id`, [date, TYPES]);
      const chans = new Map<number, any>();
      for (const r of today) if (r.pid && !chans.has(r.pid)) chans.set(r.pid, r);
      const ids = [...chans.keys()];
      const hist = ids.length ? await query<any>(
        `SELECT platform_id pid, hit_result h, prediction_content c FROM prediction_record
          WHERE deleted_at IS NULL AND platform_id IN (?) AND draw_date < ? AND hit_result IN ('命中','未命中','待开奖')
          ORDER BY platform_id, draw_date, id`, [ids, date]) : [];
      const seqBy = new Map<number, (boolean | null)[]>();
      hist.forEach((r) => {
        const a = seqBy.get(r.pid) ?? [];
        const placeholder = String(r.c ?? '').trim() === '不确定' || String(r.c ?? '').trim() === '不明确';
        a.push(placeholder || r.h === '待开奖' ? null : r.h === '命中');
        seqBy.set(r.pid, a);
      });

      const riskRows = ids.length ? await query<any>('SELECT id, ai_04_fengxian_dengji risk, plat_sort_no sort_no FROM platform_info WHERE id IN (?)', [ids]) : [];
      const riskBy = new Map<number, { risk: string | null; sortNo: number | null }>(riskRows.map((x) => [x.id, { risk: x.risk, sortNo: x.sort_no == null ? null : Number(x.sort_no) }]));
      const channels = [...chans.values()].map((c) => {
        const info = riskBy.get(c.pid);
        return {
          id: c.pid, type: c.t, platform: c.p, channel: c.c ?? '', risk: info?.risk ?? null,
          sortNo: info?.sortNo ?? null, focus: Number(c.focus) === 1, content: c.content,
          ...streakOf(seqBy.get(c.pid) ?? []),
        };
      }).sort((a, b) =>
        (a.sortNo == null ? 1 : 0) - (b.sortNo == null ? 1 : 0)
        || (a.sortNo ?? 0) - (b.sortNo ?? 0)
        || a.id - b.id);

      // 9肖共识：每个渠道只计一票
      const votes: Record<string, number> = Object.fromEntries(ZODS.map((z) => [z, 0]));
      const seen = new Set<number>();
      for (const r of today) {
        if (r.t !== '9肖' || seen.has(r.pid)) continue;
        seen.add(r.pid);
        zodsIn(r.content).forEach((z) => { votes[z]++; });
      }

      return json({
        tab, date, latest, nav, issue: iss.issue, hasDraw: iss.hasDraw, drawCount, month,
        monthDraws: [], board: [], repeat: EMPTY_REPEAT,
        channels, consensus: { voters: seen.size, votes },
      });
    }

    // tab === 'view'：只返回公共信息；具体内容由 /api/platform/focus/view 提供
    return json({
      tab, date, latest, nav: undefined, issue: iss.issue, hasDraw: iss.hasDraw, drawCount: 0, month,
      monthDraws: [], board: [], repeat: EMPTY_REPEAT, channels: [], consensus: { voters: 0, votes: zeroVotes() },
    });
  } catch (e) {
    return errorJson(e);
  }
}
