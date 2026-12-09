// 自动采集监控总览：今日采集统计 / 成功率 / 挂起待落库 / 各平台采集状态 / 今日按类型结果
import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { listApiChannels } from '@/lib/fetch/sources';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const auth = await requireApiAuthAll(['system.autofetch.monitor']);
  if (!auth.ok) return auth.res;

  const [src, today, pend, latestDraw, plats, todayTypes, todayPids, fetchedToday] = await Promise.all([
    query<{ total: number; enabled: number; supported: number }>(
      `SELECT COUNT(*) total, SUM(api_enabled=1) enabled,
              SUM(api_enabled=1 AND api_method IS NOT NULL) supported
         FROM platform_info WHERE deleted_at IS NULL AND plat_status=1`,
    ),
    query<{ tasks: number; ins: number; upd: number; pend: number; fail: number; ok: number }>(
      `SELECT COUNT(*) tasks, COALESCE(SUM(inserted),0) ins, COALESCE(SUM(updated),0) upd,
              COALESCE(SUM(pending),0) pend, COALESCE(SUM(failed),0) fail,
              SUM(status='success') ok
         FROM conf_fetch_task WHERE DATE(started_at)=CURDATE()`,
    ),
    query<{ n: number }>(`SELECT COUNT(*) n FROM conf_fetch_pending pp
       LEFT JOIN platform_info i ON i.id = pp.platform_id AND i.deleted_at IS NULL
      WHERE pp.flushed_at IS NULL AND (i.id IS NULL OR i.plat_status = 1)`),
    query<{ d: string; i: string }>(
      `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i FROM draw_history WHERE status=1 ORDER BY draw_date DESC, id DESC LIMIT 1`,
    ),
    query<{ id: number; plat_name: string; plat_predict_name: string; plat_type: string; source_sheet: string | null; api_method: string | null; api_last_fetch_at: string | null; api_last_draw: number | null; last_content: string | null }>(
      `SELECT id, plat_name, plat_predict_name, plat_type, source_sheet, api_method,
              DATE_FORMAT(api_last_fetch_at,'%m-%d %H:%i') api_last_fetch_at, api_last_draw,
              (SELECT pr.prediction_content FROM prediction_record pr
                WHERE pr.platform_name = platform_info.plat_name AND pr.channel_name = platform_info.plat_predict_name
                  AND pr.deleted_at IS NULL ORDER BY pr.draw_date DESC, pr.id DESC LIMIT 1) last_content
         FROM platform_info WHERE deleted_at IS NULL AND plat_status=1 AND api_enabled=1
         ORDER BY plat_name, plat_predict_name`,
    ),
    // 今日采集结果：同栏目当天可能被「拉取」和「保存」各记一次，按栏目取当天最大解析数后再按类型汇总
    query<{ type: string; n: number }>(
      `SELECT COALESCE(i.plat_type, '未分类') type, SUM(x.n) n
         FROM (
           SELECT l.source_id, MAX(l.parsed_count) n
             FROM conf_fetch_log l
             JOIN conf_fetch_task t ON t.id = l.task_id
            WHERE DATE(t.started_at) = CURDATE() AND l.source_id > 0
            GROUP BY l.source_id
         ) x
         LEFT JOIN platform_info i ON i.id = x.source_id AND i.deleted_at IS NULL
        GROUP BY COALESCE(i.plat_type, '未分类')`,
    ),
    // 今日已采到数据的栏目（用于计算「未录入」启用栏目数）
    query<{ pid: number }>(
      `SELECT DISTINCT l.source_id pid
         FROM conf_fetch_log l
         JOIN conf_fetch_task t ON t.id = l.task_id
        WHERE DATE(t.started_at) = CURDATE() AND l.parsed_count > 0 AND l.source_id > 0`,
    ),
    // 今天已成功拉取过的栏目（仅补未获取 / 「今日已采」筛选用，口径与 api_last_fetch_at 一致）
    query<{ pid: number }>(
      `SELECT id pid FROM platform_info
        WHERE deleted_at IS NULL AND plat_status = 1 AND api_enabled = 1
          AND DATE(api_last_fetch_at) = CURDATE()`,
    ),
  ]);

  const t = today[0];
  const tasks = Number(t?.tasks ?? 0);
  // 「支持」与数据源页统一：网址格式可识别 + 该类型有采集配置（不看开关）
  const apiChannels = await listApiChannels();
  const supported = apiChannels.filter((c) => c.urlKind !== 'none' && c.typeSupported).length;
  return NextResponse.json({
    sources: { total: Number(src[0]?.total ?? 0), enabled: Number(src[0]?.enabled ?? 0), supported },
    today: { tasks, inserted: Number(t?.ins ?? 0), updated: Number(t?.upd ?? 0), pending: Number(t?.pend ?? 0), failed: Number(t?.fail ?? 0), successRate: tasks ? Math.round((Number(t?.ok ?? 0) / tasks) * 100) : null },
    pendingTotal: Number(pend[0]?.n ?? 0),
    latestDraw: latestDraw[0] ?? null,
    platforms: plats,
    todayTypes,
    todayEnteredPids: todayPids.map((r) => Number(r.pid)),
    fetchedTodayPids: fetchedToday.map((r) => Number(r.pid)),
  }, { headers: NO_STORE });
}
