// 挑码工具 · 方案收藏：按当前登录用户保存购买思路（条件 + 当时的精准号码）。
// GET 列表 / POST 新增。号码由服务端按条件重新计算，避免前端传入不一致的结果。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { loadNumberMap } from '@/lib/numberMapDb';
import { filterPickAny, filterPickNumbers, numbersText, toPickNumber, type PickConditions } from '@/lib/picker';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

const ZODIACS = new Set([...'鼠牛虎兔龙蛇马羊猴鸡狗猪']);
const COLORS = new Set(['红', '蓝', '绿']);
const SIZES = new Set(['大', '小']);
const PARITIES = new Set(['单', '双']);
const WUXING = new Set(['金', '木', '水', '火', '土']);

const arr = (v: unknown, ok: Set<string>, max = 20): string[] =>
  Array.isArray(v) ? [...new Set(v.map((x) => String(x)).filter((x) => ok.has(x)))].slice(0, max) : [];
const ints = (v: unknown, min: number, max: number): number[] =>
  Array.isArray(v)
    ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= min && n <= max))].slice(0, 10)
    : [];

function sanitize(v: any): PickConditions {
  const combos = Array.isArray(v?.combos)
    ? v.combos.slice(0, 10).map((c: any) => ({ zodiac: arr(c?.zodiac, ZODIACS, 12), color: arr(c?.color, COLORS, 3) }))
        .filter((c: { zodiac: string[]; color: string[] }) => c.zodiac.length || c.color.length)
    : [];
  return {
    zodiac: arr(v?.zodiac, ZODIACS, 12),
    color: arr(v?.color, COLORS, 3),
    size: arr(v?.size, SIZES, 2),
    parity: arr(v?.parity, PARITIES, 2),
    wuxing: arr(v?.wuxing, WUXING, 5),
    head: ints(v?.head, 0, 4),
    tail: ints(v?.tail, 0, 9),
    combos,
  };
}

export async function GET() {
  const auth = await requireApiAuthAll(['admin.picker', 'admin.picker.schemes']);
  if (!auth.ok) return auth.res;
  const rows = await query<any>(
    `SELECT s.id, s.name, s.lunar_year, s.conditions_json, s.numbers_text, s.number_count,
            s.any_numbers_text, s.any_count, s.created_at, s.user_id, s.is_shared,
            COALESCE(NULLIF(u.nickname, ''), u.username) AS owner_name
       FROM conf_pick_scheme s
       LEFT JOIN conf_user_account u ON u.id = s.user_id
      WHERE s.user_id = ? OR s.is_shared = 1
      ORDER BY s.created_at DESC, s.id DESC LIMIT 500`,
    [auth.user.id],
  );
  // 兼容未执行备选号码回填的旧行：按条件现算（不写库），避免列表显示 0 备选
  const mapCache = new Map<number, ReturnType<typeof toPickNumber>[]>();
  const listOfYear = async (year: number) => {
    let list = mapCache.get(year);
    if (!list) { list = (await loadNumberMap(year)).map(toPickNumber); mapCache.set(year, list); }
    return list;
  };
  const schemes = [];
  for (const r of rows) {
    const conditions = sanitize(typeof r.conditions_json === 'string' ? JSON.parse(r.conditions_json) : r.conditions_json);
    let anyNumbers: number[];
    if (r.any_numbers_text == null) {
      anyNumbers = filterPickAny(await listOfYear(Number(r.lunar_year)), conditions).map((x) => x.number);
    } else {
      anyNumbers = String(r.any_numbers_text).split(',').filter(Boolean).map(Number);
    }
    schemes.push({
      id: Number(r.id),
      name: r.name,
      lunarYear: Number(r.lunar_year),
      conditions,
      numbers: String(r.numbers_text || '').split(',').filter(Boolean).map(Number),
      count: Number(r.number_count),
      anyNumbers,
      anyCount: r.any_numbers_text == null ? anyNumbers.length : Number(r.any_count ?? 0),
      createdAt: r.created_at,
      ownerId: Number(r.user_id),
      ownerName: String(r.owner_name ?? ''),
      isOwner: Number(r.user_id) === Number(auth.user.id),
      isShared: Number(r.is_shared) === 1,
    });
  }
  return NextResponse.json({ schemes }, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.picker', 'admin.picker.schemes']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => ({}));
  const name = typeof b?.name === 'string' ? b.name.trim().slice(0, 60) : '';
  if (!name) return NextResponse.json({ error: '请填写方案名称' }, { status: 400, headers: NO_STORE });

  const year = Number(b?.year);
  const years = await query<{ y: number }>(`SELECT DISTINCT lunar_year y FROM conf_number_map`);
  if (!years.some((r) => Number(r.y) === year)) {
    return NextResponse.json({ error: '农历年不合法' }, { status: 400, headers: NO_STORE });
  }

  const conditions = sanitize(b?.conditions);
  const total = conditions.zodiac.length + conditions.color.length + conditions.size.length + conditions.parity.length
    + conditions.wuxing.length + conditions.head.length + conditions.tail.length + conditions.combos.length;
  if (!total) return NextResponse.json({ error: '请先选择至少一个条件' }, { status: 400, headers: NO_STORE });

  const list = (await loadNumberMap(year)).map(toPickNumber);
  const picks = filterPickNumbers(list, conditions);
  // 备选 = 满足任意一个已选条件（与页面「备选号码」一致）
  const anyPicks = filterPickAny(list, conditions);
  // 精准为空但备选有号码也允许保存：保存的是「当前条件 + 备选结果」
  if (!picks.length && !anyPicks.length) {
    return NextResponse.json({ error: '当前条件没有命中任何号码（精准/备选均为空），无法保存' }, { status: 400, headers: NO_STORE });
  }

  const [res]: any = await pool.query(
    `INSERT INTO conf_pick_scheme
       (user_id, name, lunar_year, conditions_json, numbers_text, number_count, any_numbers_text, any_count)
     VALUES (?, ?, ?, CAST(? AS JSON), ?, ?, ?, ?)`,
    [auth.user.id, name, year, JSON.stringify(conditions), numbersText(picks), picks.length,
     numbersText(anyPicks), anyPicks.length],
  );
  return NextResponse.json({
    ok: true, id: Number(res.insertId), count: picks.length, numbers: numbersText(picks),
    anyCount: anyPicks.length, anyNumbers: numbersText(anyPicks),
  }, { headers: NO_STORE });
}
