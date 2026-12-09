// 平台地址：platform_info.plat_web_url 优先，空时回退 plat_url_display。
import { query } from '@/lib/db';

export async function loadPlatformUrlMap(): Promise<Map<number, string | null>> {
  const rows = await query<{ id: number; url: string | null }>(
    `SELECT id, COALESCE(NULLIF(plat_web_url, ''), NULLIF(plat_url_display, '')) url
       FROM platform_info WHERE deleted_at IS NULL`,
  );
  return new Map(rows.map((r) => [Number(r.id), r.url || null]));
}
