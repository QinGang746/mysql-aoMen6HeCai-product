import { query } from '@/lib/db';
import { cached } from '@/lib/cache';

// 左侧「月-日」导航所需的数据（带 30s TTL 缓存：5 个页面共用，切日期不再重复全表 GROUP BY）
export function dayNavData(sheets: string[], opts: { nonEmpty?: boolean; types?: string[]; excludeSheets?: string[]; usePlatformSheet?: boolean; allSheets?: boolean } = {}) {
  return cached(`dayNav:${JSON.stringify({ s: sheets, o: opts })}`, 30_000, () => dayNavDataRaw(sheets, opts));
}

async function dayNavDataRaw(
  sheets: string[],
  opts: { nonEmpty?: boolean; types?: string[]; excludeSheets?: string[]; usePlatformSheet?: boolean; allSheets?: boolean } = {},
) {
  const cond = opts.nonEmpty ? " AND prediction_content IS NOT NULL AND prediction_content <> ''" : '';
  const typeCond = opts.types?.length ? ' AND predict_type IN (?)' : '';
  const sheetExpr = opts.usePlatformSheet ? 'COALESCE(i.source_sheet, p.source_sheet)' : 'source_sheet';
  const exclCond = opts.excludeSheets?.length ? ` AND ${sheetExpr} NOT IN (?)` : '';
  const sheetCond = opts.allSheets ? '' : ` AND ${sheetExpr} IN (?)`;
  const extra: any[] = [];
  if (opts.types?.length) extra.push(opts.types);
  if (opts.excludeSheets?.length) extra.push(opts.excludeSheets);
  // 预测查看按平台去重展示，条数也用 distinct platform_id，保证“日期后的个数”=当天平台列表行数
  const countExpr = opts.nonEmpty ? 'COUNT(DISTINCT platform_id)' : 'COUNT(*)';
  // 手动采集的日期导航（allSheets、无 sheet 过滤）不需要 JOIN platform_info 取 source_sheet。
  // 旧写法 LEFT JOIN + GROUP BY 会走临时表（2.7 万行时热缓存 ~0.8s、冷缓存 ~2s）；
  // 改为先聚合全部存活记录，再按日期减去「未删除但停用」平台的计数：
  // 平台状态按 platform_id 互斥，COUNT(*) 直接相减；COUNT(DISTINCT platform_id) 的集合也互斥，同样可减。
  const joinFree = opts.usePlatformSheet && opts.allSheets && !opts.excludeSheets?.length;
  const join = opts.usePlatformSheet && !joinFree ? ' LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL' : '';
  const from = opts.usePlatformSheet ? 'prediction_record p' : 'prediction_record';
  const del = opts.usePlatformSheet ? 'p.deleted_at' : 'deleted_at';
  // 停用平台立即隐藏（无平台归属的手工记录保留）
  const statusCond = opts.usePlatformSheet && !joinFree ? ' AND (i.id IS NULL OR i.plat_status = 1)' : '';
  // 三个查询互不依赖，并行执行；之前串行会多等约 100~200ms
  // minDate 只决定导航范围：用不带 join 的简单查询（停用过滤只作用于 counts，避免 join 版 MIN 异常导致范围塌缩成近2天）
  const typesExtra: any[] = opts.types?.length ? [opts.types] : [];
  const [minRows, dayRows, predIssues, inactiveRows] = await Promise.all([
    query<any>(
      `SELECT MIN(draw_date) d FROM prediction_record WHERE deleted_at IS NULL${cond}${typeCond}`, typesExtra,
    ),
    query<any>(
      `SELECT draw_date d, ${countExpr} n FROM ${from}${join} WHERE ${del} IS NULL${sheetCond}${cond}${typeCond}${exclCond}${statusCond} GROUP BY draw_date`, opts.allSheets ? extra : [sheets, ...extra]),
    query<any>('SELECT draw_date d, MIN(issue_number) i FROM prediction_record WHERE deleted_at IS NULL GROUP BY draw_date'),
    // joinFree 时补一条「停用平台」的计数，下面按日期扣减；停用平台通常个位数
    joinFree
      ? query<any>(
          `SELECT draw_date d, ${countExpr} n FROM prediction_record
            WHERE deleted_at IS NULL AND platform_id IN (SELECT id FROM platform_info WHERE deleted_at IS NULL AND plat_status <> 1)
            ${cond}${typeCond} GROUP BY draw_date`, typesExtra)
      : Promise.resolve([]),
  ]);
  const minDate = minRows[0]?.d as string | null;
  const counts: Record<string, number> = Object.fromEntries(dayRows.map((r) => [r.d, Number(r.n)]));
  for (const r of inactiveRows) {
    const v = (counts[r.d] ?? 0) - Number(r.n);
    if (v > 0) counts[r.d] = v; else delete counts[r.d];
  }
  const issueMap: Record<string, string> = {};
  if (minDate) {
    const dr = await query<any>('SELECT draw_date d, MIN(issue_number) i FROM draw_history WHERE status = 1 AND draw_date >= ? GROUP BY draw_date', [minDate]);
    dr.forEach((r) => { issueMap[r.d] = r.i; });
    predIssues.forEach((r) => { if (!issueMap[r.d]) issueMap[r.d] = r.i; });
  }
  return { minDate, counts, issueMap };
}

// 某天的期号（60s 缓存）：开奖库 > 当天已有记录 > 按上一期顺延推算（开奖基本逐日一期，仅供参考）
export function issueFor(d: string) {
  return cached(`issueFor:${d}`, 60_000, () => issueForRaw(d));
}
async function issueForRaw(d: string) {
  const [draws, own] = await Promise.all([
    query<any>('SELECT issue_number i FROM draw_history WHERE draw_date = ? AND status = 1 ORDER BY id', [d]),
    query<any>('SELECT DISTINCT issue_number i FROM prediction_record WHERE draw_date = ? AND deleted_at IS NULL', [d]),
  ]);
  const issues = [...new Set<string>([...draws.map((x) => x.i), ...own.map((r) => r.i)])];
  let issue = issues[0] ?? '';
  if (!issue) {
    const prev = await query<any>('SELECT draw_date d, issue_number i FROM draw_history WHERE draw_date < ? AND status = 1 AND draw_year = ? ORDER BY draw_date DESC, id DESC LIMIT 1', [d, Number(d.slice(0, 4))]);
    if (prev[0]) {
      const days = Math.round((Date.parse(d) - Date.parse(prev[0].d)) / 86400000);
      issue = String(Number(prev[0].i) + days).padStart(prev[0].i.length, '0');
    }
  }
  return { issue, issues, hasDraw: draws.length > 0 };
}
