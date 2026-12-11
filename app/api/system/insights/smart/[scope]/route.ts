// 系统版重点关注 · 智能信号接口
// GET /api/system/insights/smart/{signals|consensus|turning|compound|calendar|backtest}
// 权限走 system.insights.*；阈值走系统域三层加载（按人 > conf_insight_rule_sys > 兜底）。
import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { loadNumberMap } from '@/lib/numberMapDb';
import { loadSysRules, loadSysSensitivity, loadSysGradeBounds } from '@/lib/insights/sysRules';
import { buildConsensus } from '@/lib/insights/consensus';
import { buildTurning } from '@/lib/insights/turning';
import { attributeBoard } from '@/lib/analysis/focus';
import { buildCompound } from '@/lib/insights/compound';
import { buildBacktest, type BacktestPred, type BacktestDraw } from '@/lib/insights/backtest';
import { buildCalendar, type CalendarDraw } from '@/lib/insights/calendar';
import { buildSignalTable } from '@/lib/insights/signalsTable';
import { buildContrarian } from '@/lib/insights/contrarian';
import { isPlaceholderContent } from '@/lib/predictionValidate';
import { buildRepeatSummary } from '@/lib/insights/pattern';
import { cached } from '@/lib/cache';
import { buildOmissionSignals, buildStreakSignals, type InsightDraw, type PredictionRow } from '@/lib/insights';
import { loadPlatformUrlMap } from '@/lib/platformUrls';

export const runtime = 'nodejs';

// 各 scope 对应的 Tab 权限码（conf_menu tab 类型）；未登记的 scope 回退父菜单权限
const SCOPE_PERM: Record<string, string> = {
  signals: 'system.insights.signals',
  consensus: 'system.insights.consensus',
  turning: 'system.insights.turning',
  compound: 'system.insights.compound',
  calendar: 'system.insights.calendar',
  backtest: 'system.insights.backtest',
};

type PredRow = {
  pid: number; platform_name: string; channel_name: string | null;
  d: string; content: string; killed: string | null; h: string;
  pt?: string; // predict_type（signals 全类型查询用）
};

// 9肖 全量预测（含待开奖）：consensus 需要，turning/backtest 在模块内自行过滤
type SmartPred = {
  date: string; pid: number; platform: string; channel: string;
  content: string; killed: string | null; hit: boolean | null;
};

// until：截止日（YYYY-MM-DD，含该日），历史状态回放；非法则忽略
type Until = { sql: string; args: unknown[] };
function parseUntil(req: Request): Until {
  const raw = new URL(req.url).searchParams.get('until') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { sql: '', args: [] };
  return { sql: 'AND draw_date <= ?', args: [raw] };
}

async function loadPreds(u: Until): Promise<SmartPred[]> {
  const rows = await query<PredRow>(
    `SELECT platform_id pid, platform_name, channel_name,
            DATE_FORMAT(draw_date,'%Y-%m-%d') d, prediction_content content,
            killed_content killed, hit_result h
       FROM prediction_record
      WHERE deleted_at IS NULL AND predict_type = '9肖' AND platform_id IS NOT NULL
        AND prediction_content NOT IN ('不确定','不明确')
        ${u.sql}
      ORDER BY draw_date, id`,
    u.args,
  );
  return mapPreds(rows);
}

// 全类型查询在 signals scope 内联（一次查询喂三个消费方），此函数已废弃删除
function mapPreds(rows: PredRow[]): SmartPred[] {
  return rows.map((r) => ({
    date: r.d,
    pid: Number(r.pid),
    platform: r.platform_name,
    channel: r.channel_name ?? '',
    content: r.content,
    killed: r.killed,
    hit: r.h === '命中' ? true : r.h === '未命中' ? false : null,
  }));
}

type DrawRow = {
  d: string; i: string; n: number | null; z: string | null; c: string | null; w: string | null;
  ly: number | null;
  nums: string | null; zods: string | null; cols: string | null;
};

async function loadDraws(u: Until): Promise<DrawRow[]> {
  return query<DrawRow>(
    `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i,
            special_number n, special_zodiac z, special_color c, special_wuxing w, lunar_year ly,
            numbers nums, zodiacs zods, colors cols
       FROM draw_history
      WHERE status = 1
        ${u.sql}
      ORDER BY draw_date, id`,
    u.args,
  );
}

// 平码位置属性（日历效应·位置遗漏用）：与业务版路由同口径
const parseJsonArr = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') {
    try {
      const x = JSON.parse(v);
      return Array.isArray(x) ? x : [];
    } catch { return []; }
  }
  return [];
};
const posAttrsOf = (r: DrawRow): Record<string, string>[] => {
  const nums = parseJsonArr(r.nums) as number[];
  const zods = parseJsonArr(r.zods) as string[];
  const cols = parseJsonArr(r.cols) as string[];
  const out: Record<string, string>[] = [];
  for (let p = 0; p < 6; p++) {
    if (nums[p] == null || !zods[p] || !cols[p]) continue;
    out.push({ '波色': cols[p], '生肖': zods[p], '大小': nums[p] >= 25 ? '大' : '小', '单双': nums[p] % 2 ? '单' : '双' });
  }
  return out;
};

export async function GET(req: Request, ctx: { params: Promise<{ scope: string }> }) {
  try {
    const { scope } = await ctx.params;
    // Tab 级权限控制：scope 对应的 Tab 未授权则 403（超管直通）
    const auth = await requireApiAuth([SCOPE_PERM[scope] ?? 'system.insights']);
    if (!auth.ok) return auth.res;

    // 配置三件套并行加载（原来串行等待 3 轮 RT）
    const [rules, sensitivity, bounds] = await Promise.all([
      loadSysRules(auth.user.id),
      loadSysSensitivity(),
      loadSysGradeBounds(),
    ]);
    const u = parseUntil(req);
    const generatedAt = new Date().toISOString();

    // 信号总表：一次聚合 6 个维度的信号并统一拍平（号码口径，含覆盖号码）
    // 性能：全类型预测只查 1 次（喂 streaks/consensus+turning/latestByPid 三个消费方），全部 IO 并行
    if (scope === 'signals') {
      // 重计算（全表预测 + 多维信号）按 until + 用户缓存 30s；开奖/保存预测后最多 30s 刷新
      return json(await cached(`signals:${u.sql}:${JSON.stringify(u.args)}:${auth.user.id}`, 30_000, async () => {
      const [predsAllRaw, drawRows, platformUrls] = await Promise.all([
        query<PredRow>(
          `SELECT platform_id pid, platform_name, channel_name, predict_type pt,
                  DATE_FORMAT(draw_date,'%Y-%m-%d') d, prediction_content content,
                  killed_content killed, hit_result h
             FROM prediction_record
            WHERE deleted_at IS NULL AND platform_id IS NOT NULL
              AND hit_result IN ('命中','未命中','待开奖') ${u.sql}
            ORDER BY draw_date, id`,
          u.args,
        ),
        loadDraws(u),
        loadPlatformUrlMap(),
      ]);
      const draws = drawRows
        .filter((d) => d.z && d.c && d.n != null && d.ly != null)
        .map((d) => ({ date: d.d, issue: d.i, num: Number(d.n), zodiac: d.z as string, color: d.c as string, wuxing: d.w ?? null, lunarYear: Number(d.ly) }));
      if (!draws.length) return json({ rows: [], rules, sensitivity, generatedAt });
      const latest = draws[draws.length - 1];
      const month = latest.date.slice(0, 7);
      const numberMap = await loadNumberMap(latest.lunarYear);
      const zodiacOfDate: Record<string, string> = {};
      for (const d of drawRows) if (d.z) zodiacOfDate[d.d] = d.z;

      // 一次查询派生三份数据：全类型已结算（streak）、9肖（consensus/turning）、渠道最新预测（覆盖号码）
      type AllPred = SmartPred & { pt?: string; type?: string };
      const allPreds: AllPred[] = predsAllRaw
        .filter((r) => !isPlaceholderContent(r.content))
        .map((r) => ({
          date: r.d, pid: Number(r.pid), platform: r.platform_name, channel: r.channel_name ?? '',
          content: r.content, killed: r.killed, hit: r.h === '命中' ? true : r.h === '未命中' ? false : null,
          pt: r.pt, type: r.pt,
        }));
      const predictionRows: PredictionRow[] = predsAllRaw.map((r) => ({
        pid: Number(r.pid), type: r.pt as string, platform: r.platform_name, channel: r.channel_name ?? '',
        date: r.d, hit: r.h === '命中', content: r.content, pending: r.h === '待开奖',
      }));
      const preds = allPreds.filter((r) => r.pt === '9肖');
      const latestByPid = new Map<number, { content: string; killed: string | null }>();
      for (const p of allPreds) latestByPid.set(p.pid, { content: p.content, killed: p.killed });

      const omissions = buildOmissionSignals(draws as unknown as InsightDraw[], month, rules, numberMap, sensitivity);
      const streaks = buildStreakSignals(predictionRows, latest.date, rules, sensitivity, { replay: !!u.sql });

      const cons = buildConsensus(preds, zodiacOfDate, rules, sensitivity, bounds);
      const settled = allPreds.filter((p): p is AllPred & { hit: boolean } => p.hit != null);
      const turnings = buildTurning(settled, rules, sensitivity, bounds);
      const compounds = buildCompound(
        draws.map((d) => ({ date: d.date, issue: d.issue, num: d.num, zodiac: d.zodiac, color: d.color, lunarYear: d.lunarYear })),
        month, rules, sensitivity, numberMap, bounds,
      );
      // 平码位置信号不再纳入信号总表（日历效应 Tab 已移除），positions 传空
      // 明灯规则停用后，信号总表不再接收明灯维度（与阈值设置「停用即关闭该 Tab 这类信号」一致）
      const contrarianRule = rules.find((r) => r.key === 'contrarian.minN');
      const minN = Number(contrarianRule?.threshold ?? 30) || 30;
      const contrarians = contrarianRule?.enabled === false ? [] : buildContrarian(allPreds.map((r) => ({
        pid: r.pid, platform: r.platform, channel: r.channel, type: r.pt as string, hit: r.hit === true,
      })), { minN }).rows;

      // 月维度：本月特码 + 本月未开肖
      const monthDraws = draws.filter((d) => d.date.startsWith(month)).map((d) => ({ num: String(d.num).padStart(2, '0'), zodiac: d.zodiac }));
      const openedZ = new Set(monthDraws.map((d) => d.zodiac));
      const monthUnopened = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'].filter((z) => !openedZ.has(z));

      // 重肖/重号 汇总（特码/特肖连续两期相同）+ 汇总提醒门槛（阈值设置·重肖重号）
      const repeatSummaries = buildRepeatSummary(draws.map((d) => ({ date: d.date, issue: d.issue, numbers: [d.num], special: { num: d.num, zodiac: d.zodiac, color: d.color ?? undefined, wuxing: d.wuxing ?? undefined } })));
      const pth = (key: string) => { const r = rules.find((x) => x.key === key); return r && r.enabled ? Number(r.threshold) || 0 : 0; };
      const patternThresholds = {
        summaryZodiac: pth('pattern.summaryZodiac'), summaryNumber: pth('pattern.summaryNumber'),
        summaryColor: pth('pattern.summaryColor'), summaryWuxing: pth('pattern.summaryWuxing'),
        summaryParity: pth('pattern.summaryParity'), summarySize: pth('pattern.summarySize'),
        summaryJiaYe: pth('pattern.summaryJiaYe'), summaryHead: pth('pattern.summaryHead'),
        summaryTail: pth('pattern.summaryTail'),
      };

      const rows = buildSignalTable({
        omissions, streaks,
        consensus: cons.rows,
        turnings, compounds, positions: [], contrarians,
        latestByPid, numberMap, monthDraws, repeatSummaries, patternThresholds,
        contrarianSignalsOnly: rules.find((r) => r.key === 'contrarian.signalsOnly')?.threshold !== 0,
        platformUrlByPid: platformUrls,
      });
      const omissionBoard = attributeBoard(draws.map((d) => ({
        date: d.date, issue: d.issue, num: d.num, zodiac: d.zodiac,
        color: d.color, wuxing: d.wuxing ?? '',
      })), month);
      return { rows, month, monthUnopened, count: rows.length, omissionBoard, rules, sensitivity, generatedAt };
      }));
    }

    if (scope === 'consensus') {
      const [preds, draws] = await Promise.all([loadPreds(u), loadDraws(u)]);
      const zodiacOfDate: Record<string, string> = {};
      for (const d of draws) if (d.z) zodiacOfDate[d.d] = d.z;
      return json({ ...buildConsensus(preds, zodiacOfDate, rules, sensitivity, bounds), rules, sensitivity, generatedAt });
    }

    if (scope === 'turning') {
      const preds = (await loadPreds(u)).filter((p): p is SmartPred & { hit: boolean } => p.hit != null);
      const rows = buildTurning(preds, rules, sensitivity, bounds);
      const urls = await loadPlatformUrlMap();
      for (const r of rows) r.url = urls.get(r.pid) ?? null;
      return json({ rows, rules, sensitivity, generatedAt });
    }

    if (scope === 'compound') {
      const draws = await loadDraws(u);
      const list = draws.filter((d) => d.z && d.c && d.n != null).map((d) => ({
        date: d.d, issue: d.i, num: Number(d.n), zodiac: d.z as string, color: d.c as string,
        lunarYear: Number(d.ly ?? 0),
      }));
      const month = list.length ? list[list.length - 1].date.slice(0, 7) : '';
      const lunarYear = list.length ? list[list.length - 1].lunarYear : 0;
      const numberMap = lunarYear ? await loadNumberMap(lunarYear) : undefined;
      return json({ rows: buildCompound(list, month, rules, sensitivity, numberMap, bounds), month, lunarYear, rules, sensitivity, generatedAt });
    }

    if (scope === 'calendar') {
      const draws = await loadDraws(u);
      const list: CalendarDraw[] = draws
        .filter((d) => d.z && d.c)
        .map((d) => ({ date: d.d, specialZodiac: d.z as string, specialColor: d.c as string, positionAttrs: posAttrsOf(d) }));
      return json({ ...buildCalendar(list, rules, sensitivity, bounds), rules, sensitivity, generatedAt });
    }

    if (scope === 'backtest') {
      const [preds0, draws] = await Promise.all([loadPreds(u), loadDraws(u)]);
      const preds: BacktestPred[] = preds0
        .filter((p) => p.hit != null && p.killed != null)
        .map((p) => ({ date: p.date, pid: p.pid, platform: p.platform, channel: p.channel, content: p.content, killed: p.killed as string, hit: p.hit as boolean }));
      const list: BacktestDraw[] = draws
        .filter((d) => d.z && d.c && d.n != null)
        .map((d) => ({ date: d.d, issue: d.i, num: Number(d.n), zodiac: d.z as string, color: d.c as string, lunarYear: Number(d.ly ?? 0) }));
      const stoploss = rules.find((r) => r.key === 'backtest.stoploss');
      return json({
        rows: buildBacktest(preds, list, rules, sensitivity),
        stoploss: stoploss?.threshold ?? 20,
        rules, sensitivity, generatedAt,
      });
    }

    return json({ error: '未知 scope' }, 404);
  } catch (e) {
    return errorJson(e);
  }
}
