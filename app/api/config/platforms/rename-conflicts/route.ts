// 平台信息 → 数据清洗 → 同名栏目冲突。
// 背景：prediction_record 的唯一键只含 日期/期号/平台名/栏目名，不含预测类型。
// 同名平台+栏目存在多个预测类型时，后写入的类型会被判重复。这里用「数据改名」解决，
// 不改数据库结构：同组保留 id 最小的栏目，其余按类型加后缀（如 小玩才好（8肖））。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

type Plat = { id: number; plat_name: string; plat_predict_name: string; plat_type: string; source_sheet: string | null };

async function buildGroups() {
  const plats = await query<Plat>(
    `SELECT id, plat_name, plat_predict_name, plat_type, source_sheet
       FROM platform_info WHERE deleted_at IS NULL ORDER BY id`,
  );
  const map = new Map<string, Plat[]>();
  for (const p of plats) {
    const k = `${p.plat_name}|${p.plat_predict_name}`;
    const arr = map.get(k) ?? [];
    arr.push(p);
    map.set(k, arr);
  }
  const groups = [...map.values()].filter((arr) => new Set(arr.map((p) => p.plat_type)).size > 1);
  if (!groups.length) return [];
  const ids = groups.flat().map((p) => Number(p.id));
  const cnt = await query<any>(
    `SELECT platform_id pid, COUNT(*) n FROM prediction_record
      WHERE deleted_at IS NULL AND platform_id IN (?) GROUP BY platform_id`,
    [ids],
  );
  const counts = new Map(cnt.map((r) => [Number(r.pid), Number(r.n)]));
  return groups.map((arr) => {
    const sorted = [...arr].sort((a, b) => Number(a.id) - Number(b.id));
    return {
      platName: sorted[0].plat_name,
      channel: sorted[0].plat_predict_name,
      items: sorted.map((p, i) => ({
        id: Number(p.id), type: p.plat_type, sheet: p.source_sheet,
        records: counts.get(Number(p.id)) ?? 0,
        newChannel: i === 0 ? p.plat_predict_name : `${p.plat_predict_name}（${p.plat_type}）`,
        action: i === 0 ? 'keep' : 'rename',
      })),
    };
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;
  const body = await req.json().catch(() => ({}));
  const apply = body?.apply === true;

  const groups = await buildGroups();
  const renames = groups.flatMap((g) => g.items.filter((x) => x.action === 'rename'));
  if (!apply) {
    return NextResponse.json({ ok: true, applied: false, groups, renames: renames.length }, { headers: NO_STORE });
  }
  if (!groups.length) {
    return NextResponse.json({ ok: true, applied: true, groups: [], renamed: 0 }, { headers: NO_STORE });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const g of groups) {
      for (const it of g.items.filter((x) => x.action === 'rename')) {
        // 目标名称必须未被其它同平台栏目占用
        const [dup]: any = await conn.query(
          `SELECT id FROM platform_info
            WHERE deleted_at IS NULL AND id <> ? AND plat_name = ? AND plat_predict_name = ? LIMIT 1`,
          [it.id, g.platName, it.newChannel],
        );
        if (dup.length) throw new Error(`目标栏目「${g.platName} / ${it.newChannel}」已被占用，请先手工处理`);
        await conn.query(
          `UPDATE platform_info SET plat_predict_name = ?, updated_at = NOW() WHERE id = ?`,
          [it.newChannel, it.id],
        );
        await conn.query(
          `UPDATE prediction_record SET channel_name = ? WHERE platform_id = ?`,
          [it.newChannel, it.id],
        );
      }
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409, headers: NO_STORE });
  } finally {
    conn.release();
  }

  try {
    await writeActionLog({
      operator: auth.user, action: 'PLAT_RENAME_CONFLICT', module: 'platform', ip: clientIp(req),
      detail: `同名栏目冲突清洗：${groups.length} 组，重命名 ${renames.length} 个栏目（${groups.map((g) => `${g.platName}/${g.channel}`).join('、')}）`,
    });
  } catch { /* 审计失败不影响结果 */ }

  return NextResponse.json({
    ok: true, applied: true, groups: groups.length, renamed: renames.length,
    renames: renames.map((x) => ({ id: x.id, type: x.type, newChannel: x.newChannel })),
  }, { headers: NO_STORE });
}
