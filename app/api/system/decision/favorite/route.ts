// 预测决策 · 自选收藏：用户收藏平台/栏目/号码/生肖（增删查）。
// 权限 system.decision.favorite；写库用 pool.query；收藏按用户隔离。
import { pool, query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export const runtime = 'nodejs';

const TYPES = ['platform', 'channel', 'number', 'zodiac'];
const PERM = ['system.decision.favorite'];

type FavRow = { id: number; fav_type: string; fav_key: string; fav_label: string | null; created_at: string };

export async function GET() {
  try {
    const auth = await requireApiAuth(PERM);
    if (!auth.ok) return auth.res;
    const rows = await query<FavRow>(
      `SELECT id, fav_type, fav_key, fav_label, DATE_FORMAT(created_at,'%Y-%m-%d %H:%i') created_at
         FROM conf_user_favorite WHERE user_id = ? ORDER BY fav_type, created_at DESC`,
      [auth.user.id],
    );
    return json({ rows });
  } catch (e) { return errorJson(e); }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiAuth(PERM);
    if (!auth.ok) return auth.res;
    const body = await req.json().catch(() => null);
    const type = String(body?.type ?? '');
    const key = String(body?.key ?? '').trim();
    const label = body?.label == null ? null : String(body.label).trim().slice(0, 64);
    if (!TYPES.includes(type)) return json({ error: '收藏类型不合法' }, 400);
    if (!key || key.length > 64) return json({ error: '收藏对象不合法' }, 400);
    await pool.query(
      `INSERT INTO conf_user_favorite (user_id, fav_type, fav_key, fav_label)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE fav_label = VALUES(fav_label)`,
      [auth.user.id, type, key, label ?? key],
    );
    return json({ ok: true });
  } catch (e) { return errorJson(e); }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireApiAuth(PERM);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const type = sp.get('type') ?? '';
    const key = sp.get('key') ?? '';
    if (!TYPES.includes(type) || !key) return json({ error: '参数不合法' }, 400);
    await pool.query(
      `DELETE FROM conf_user_favorite WHERE user_id = ? AND fav_type = ? AND fav_key = ?`,
      [auth.user.id, type, key],
    );
    return json({ ok: true });
  } catch (e) { return errorJson(e); }
}