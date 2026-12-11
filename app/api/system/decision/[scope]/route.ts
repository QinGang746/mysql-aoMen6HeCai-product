// GET /api/system/decision/{contrarian|kill|daily}
// 预测决策页：反向明灯榜 / 杀肖准确率 / 信号日报。权限走 system.decision.*；阈值走系统域三层加载。
import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { loadNumberMap } from '@/lib/numberMapDb';
import { loadSysRules, loadSysSensitivity, loadSysGradeBounds } from '@/lib/insights/sysRules';
import { buildContrarianAgg } from '@/lib/insights/contrarian';
import { buildKillAccuracyAgg, KILL_TYPES } from '@/lib/insights/kill';
import { buildDailyDiff } from '@/lib/insights/daily';
import { buildSignalRows, type SnapshotPred, type SnapshotDraw } from '@/lib/insights/signalSnapshot';
import { buildPattern, type PatternDraw } from '@/lib/insights/pattern';
import { zodiacOf } from '@/lib/lotteryMap';
import { cached } from '@/lib/cache';
import { buildCooccur, type CooccurDraw } from '@/lib/insights/cooccur';
import { loadPlatformUrlMap } from '@/lib/platformUrls';

export const runtime = 'nodejs';

const SCOPE_PERM: Record<string, string> = {
  contrarian: 'system.decision.contrarian',
  kill: 'system.decision.kill',
  daily: 'system.decision.daily',
  basket: 'system.decision.basket',
  pattern: 'system.decision.pattern',
  cooccur: 'system.decision.cooccur',
  health: 'system.decision.health',
};

type Until = { sql: string; args: unknown[] };
function parseUntil(req: Request): Until {
  const raw = new URL(req.url).searchParams.get('until') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { sql: '', args: [] };
  return { sql: 'AND draw_date <= ?', args: [raw] };
}
function untilOf(d: string): Until { return { sql: 'AND draw_date <= ?', args: [d] }; }

type PredRow = SnapshotPred;
async function loadPredsAll(u: Until): Promise<PredRow[]> {
  return query<PredRow>(
    `SELECT platform_id pid, platform_name, channel_name, predict_type pt,
            DATE_FORMAT(draw_date,'%Y-%m-%d') d, prediction_content content,
            killed_content killed, hit_result h
       FROM prediction_record
      WHERE deleted_at IS NULL AND platform_id IS NOT NULL
        AND hit_result IN ('命中','未命中','待开奖') ${u.sql}
      ORDER BY draw_date, id`,
    u.args,
  );
}
// SQL 预聚合（按渠道+类型）：明灯/杀肖准确率只需 n/hits，避免把 5 万行明细拉到 JS；60s TTL 缓存
type PredAggRow = { pid: number; platform: string; channel: string; type: string; n: number; hits: number };
async function loadPredAgg(u: Until, types?: string[]): Promise<PredAggRow[]> {
  return cached(`predAgg:${u.sql}:${JSON.stringify(u.args)}:${(types ?? []).join(',')}`, 60_000, async () => {
    const typeSql = types?.length ? ' AND predict_type IN (?)' : '';
    const rows = await query<any>(
      `SELECT platform_id pid, platform_name, IFNULL(channel_name,'') channel_name, predict_type pt,
              COUNT(*) n, SUM(hit_result = '命中') hits
         FROM prediction_record FORCE INDEX (idx_hit_agg)
        WHERE deleted_at IS NULL AND platform_id IS NOT NULL
          AND hit_result IN ('命中','未命中') AND prediction_content NOT IN ('不确定','不明确') ${u.sql}${typeSql}
        GROUP BY platform_id, platform_name, channel_name, predict_type`,
      types?.length ? [...u.args, types] : u.args,
    );
    return rows.map((r) => ({ pid: Number(r.pid), platform: r.platform_name, channel: r.channel_name, type: String(r.pt), n: Number(r.n), hits: Number(r.hits) }));
  });
}
async function loadDraws(u: Until): Promise<SnapshotDraw[]> {
  return cached(`draws:${u.sql}:${JSON.stringify(u.args)}`, 60_000, () => query<SnapshotDraw>(
    `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i,
            special_number n, special_zodiac z, special_color c, special_wuxing w, lunar_year ly
       FROM draw_history
      WHERE status = 1 ${u.sql}
      ORDER BY draw_date, id`,
    u.args,
  ));
}

const parseJsonArr = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') { try { const x = JSON.parse(v); return Array.isArray(x) ? x : []; } catch { return []; } }
  return [];
};
async function loadDrawNumbers(u: Until): Promise<{ d: string; i: string; nums: unknown; ly: number | null; sn: number | null; sz: string | null; sc: string | null; sw: string | null }[]> {
  return cached(`drawNums:${u.sql}:${JSON.stringify(u.args)}`, 60_000, () => query(
    `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i, numbers nums, lunar_year ly, special_number sn, special_zodiac sz, special_color sc, special_wuxing sw
       FROM draw_history WHERE status = 1 ${u.sql} ORDER BY draw_date, id`,
    u.args,
  ));
}

export async function GET(req: Request, ctx: { params: Promise<{ scope: string }> }) {
  try {
    const { scope } = await ctx.params;
    const auth = await requireApiAuth([SCOPE_PERM[scope] ?? 'system.decision']);
    if (!auth.ok) return auth.res;

    const [rules, sensitivity, bounds] = await Promise.all([
      loadSysRules(auth.user.id), loadSysSensitivity(), loadSysGradeBounds(),
    ]);
    const u = parseUntil(req);
    const generatedAt = new Date().toISOString();

    if (scope === 'contrarian') {
      const contrarianRule = rules.find((r) => r.key === 'contrarian.minN');
      if (contrarianRule?.enabled === false) {
        return json({ rows: [], types: [], rules, sensitivity, generatedAt });
      }
      const agg = await loadPredAgg(u);
      const minN = Number(contrarianRule?.threshold ?? 30) || 30;
      const result = buildContrarianAgg(agg, { minN });
      const urls = await loadPlatformUrlMap();
      for (const r of result.rows) r.url = urls.get(r.pid) ?? null;
      return json({ ...result, rules, sensitivity, generatedAt });
    }

    if (scope === 'kill') {
      const agg = await loadPredAgg(u, KILL_TYPES);
      return json({ ...buildKillAccuracyAgg(agg), rules, sensitivity, generatedAt });
    }

    if (scope === 'daily') {
      // 取截至日前最近两个开奖日：最新一期 vs 上一期
      const dates = await query<{ d: string }>(
        `SELECT DISTINCT DATE_FORMAT(draw_date,'%Y-%m-%d') d FROM draw_history WHERE status = 1 ${u.sql} ORDER BY d DESC LIMIT 2`,
        u.args,
      );
      const latest = dates[0]?.d ?? null;
      const prevDate = dates[1]?.d ?? null;
      if (!latest || !prevDate) {
        return json({ date: latest, prevDate, added: [], removed: [], upgraded: [], downgraded: [], counts: { added: 0, removed: 0, upgraded: 0, downgraded: 0, total: 0, prevTotal: 0 }, generatedAt });
      }
      const snapAt = async (d: string) => {
        const uu = untilOf(d);
        const [predsRaw, drawRows] = await Promise.all([loadPredsAll(uu), loadDraws(uu)]);
        const lastDraw = [...drawRows].reverse().find((x) => x.ly != null);
        const numberMap = lastDraw ? await loadNumberMap(Number(lastDraw.ly)) : [];
        return buildSignalRows(predsRaw, drawRows, rules, numberMap, sensitivity, bounds);
      };
      const [today, prev] = await Promise.all([snapAt(latest), snapAt(prevDate)]);
      return json({ ...buildDailyDiff(today.rows, prev.rows, latest, prevDate), month: today.month, generatedAt });
    }

    if (scope === 'basket') {
      const [predsRaw, drawRows] = await Promise.all([loadPredsAll(u), loadDraws(u)]);
      const lastDraw = [...drawRows].reverse().find((x) => x.ly != null);
      const numberMap = lastDraw ? await loadNumberMap(Number(lastDraw.ly)) : [];
      const snap = buildSignalRows(predsRaw, drawRows, rules, numberMap, sensitivity, bounds);
      return json({ rows: snap.rows, month: snap.month, latest: snap.latest, numberMap, generatedAt });
    }

    if (scope === 'pattern') {
      const raw = await loadDrawNumbers(u);
      const draws: PatternDraw[] = raw.map((r) => {
        const numbers = parseJsonArr(r.nums).map(Number).filter((x) => x >= 1 && x <= 49);
        const ly = r.ly == null ? null : Number(r.ly);
        const zodiacs = ly == null ? [] : [...new Set(numbers.map((n) => zodiacOf(n, ly)))];
        const special = r.sn != null && r.sz ? { num: Number(r.sn), zodiac: r.sz, color: r.sc ?? undefined, wuxing: r.sw ?? undefined } : undefined;
        return { date: r.d, issue: r.i, numbers, zodiacs, special };
      });
      // 提醒阈值（阈值设置·重肖重号；停用=0 不提醒）
      const th = (key: string, def: number) => {
        const r = rules.find((x) => x.key === key);
        return r && r.enabled ? Number(r.threshold) || def : 0;
      };
      const thresholds = {
        zodiac: th('pattern.zodiac', 300), number: th('pattern.number', 999),
        summaryZodiac: th('pattern.summaryZodiac', 40), summaryNumber: th('pattern.summaryNumber', 150),
        summaryColor: th('pattern.summaryColor', 10), summaryWuxing: th('pattern.summaryWuxing', 15),
        summaryParity: th('pattern.summaryParity', 8), summarySize: th('pattern.summarySize', 8),
        summaryJiaYe: th('pattern.summaryJiaYe', 10), summaryHead: th('pattern.summaryHead', 40),
        summaryTail: th('pattern.summaryTail', 20),
      };
      return json({ ...buildPattern(draws), thresholds, generatedAt });
    }

    if (scope === 'cooccur') {
      const raw = await loadDrawNumbers(u);
      const draws: CooccurDraw[] = raw.map((r) => ({ date: r.d, numbers: parseJsonArr(r.nums).map(Number).filter((x) => x >= 1 && x <= 49) }));
      return json({ ...buildCooccur(draws), generatedAt });
    }

    if (scope === 'health') {
      const [latestDraw, latestPred, drawCount, predCount, missing, silent] = await Promise.all([
        query<{ d: string }>(`SELECT DATE_FORMAT(MAX(draw_date),'%Y-%m-%d') d FROM draw_history WHERE status = 1`),
        query<{ d: string }>(`SELECT DATE_FORMAT(MAX(draw_date),'%Y-%m-%d') d FROM prediction_record WHERE deleted_at IS NULL`),
        query<{ n: number }>(`SELECT COUNT(*) n FROM draw_history WHERE status = 1`),
        query<{ n: number }>(`SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL`),
        query<{ d: string; i: string }>(
          `SELECT DATE_FORMAT(h.draw_date,'%Y-%m-%d') d, h.issue_number i
             FROM draw_history h
             LEFT JOIN (SELECT DISTINCT draw_date FROM prediction_record WHERE deleted_at IS NULL) p ON p.draw_date = h.draw_date
            WHERE h.status = 1 AND p.draw_date IS NULL ${u.sql.replace('draw_date', 'h.draw_date')}
            ORDER BY h.draw_date DESC LIMIT 90`,
          u.args,
        ),
        query<{ pid: number; platform: string; latest: string; behind: number }>(
          `SELECT platform_id pid, platform_name platform, DATE_FORMAT(MAX(draw_date),'%Y-%m-%d') latest,
                  DATEDIFF((SELECT MAX(draw_date) FROM draw_history WHERE status = 1), MAX(draw_date)) behind
             FROM prediction_record WHERE deleted_at IS NULL AND platform_id IS NOT NULL
            GROUP BY platform_id, platform_name
            HAVING behind > 0 ORDER BY behind DESC LIMIT 100`,
        ),
      ]);
      return json({
        latestDraw: latestDraw[0]?.d ?? null, latestPred: latestPred[0]?.d ?? null,
        drawCount: Number(drawCount[0]?.n ?? 0), predCount: Number(predCount[0]?.n ?? 0),
        missing, silent, generatedAt,
      });
    }

    if (scope === 'head') {
      const rows = await query<{ d: string; i: string; n: number }>(
        `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i, COUNT(*) OVER () n
           FROM draw_history WHERE status = 1 ${u.sql} ORDER BY draw_date DESC, id DESC LIMIT 1`,
        u.args,
      );
      const r = rows[0];
      return json({ latest: r?.d ?? null, issue: r?.i ?? null, drawCount: r ? Number(r.n) : 0, generatedAt });
    }

    return json({ error: '未知 scope' }, 404);
  } catch (e) {
    return errorJson(e);
  }
}