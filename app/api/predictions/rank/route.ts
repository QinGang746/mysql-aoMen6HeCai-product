import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['dashboard.home', 'platform.rank']);
    if (!auth.ok) return auth.res;
    const type = new URL(req.url).searchParams.get('type');
    const where = ["deleted_at IS NULL", "hit_result IN ('命中','未命中')", "prediction_content NOT IN ('不确定','不明确')"];
    const params: any[] = [];
    if (type) { where.push('predict_type = ?'); params.push(type); }
    const rows = await query(
      `SELECT platform_name, COUNT(*) total, SUM(hit_result='命中') hits,
              ROUND(SUM(hit_result='命中') / COUNT(*) * 100, 2) rate
       FROM prediction_record WHERE ${where.join(' AND ')}
       GROUP BY platform_name HAVING total >= 10 ORDER BY rate DESC, total DESC`, params);
    return json({ rows });
  } catch (e) { return errorJson(e); }
}
