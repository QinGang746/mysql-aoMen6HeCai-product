// 成本测算 · 列表：按用户/时间范围读取，附带开奖结果与命中/成本/盈亏计算。
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { computeBet, summarizeBets, type BetMode, type BetPayload } from '@/lib/betCalc';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const ymd = (v: any) => (typeof v === 'string' ? v.slice(0, 10) : new Date(v).toISOString().slice(0, 10));

function parsePayload(s: string): BetPayload {
  try {
    const x = JSON.parse(s);
    return {
      numbers: Array.isArray(x?.numbers) ? x.numbers : [],
      zodiacs: Array.isArray(x?.zodiacs) ? x.zodiacs : [],
      title: x?.title ?? '',
      platformName: x?.platformName ?? '',
      channelName: x?.channelName ?? '',
      dimension: x?.dimension ?? '',
      date: x?.date ?? '',
      issue: x?.issue ?? '',
      anyNumbers: Array.isArray(x?.anyNumbers) ? x.anyNumbers : [],
      note: x?.note ?? '',
    };
  } catch {
    return { numbers: [] };
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireApiAuthAll(['system.decision.cost']);
  if (!auth.ok) return auth.res;

  const sp = req.nextUrl.searchParams;
  const isAdmin = auth.user.role === 'admin' || auth.user.role === 'super_admin';
  const scope = sp.get('scope') === 'all' && isAdmin ? 'all' : 'mine';
  const sourceType = ['signal', 'scheme', 'manual'].includes(sp.get('sourceType') || '') ? sp.get('sourceType') : '';
  const range = ['today', '7d', '30d', 'month', 'all', 'custom'].includes(sp.get('range') || '') ? sp.get('range')! : 'today';
  const from = sp.get('from') || '';
  const to = sp.get('to') || '';

  const where: string[] = [];
  const args: any[] = [];
  if (scope === 'mine') { where.push('r.user_id = ?'); args.push(auth.user.id); }
  if (sourceType) { where.push('r.source_type = ?'); args.push(sourceType); }
  if (range === 'today') where.push('r.calc_date = CURDATE()');
  else if (range === '7d') where.push('r.calc_date >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)');
  else if (range === '30d') where.push('r.calc_date >= DATE_SUB(CURDATE(), INTERVAL 29 DAY)');
  else if (range === 'month') where.push("r.calc_date >= DATE_FORMAT(CURDATE(), '%Y-%m-01')");
  else if (range === 'custom') {
    if (DATE_RE.test(from)) { where.push('r.calc_date >= ?'); args.push(from); }
    if (DATE_RE.test(to)) { where.push('r.calc_date <= ?'); args.push(to); }
  }

  const rows = await query<any>(
    `SELECT r.*, u.username, u.nickname
       FROM conf_bet_calc_row r
       JOIN conf_user_account u ON u.id = r.user_id
      WHERE ${where.length ? where.join(' AND ') : '1=1'}
      ORDER BY r.calc_date DESC, r.id DESC
      LIMIT 1000`,
    args,
  );

  const dates = [...new Set(rows.map((r) => ymd(r.calc_date)))];
  const draws = dates.length
    ? await query<{ d: string; n: number; z: string | null }>(
        `SELECT DATE_FORMAT(draw_date, '%Y-%m-%d') d, special_number n, special_zodiac z
           FROM draw_history
          WHERE status = 1 AND draw_date IN (?)
          ORDER BY draw_date, id`,
        [dates],
      )
    : [];
  const drawMap = new Map<string, { n: string; z: string | null }>();
  for (const d of draws) drawMap.set(String(d.d), { n: String(d.n), z: d.z });

  const computed = rows.map((r) => {
    const payload = parsePayload(r.payload_json);
    const draw = drawMap.get(ymd(r.calc_date));
    const c = computeBet({
      numbers: payload.numbers,
      stake: Number(r.stake),
      odds: Number(r.odds),
      betMode: (r.bet_mode as BetMode) || 'buy',
      drawNumber: draw?.n ?? null,
      drawZodiac: draw?.z ?? null,
    });
    return {
      id: Number(r.id),
      userId: Number(r.user_id),
      username: r.username,
      nickname: r.nickname,
      sourceType: r.source_type,
      sourceKey: r.source_key,
      sourceName: r.source_name,
      payload,
      calcDate: ymd(r.calc_date),
      stake: Number(r.stake),
      odds: Number(r.odds),
      betMode: r.bet_mode,
      createdAt: r.created_at,
      ...c,
    };
  });

  return NextResponse.json({
    rows: computed,
    totals: summarizeBets(computed),
    scope,
    range,
    canCleanAll: isAdmin,
  }, { headers: NO_STORE });
}