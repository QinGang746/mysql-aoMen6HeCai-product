// 挂起区列表：按 sheet / type 分块，结构对齐 /api/platform/monthly（前端用同款宽表布局展示）
// query: sheet=（缺省取第一个有数据的 sheet）
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { FOCUS_TAB, ALL_TAB, PLATFORM_TYPE_TABS } from '@/lib/platform';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.autofetch.monitor']);
  if (!auth.ok) return auth.res;

  // 未落库的挂起记录（按 sheet 分组时统计各 sheet 数量）；名称/分类以 platform_info 当前值为准
  const all = await query<any>(
    `SELECT pp.*, COALESCE(i.plat_name, pp.platform_name) platform_name,
            COALESCE(i.plat_predict_name, pp.channel_name) channel_name,
            COALESCE(i.source_sheet, pp.source_sheet) source_sheet,
            COALESCE(i.plat_url_name, pp.channel_url_name) channel_url_name,
            i.plat_focus,
            DATE_FORMAT(pp.first_seen_at,'%Y-%m-%d %H:%i') seen
       FROM conf_fetch_pending pp
       LEFT JOIN platform_info i ON i.id = pp.platform_id AND i.deleted_at IS NULL
      WHERE pp.flushed_at IS NULL AND (i.id IS NULL OR i.plat_status = 1)
      ORDER BY pp.draw_year DESC, pp.draw_no DESC, pp.id`,
  );
  const [flushCnt] = await query<{ n: number }>(`SELECT COUNT(*) n FROM conf_fetch_pending WHERE flushed_at IS NOT NULL`);

  // 与「预测数据（录入）」一致的 Tab 口径：重点关注平台 / 全部 / 各预测类型
  const sp = req.nextUrl.searchParams;
  const rawGroup = sp.get('group') ?? FOCUS_TAB;
  const groupIsType = PLATFORM_TYPE_TABS.includes(rawGroup);
  const group = rawGroup;
  const focus = group === FOCUS_TAB;
  const allTab = group === ALL_TAB;
  const rawType = sp.get('type') ?? '';
  const type = groupIsType ? rawGroup : (PLATFORM_TYPE_TABS.includes(rawType) ? rawType : '');
  const focusCount = all.filter((r) => Number(r.plat_focus) === 1).length;
  const typeCounts: Record<string, number> = {};
  for (const t of PLATFORM_TYPE_TABS) typeCounts[t] = all.filter((r) => r.predict_type === t).length;
  const sheet = focus ? '重点关注平台' : allTab ? '全部' : (type || '全部');
  const rows = focus
    ? all.filter((r) => Number(r.plat_focus) === 1)
    : allTab ? all : type ? all.filter((r) => r.predict_type === type) : all;
  // 行：期号（同期+类型内唯一），倒序
  const issues: { key: string; year: number; issue: number }[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.draw_year}-${r.draw_no}`;
    if (!seen.has(key)) { seen.add(key); issues.push({ key, year: r.draw_year, issue: Number(r.draw_no) }); }
  }

  // 块：按 predict_type 分块（同类型栏目并排），类型顺序按首条出现
  type Block = {
    type: string;
    channels: { platform: string; channel: string; remark: string | null; url: string | null; urlTarget: string | null }[];
    cells: Record<string, [string, string, string]>; // `${key}|${gi}` -> [预测, 被杀, 待开奖]
  };
  const blocks: Block[] = [];
  const byType = new Map<string, Block>();
  for (const r of rows) {
    let b = byType.get(r.predict_type);
    if (!b) {
      b = { type: r.predict_type, channels: [], cells: {} };
      byType.set(r.predict_type, b);
      blocks.push(b);
    }
    const gi = b.channels.length;
    b.channels.push({ platform: r.platform_name, channel: r.channel_name, remark: r.channel_url_name, url: r.url_display, urlTarget: r.url_target });
    b.cells[`${r.draw_year}-${r.draw_no}|${gi}`] = [r.prediction_content, r.killed_content ?? '', '待开奖'];
  }

  // 各 sheet 待落库数 + 该期是否已有开奖数据（理论上没有；有则说明该跑落库了）
  const sheetCounts: Record<string, number> = {};
  for (const r of all) sheetCounts[r.source_sheet] = (sheetCounts[r.source_sheet] ?? 0) + 1;

  // 哪些挂起期已有开奖数据（可立即落库）+ 开奖日期（时间列）
  const years = [...new Set(issues.map((i) => i.year))];
  const readySet = new Set<string>();
  const dateMap = new Map<string, string>();
  if (years.length) {
    const dh = await query<{ y: number; i: string; d: string }>(
      `SELECT draw_year y, issue_number i, DATE_FORMAT(draw_date,'%Y-%m-%d') d FROM draw_history WHERE status=1 AND draw_year IN (?)`, [years],
    );
    for (const r of dh) { const k = `${r.y}-${Number(r.i)}`; readySet.add(k); dateMap.set(k, r.d); }
  }
  // 无开奖数据的挂起期：按「最新开奖日期 + 期号差」推算预期日期（开奖逐日一期）
  const [latest] = await query<{ d: string; i: number }>(
    `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i FROM draw_history WHERE status=1 ORDER BY draw_date DESC, id DESC LIMIT 1`,
  );
  const expectedDate = (year: number, issue: number): string | null => {
    if (!latest) return null;
    const base = new Date(`${latest.d}T00:00:00`);
    base.setDate(base.getDate() + (issue - Number(latest.i)));
    return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
  };
  const issuesWithDate = issues.map((it) => ({
    ...it,
    date: dateMap.get(`${it.year}-${it.issue}`) ?? expectedDate(it.year, it.issue),
    dateEstimated: !dateMap.has(`${it.year}-${it.issue}`),
  }));
  const readyIssues = issues.filter((it) => readySet.has(`${it.year}-${it.issue}`)).map((it) => it.key);

  return NextResponse.json({
    sheet, sheetCounts, group, type, focusCount, typeCounts, groupCount: rows.length,
    blocks, issues: issuesWithDate, readyIssues,
    waiting: all.length,
    flushedTotal: Number(flushCnt?.n ?? 0),
  }, { headers: NO_STORE });
}
