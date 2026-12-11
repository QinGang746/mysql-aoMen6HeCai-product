// 信号快照：把「全类型已结算预测 + 开奖」聚合成信号总表 SignalRow[]。
// 从系统版 smart/signals 分支抽取的纯计算部分，供 信号总表 与 信号日报（两个截至日各算一份）复用。
import { buildOmissionSignals, buildStreakSignals, type InsightDraw, type PredictionRow, type InsightRule, type InsightSensitivity } from '../insights';
import { buildConsensus } from './consensus';
import { buildTurning } from './turning';
import { buildCompound } from './compound';
import { buildSignalTable, type SignalRow } from './signalsTable';
import { buildContrarian, type ContrarianPred } from './contrarian';
import { isPlaceholderContent } from '../predictionValidate';
import type { GradeBounds } from './signal';
import type { NumberMeta } from '../lotteryMap';

export type SnapshotPred = {
  pid: number; platform_name: string; channel_name: string | null; pt?: string;
  d: string; content: string; killed: string | null; h: string;
};
export type SnapshotDraw = {
  d: string; i: string; n: number | null; z: string | null; c: string | null; w: string | null; ly: number | null;
};
type SmartPred = { date: string; pid: number; platform: string; channel: string; content: string; killed: string | null; hit: boolean | null };

export function buildSignalRows(
  predsAllRaw: SnapshotPred[], drawRows: SnapshotDraw[],
  rules: InsightRule[], numberMap: NumberMeta[], sensitivity: InsightSensitivity, bounds?: GradeBounds,
): { rows: SignalRow[]; month: string; latest: string | null; monthUnopened: string[] } {
  const draws = drawRows
    .filter((d) => d.z && d.c && d.n != null && d.ly != null)
    .map((d) => ({ date: d.d, issue: d.i, num: Number(d.n), zodiac: d.z as string, color: d.c as string, wuxing: d.w ?? null, lunarYear: Number(d.ly) }));
  if (!draws.length) return { rows: [], month: '', latest: null, monthUnopened: [] };
  const latest = draws[draws.length - 1];
  const month = latest.date.slice(0, 7);
  // 月维度：本月特码 + 本月未开肖（12 生肖减去本月特码生肖）
  const monthDraws = draws.filter((d) => d.date.startsWith(month)).map((d) => ({ num: String(d.num).padStart(2, '0'), zodiac: d.zodiac }));
  const openedZ = new Set(monthDraws.map((d) => d.zodiac));
  const monthUnopened = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'].filter((z) => !openedZ.has(z));
  const zodiacOfDate: Record<string, string> = {};
  for (const d of drawRows) if (d.z) zodiacOfDate[d.d] = d.z;

  type AllPred = SmartPred & { pt?: string };
  const allPreds: AllPred[] = predsAllRaw
    .filter((r) => !isPlaceholderContent(r.content))
    .map((r) => ({
      date: r.d, pid: Number(r.pid), platform: r.platform_name, channel: r.channel_name ?? '',
      content: r.content, killed: r.killed, hit: r.h === '命中' ? true : r.h === '未命中' ? false : null, pt: r.pt,
    }));
  const predictionRows: PredictionRow[] = predsAllRaw.map((r) => ({
    pid: Number(r.pid), type: r.pt as string, platform: r.platform_name, channel: r.channel_name ?? '',
    date: r.d, hit: r.h === '命中', content: r.content, pending: r.h === '待开奖',
  }));
  const preds = allPreds.filter((r) => r.pt === '9肖');
  const latestByPid = new Map<number, { content: string; killed: string | null }>();
  for (const p of allPreds) latestByPid.set(p.pid, { content: p.content, killed: p.killed });

  const omissions = buildOmissionSignals(draws as unknown as InsightDraw[], month, rules, numberMap, sensitivity);
  const streaks = buildStreakSignals(predictionRows, latest.date, rules, sensitivity);
  const cons = buildConsensus(preds, zodiacOfDate, rules, sensitivity, bounds);
  const settled = preds.filter((p): p is SmartPred & { hit: boolean } => p.hit != null);
  const turnings = buildTurning(settled, rules, sensitivity, bounds);
  const compounds = buildCompound(
    draws.map((d) => ({ date: d.date, issue: d.issue, num: d.num, zodiac: d.zodiac, color: d.color, lunarYear: d.lunarYear })),
    month, rules, sensitivity, numberMap, bounds,
  );
  const minN = Number(rules.find((r) => r.key === 'contrarian.minN')?.threshold ?? 30) || 30;
  const contrarians = buildContrarian(allPreds.map((r) => ({
    pid: r.pid, platform: r.platform, channel: r.channel, type: r.pt as string, hit: r.hit === true,
  })), { minN }).rows;
  const rows = buildSignalTable({
    omissions, streaks, consensus: cons.rows,
    turnings, compounds, positions: [], contrarians, latestByPid, numberMap, monthDraws,
  });
  return { rows, month, latest: latest.date, monthUnopened };
}