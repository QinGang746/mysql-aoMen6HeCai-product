// 成本测算行：加入（落库/幂等）、单条编辑、单条删除、来源页取消勾选。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { normalizeNumbers, type BetSourceType } from '@/lib/betCalc';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SOURCES: BetSourceType[] = ['signal', 'scheme', 'manual'];

const localDate = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const isAdmin = (role: string) => role === 'admin' || role === 'super_admin';

type Row = {
  id: number; user_id: number; source_type: BetSourceType; source_key: string;
  source_name: string; payload_json: string; calc_date: string;
  stake: string | number; odds: string | number; bet_mode: string;
};

async function requireSourcePermission(sourceType: BetSourceType) {
  if (sourceType === 'signal') return requireApiAuthAll(['system.insights.signals']);
  if (sourceType === 'scheme') return requireApiAuthAll(['admin.picker.schemes']);
  return { ok: true as const };
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.picker.cost']);
  if (!auth.ok) return auth.res;

  const b = await req.json().catch(() => null);
  const sourceType = b?.sourceType as BetSourceType;
  if (!SOURCES.includes(sourceType)) return NextResponse.json({ error: 'sourceType 不合法' }, { status: 400, headers: NO_STORE });
  const src = await requireSourcePermission(sourceType);
  if (!src.ok) return src.res;

  const sourceKey = str(b?.sourceKey, 160).trim();
  if (!sourceKey) return NextResponse.json({ error: '缺少 sourceKey' }, { status: 400, headers: NO_STORE });

  const numbers = normalizeNumbers(b?.payload?.numbers);
  if (!numbers.length) return NextResponse.json({ error: '覆盖号码为空，不能加入测算' }, { status: 400, headers: NO_STORE });

  const payload = {
    numbers,
    zodiacs: Array.isArray(b?.payload?.zodiacs) ? b.payload.zodiacs.map((x: unknown) => str(x, 4)).filter(Boolean).slice(0, 20) : [],
    title: str(b?.payload?.title, 120),
    platformName: str(b?.payload?.platformName, 120),
    channelName: str(b?.payload?.channelName, 120),
    dimension: str(b?.payload?.dimension, 40),
    date: str(b?.payload?.date, 10),
    issue: str(b?.payload?.issue, 20),
    anyNumbers: normalizeNumbers(b?.payload?.anyNumbers),
    note: str(b?.payload?.note, 255),
  };
  const sourceName = str(b?.sourceName, 255) || payload.title || sourceKey;
  const calcDate = DATE_RE.test(String(b?.calcDate || '')) ? String(b.calcDate) : (payload.date && DATE_RE.test(payload.date) ? payload.date : localDate());
  const stake = Math.min(1e7, Math.max(0, Math.round(Number(b?.stake) || 10)));
  const odds = Math.min(1e4, Math.max(0, Math.round(Number(b?.odds) || 47)));
  const betMode = b?.betMode === 'kill' ? 'kill' : 'buy';

  const [res]: any = await pool.query(
    `INSERT INTO conf_bet_calc_row
       (user_id, source_type, source_key, source_name, payload_json, calc_date, stake, odds, bet_mode)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       source_name = VALUES(source_name), payload_json = VALUES(payload_json),
       calc_date = VALUES(calc_date), stake = VALUES(stake), odds = VALUES(odds),
       bet_mode = VALUES(bet_mode), updated_at = NOW()`,
    [auth.user.id, sourceType, sourceKey, sourceName, JSON.stringify(payload), calcDate, stake, odds, betMode],
  );
  const inserted = Number(res?.insertId ?? 0);
  const rows = await query<{ id: number }>(
    `SELECT id FROM conf_bet_calc_row WHERE user_id = ? AND source_type = ? AND source_key = ?`,
    [auth.user.id, sourceType, sourceKey],
  );

  await writeActionLog({
    operator: auth.user, action: 'COST_CALC_ADD', module: 'system', ip: clientIp(req),
    detail: `加入成本测算：${sourceType} ${sourceName}（${numbers.length} 码）`,
  });
  return NextResponse.json({ ok: true, id: rows[0]?.id ?? inserted, added: true }, { headers: NO_STORE });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.picker.cost']);
  if (!auth.ok) return auth.res;
  const b = await req.json().catch(() => null);
  const id = Number(b?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: '缺少 id' }, { status: 400, headers: NO_STORE });

  const rows = await query<Row>(`SELECT * FROM conf_bet_calc_row WHERE id = ? LIMIT 1`, [id]);
  const row = rows[0];
  if (!row) return NextResponse.json({ error: '记录不存在' }, { status: 404, headers: NO_STORE });
  if (Number(row.user_id) !== auth.user.id && !isAdmin(auth.user.role)) {
    return NextResponse.json({ error: '无权修改该记录' }, { status: 403, headers: NO_STORE });
  }

  const stake = b?.stake !== undefined ? Math.min(1e7, Math.max(0, Math.round(Number(b.stake) || 0))) : Math.round(Number(row.stake));
  const odds = b?.odds !== undefined ? Math.min(1e4, Math.max(0, Math.round(Number(b.odds) || 0))) : Math.round(Number(row.odds));
  const betMode = b?.betMode === 'kill' ? 'kill' : b?.betMode === 'buy' ? 'buy' : row.bet_mode;

  await pool.query(
    `UPDATE conf_bet_calc_row SET stake = ?, odds = ?, bet_mode = ?, updated_at = NOW() WHERE id = ?`,
    [stake, odds, betMode, id],
  );
  await writeActionLog({
    operator: auth.user, action: 'COST_CALC_EDIT', module: 'system', ip: clientIp(req),
    detail: `修改成本测算行 #${id}：单注 ${stake} · 赔率 ${odds} · ${betMode}`,
  });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiAuthAll(['admin.picker.cost']);
  if (!auth.ok) return auth.res;
  const sp = req.nextUrl.searchParams;
  const idsParam = sp.get('ids') || '';
  const id = Number(sp.get('id'));
  const sourceType = sp.get('sourceType') as BetSourceType;
  const sourceKey = sp.get('sourceKey') || '';

  let deleted = 0;
  // 批量删除：ids=1,2,3；普通用户只能删自己的，管理员/超管可删任意
  if (idsParam) {
    const ids = idsParam.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 1000);
    if (!ids.length) return NextResponse.json({ error: 'ids 不合法' }, { status: 400, headers: NO_STORE });
    const all = isAdmin(auth.user.role);
    const [res]: any = all
      ? await pool.query(`DELETE FROM conf_bet_calc_row WHERE id IN (?)`, [ids])
      : await pool.query(`DELETE FROM conf_bet_calc_row WHERE id IN (?) AND user_id = ?`, [ids, auth.user.id]);
    deleted = Number(res?.affectedRows ?? 0);
    await writeActionLog({
      operator: auth.user, action: 'COST_CALC_DEL', module: 'system', ip: clientIp(req),
      detail: `批量移出成本测算：${deleted} 条（请求 ${ids.length}）`,
    });
    return NextResponse.json({ ok: true, deleted }, { headers: NO_STORE });
  }
  if (Number.isInteger(id) && id > 0) {
    const rows = await query<{ user_id: number }>(`SELECT user_id FROM conf_bet_calc_row WHERE id = ? LIMIT 1`, [id]);
    const row = rows[0];
    if (!row) return NextResponse.json({ ok: true, deleted: 0 }, { headers: NO_STORE });
    if (Number(row.user_id) !== auth.user.id && !isAdmin(auth.user.role)) {
      return NextResponse.json({ error: '无权删除该记录' }, { status: 403, headers: NO_STORE });
    }
    const [res]: any = await pool.query(`DELETE FROM conf_bet_calc_row WHERE id = ?`, [id]);
    deleted = Number(res?.affectedRows ?? 0);
  } else {
    if (!SOURCES.includes(sourceType) || !sourceKey) {
      return NextResponse.json({ error: '缺少 id 或 sourceType/sourceKey' }, { status: 400, headers: NO_STORE });
    }
    const [res]: any = await pool.query(
      `DELETE FROM conf_bet_calc_row WHERE user_id = ? AND source_type = ? AND source_key = ?`,
      [auth.user.id, sourceType, sourceKey.slice(0, 160)],
    );
    deleted = Number(res?.affectedRows ?? 0);
  }

  if (deleted) {
    await writeActionLog({
      operator: auth.user, action: 'COST_CALC_DEL', module: 'system', ip: clientIp(req),
      detail: `移出成本测算：${id ? `id=${id}` : `${sourceType} ${sourceKey}`}`,
    });
  }
  return NextResponse.json({ ok: true, deleted }, { headers: NO_STORE });
}