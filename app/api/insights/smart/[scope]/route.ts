// 数据雷达二期 · 智能信号接口
// GET /api/insights/smart/{consensus|turning|compound|calendar|backtest}
// 权限与一期一致（overview.insights）；阈值与灵敏度沿用 conf_insight_rule / conf_system_setting。
import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import {
  DEFAULT_INSIGHT_RULES, DEFAULT_SENSITIVITY, normalizeSensitivity,
  type InsightRule, type InsightSensitivity,
} from '@/lib/insights';
import { loadNumberMap } from '@/lib/numberMapDb';
import { parseGradeBounds, type GradeBounds } from '@/lib/insights/signal';
import { buildConsensus } from '@/lib/insights/consensus';
import { buildTurning } from '@/lib/insights/turning';
import { buildCompound } from '@/lib/insights/compound';
import { buildCalendar, type CalendarDraw } from '@/lib/insights/calendar';
import { buildBacktest, type BacktestPred, type BacktestDraw } from '@/lib/insights/backtest';

export const runtime = 'nodejs';

// 各 scope 对应的 Tab 权限码（conf_menu tab 类型）；未登记的 scope 回退父菜单权限
const SCOPE_PERM: Record<string, string> = {
  consensus: 'overview.insights.consensus',
  turning: 'overview.insights.turning',
  compound: 'overview.insights.compound',
  calendar: 'overview.insights.calendar',
  backtest: 'overview.insights.backtest',
};

type RuleRow = {
  rule_key: string; rule_group: string; category: string | null;
  label: string; threshold: number; enabled: number; sort_order: number;
};

async function loadRules(): Promise<InsightRule[]> {
  try {
    const rows = await query<RuleRow>(
      `SELECT rule_key, rule_group, category, label, threshold, enabled, sort_order
         FROM conf_insight_rule ORDER BY sort_order, id`,
    );
    if (!rows.length) return DEFAULT_INSIGHT_RULES;
    return rows.map((r) => ({
      key: r.rule_key, group: r.rule_group as InsightRule['group'], category: r.category,
      label: r.label, threshold: Number(r.threshold),
      enabled: Number(r.enabled) === 1, sortOrder: Number(r.sort_order),
    }));
  } catch {
    return DEFAULT_INSIGHT_RULES;
  }
}

async function loadSensitivity(): Promise<InsightSensitivity> {
  try {
    const rows = await query<{ setting_value: string }>(
      `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'insight_sensitivity'`,
    );
    return normalizeSensitivity(rows[0]?.setting_value);
  } catch {
    return DEFAULT_SENSITIVITY;
  }
}

// 档位边界自定义（watch/high 相对阈值的百分比）；缺失回退默认
async function loadGradeBounds(): Promise<GradeBounds> {
  try {
    const rows = await query<{ setting_value: string }>(
      `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'insight_grade_bounds'`,
    );
    return parseGradeBounds(rows[0]?.setting_value);
  } catch {
    return parseGradeBounds(null);
  }
}

type PredRow = {
  pid: number; platform_name: string; channel_name: string | null;
  d: string; content: string; killed: string | null; h: string;
};

// 9肖 全量预测（含待开奖）：consensus 需要，turning/backtest 在模块内自行过滤
type SmartPred = {
  date: string; pid: number; platform: string; channel: string;
  content: string; killed: string | null; hit: boolean | null;
};

async function loadPreds(): Promise<SmartPred[]> {
  const rows = await query<PredRow>(
    `SELECT platform_id pid, platform_name, channel_name,
            DATE_FORMAT(draw_date,'%Y-%m-%d') d, prediction_content content,
            killed_content killed, hit_result h
       FROM prediction_record
      WHERE deleted_at IS NULL AND predict_type = '9肖' AND platform_id IS NOT NULL
      ORDER BY draw_date, id`,
  );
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
  d: string; i: string; n: number | null; z: string | null; c: string | null;
  ly: number | null; nums: string | null; zods: string | null; cols: string | null;
};

async function loadDraws(): Promise<DrawRow[]> {
  return query<DrawRow>(
    `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i,
            special_number n, special_zodiac z, special_color c, lunar_year ly,
            numbers nums, zodiacs zods, colors cols
       FROM draw_history
      WHERE status = 1
      ORDER BY draw_date, id`,
  );
}

// mysql2 会把 JSON 列自动解析为 JS 数组，也兼容手工传字符串的场景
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

export async function GET(_req: Request, ctx: { params: Promise<{ scope: string }> }) {
  try {
    const { scope } = await ctx.params;
    // Tab 级权限控制：scope 对应的 Tab 未授权则 403（超管直通）
    const auth = await requireApiAuth([SCOPE_PERM[scope] ?? 'overview.insights']);
    if (!auth.ok) return auth.res;

    const rules = await loadRules();
    const sensitivity = await loadSensitivity();
    const bounds = await loadGradeBounds();
    const generatedAt = new Date().toISOString();

    if (scope === 'consensus') {
      const [preds, draws] = await Promise.all([loadPreds(), loadDraws()]);
      const zodiacOfDate: Record<string, string> = {};
      for (const d of draws) if (d.z) zodiacOfDate[d.d] = d.z;
      return json({ ...buildConsensus(preds, zodiacOfDate, rules, sensitivity, bounds), rules, sensitivity, generatedAt });
    }

    if (scope === 'turning') {
      const preds = (await loadPreds()).filter((p): p is SmartPred & { hit: boolean } => p.hit != null);
      return json({ rows: buildTurning(preds, rules, sensitivity, bounds), rules, sensitivity, generatedAt });
    }

    if (scope === 'compound') {
      const draws = await loadDraws();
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
      const draws = await loadDraws();
      const list: CalendarDraw[] = draws
        .filter((d) => d.z && d.c)
        .map((d) => ({ date: d.d, specialZodiac: d.z as string, specialColor: d.c as string, positionAttrs: posAttrsOf(d) }));
      return json({ ...buildCalendar(list, rules, sensitivity, bounds), rules, sensitivity, generatedAt });
    }

    if (scope === 'backtest') {
      const [preds0, draws] = await Promise.all([loadPreds(), loadDraws()]);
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
