import { query } from '@/lib/db';
import { derive } from '@/lib/attrs';
import { SHEET_ORDER, TYPE_ORDER, orderIn } from '@/lib/platform';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { cached } from '@/lib/cache';

// 平台预测（按月）：某分类(sheet) 某月，每个预测类型一个块，每块内每个栏目一组列
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['platform.monthly']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const type = sp.get('type') ?? '';
    const focus = sp.get('focus') === '1';
    const all = sp.get('all') === '1';
    // 分类列表与可选月份 60s 缓存（低频变化）；用 p.draw_date 直接派生，避免 JOIN draw_history + DATE_FORMAT 全表扫
    const sheets = await cached('monthly:sheets', 60_000, async () => {
      const sheetRows = await query<any>(
        `SELECT DISTINCT COALESCE(i.source_sheet, p.source_sheet) s
           FROM prediction_record p LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
          WHERE p.deleted_at IS NULL AND (i.id IS NULL OR i.plat_status = 1)`);
      return sheetRows.map((r) => r.s as string).sort((a, b) => orderIn(SHEET_ORDER, a) - orderIn(SHEET_ORDER, b));
    });
    const sheet = type || focus || all ? '' : (sheets.includes(sp.get('sheet') ?? '') ? (sp.get('sheet') as string) : sheets[0]);

    const months = await cached(`monthly:months:${all ? 'all' : focus ? 'focus' : type || sheet}`, 60_000, async () => {
      const cond = type ? 'AND p.predict_type = ?' : focus || all ? '' : 'AND COALESCE(i.source_sheet, p.source_sheet) = ?';
      const params = type ? [type] : focus || all ? [] : [sheet];
      const monthRows = await query<any>(
        `SELECT DISTINCT DATE_FORMAT(p.draw_date,'%Y-%m') ym
           FROM prediction_record p
           LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
          WHERE p.deleted_at IS NULL AND (i.id IS NULL OR i.plat_status = 1)
            ${cond}
            ${focus ? 'AND i.plat_focus = 1' : ''}
          ORDER BY ym DESC`, params);
      return monthRows.map((r) => r.ym as string);
    });
    const month = months.includes(sp.get('month') ?? '') ? (sp.get('month') as string) : months[0];
    if (!month) return json({ sheets, sheet, type, months, month: null, rows: [], blocks: [], days: 0, focusCount: 0 });

    const [y, m] = month.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    // 月份范围（可走 draw_date 索引，替代 DATE_FORMAT 包裹列）
    const from = `${month}-01`;
    const toDate = new Date(y, m, 1); // 下月 1 天
    const to = `${toDate.getFullYear()}-${String(toDate.getMonth() + 1).padStart(2, '0')}-01`;

    const draws = await query<any>(
      `SELECT draw_year, issue_number, draw_date, special_number, special_zodiac, special_color, special_wuxing
       FROM draw_history WHERE status = 1 AND draw_date >= ? AND draw_date < ? ORDER BY draw_date, id`, [from, to]);
    const rows: any[] = draws.map((d) => {
      const a = derive(d);
      return { key: `${d.draw_year}-${d.issue_number}`, date: d.draw_date, issue: d.issue_number, tema: a.tema, tx: a.tx, bose: a.bose, dx: a.dx, ds: a.ds };
    });

    const plats = await query<any>(
      `SELECT id, plat_name, plat_predict_name, plat_type, source_sheet, plat_web_url, plat_url_display,
              plat_remark, plat_sort_no
         FROM platform_info
        WHERE deleted_at IS NULL AND plat_status = 1
          ${type ? 'AND plat_type = ?' : focus ? 'AND plat_focus = 1' : all ? '' : 'AND source_sheet = ?'}
        ORDER BY (plat_sort_no IS NULL), plat_sort_no, id`,
      type ? [type] : focus || all ? [] : [sheet],
    );

    const recs = await query<any>(
      `SELECT p.id, p.platform_id, p.draw_year, p.issue_number, p.draw_date, p.predict_type, p.platform_name, p.channel_name, p.url_display, p.url_target,
              p.remark, p.prediction_content, p.killed_content, p.hit_result, i.plat_web_url web,
              COALESCE(i.source_sheet, p.source_sheet) AS source_sheet
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
       WHERE p.deleted_at IS NULL AND p.draw_date >= ? AND p.draw_date < ?
         ${type ? 'AND p.predict_type = ?' : focus || all ? '' : 'AND COALESCE(i.source_sheet, p.source_sheet) = ?'}
         ${focus ? 'AND i.plat_focus = 1' : ''}
         AND (i.id IS NULL OR i.plat_status = 1)
       ORDER BY (i.plat_sort_no IS NULL), i.plat_sort_no, p.id`,
      type ? [from, to, type] : focus || all ? [from, to] : [from, to, sheet]);

    // 有预测、但当天尚未开奖（如今日待开奖）时 draw_history 没有对应行；
    // 按预测记录的日期/期号补占位行，页面才能把预测内容渲染出来（开奖字段留空）。
    const seenKeys = new Set(rows.map((r) => r.key));
    for (const r of recs) {
      if (!r.draw_date || r.draw_year == null || !r.issue_number) continue;
      const key = `${r.draw_year}-${r.issue_number}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      rows.push({ key, date: r.draw_date, issue: r.issue_number, tema: null, tx: '', bose: '', dx: '', ds: '' });
    }
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.issue).localeCompare(String(b.issue)));

    // 栏目列 = 平台信息里当前范围内的所有启用平台 ∪ 该月已有预测记录。
    // 这样平台信息新增/调整后，即使当月还没有预测，平台预测也能看到这些平台（单元格留空）。
    type Ch = {
      key: string; platformId: number | null; platform: string; channel: string | null;
      web: string | null; url: string | null; urlTarget: string | null; remark: string | null;
      sheet: string | null; sortNo: number | null; pid: number | null;
    };
    const ckOf = (pid: unknown, pname: string, cname: string | null) => `${pid ?? ''}|${pname}|${cname ?? ''}`;
    const rawBlocks = new Map<string, Map<string, Ch>>();
    const blockOf = (t: string) => {
      let m = rawBlocks.get(t);
      if (!m) { m = new Map<string, Ch>(); rawBlocks.set(t, m); }
      return m;
    };
    for (const p of plats) {
      const key = ckOf(p.id, p.plat_name, p.plat_predict_name);
      const m = blockOf(p.plat_type);
      if (!m.has(key)) m.set(key, {
        key, platformId: Number(p.id), platform: p.plat_name, channel: p.plat_predict_name,
        web: p.plat_web_url, url: p.plat_url_display, urlTarget: null, remark: p.plat_remark,
        sheet: p.source_sheet, sortNo: p.plat_sort_no == null ? null : Number(p.plat_sort_no), pid: Number(p.id),
      });
    }
    const platById = new Map<number, any>(plats.map((p) => [Number(p.id), p]));
    for (const r of recs) {
      const key = ckOf(r.platform_id, r.platform_name, r.channel_name);
      const m = blockOf(r.predict_type);
      if (!m.has(key)) {
        const pi = r.platform_id == null ? null : platById.get(Number(r.platform_id));
        m.set(key, {
          key, platformId: r.platform_id == null ? null : Number(r.platform_id), platform: r.platform_name,
          channel: r.channel_name, web: r.web, url: r.url_display, urlTarget: r.url_target, remark: r.remark,
          sheet: r.source_sheet, sortNo: pi?.plat_sort_no == null ? null : Number(pi.plat_sort_no), pid: r.platform_id,
        });
      }
    }

    type Block = { type: string; channels: Ch[]; chIdx: Map<string, number>; cells: Record<string, any[]>; hasKilled: boolean };
    const blocks = new Map<string, Block>();
    for (const [t, m] of rawBlocks) {
      const channels = [...m.values()].sort((a, b) =>
        ((a.sortNo == null ? 1 : 0) - (b.sortNo == null ? 1 : 0)) ||
        ((a.sortNo ?? 0) - (b.sortNo ?? 0)) ||
        ((a.platformId ?? 0) - (b.platformId ?? 0)) ||
        String(a.platform).localeCompare(String(b.platform), 'zh'));
      const chIdx = new Map<string, number>();
      channels.forEach((c, i) => chIdx.set(c.key, i));
      blocks.set(t, { type: t, channels, chIdx, cells: {}, hasKilled: false });
    }
    for (const r of recs) {
      const b = blocks.get(r.predict_type);
      if (!b) continue;
      const i = b.chIdx.get(ckOf(r.platform_id, r.platform_name, r.channel_name));
      if (i === undefined) continue;
      if (r.killed_content) b.hasKilled = true;
      b.cells[`${r.draw_year}-${r.issue_number}|${i}`] = [r.prediction_content, r.killed_content, r.hit_result];
    }
    const out = [...blocks.values()]
      .sort((a, b) => orderIn(TYPE_ORDER, a.type) - orderIn(TYPE_ORDER, b.type))
      .map(({ type, channels, cells, hasKilled }) => ({ type, channels, cells, hasKilled }));

    const [focusRow] = await query<any>(
      `SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1`,
    );
    return json({ sheets, sheet, type, all, months, month, days, rows, blocks: out, focusCount: Number(focusRow?.n ?? 0) });
  } catch (e) { return errorJson(e); }
}
