// 平台信息 → 数据清洗 → 概览：只读统计，供左侧导航/概览卡片使用（60s 缓存）。
import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { cached } from '@/lib/cache';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;
  const counts = await cached('platformCleanSummary', 60_000, async () => {
    const one = async (sql: string) => {
      const [r] = await query<{ n: number }>(sql);
      return Number(r?.n ?? 0);
    };
    const [total, placeholder, legacy, empty, future, orphan, dup, mismatch, disabled, pending] = await Promise.all([
      one('SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL'),
      one("SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL AND prediction_content IN ('不确定','不明确')"),
      one("SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL AND prediction_content = '不明确'"),
      one("SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL AND (prediction_content IS NULL OR TRIM(prediction_content) = '')"),
      one('SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL AND draw_date > CURDATE()'),
      one(`SELECT COUNT(*) n FROM prediction_record p
             LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
            WHERE p.deleted_at IS NULL AND i.id IS NULL`),
      one(`SELECT COUNT(*) n FROM (
             SELECT platform_id, draw_date, issue_number, predict_type
               FROM prediction_record WHERE deleted_at IS NULL
              GROUP BY platform_id, draw_date, issue_number, predict_type HAVING COUNT(*) > 1
           ) t`),
      one(`SELECT COUNT(*) n FROM prediction_record p
             JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
            WHERE p.deleted_at IS NULL AND p.predict_type <> i.plat_type`),
      one(`SELECT COUNT(*) n FROM prediction_record p
             JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
            WHERE p.deleted_at IS NULL AND i.plat_status = 0`),
      one(`SELECT COUNT(*) n FROM prediction_record p
             JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
            WHERE p.deleted_at IS NULL AND p.hit_result = '待开奖'
              AND p.prediction_content NOT IN ('不确定','不明确')`),
    ]);
    return { total, placeholder, legacy, empty, future, orphan, dup, mismatch, disabled, pending };
  });
  return NextResponse.json({ ok: true, counts, generatedAt: new Date().toISOString() }, { headers: NO_STORE });
}