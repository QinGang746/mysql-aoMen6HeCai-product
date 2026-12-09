// 自动采集调度：拉取所有启用栏目最新一期 → 按策略自动保存（新增/更新）→ 结算 → 任务日志（trigger=cron）。
// 触发方式：① 外部 cron / pm2 定时 POST /api/system/autofetch/cron；② 页面「立即采集」按钮。
// 调度设置存 conf_system_setting：autofetch_enabled / autofetch_times / autofetch_strategy。
import { query } from '@/lib/db';
import { fetchForReview, saveReviewed, type ReviewRow } from './task';
import type { SaveItem } from './ingest';

export type ScheduleSettings = { enabled: boolean; times: string; strategy: string };

export async function loadSchedule(): Promise<ScheduleSettings> {
  const rows = await query<{ setting_key: string; setting_value: string }>(
    `SELECT setting_key, setting_value FROM conf_system_setting
      WHERE setting_key IN ('autofetch_enabled','autofetch_times','autofetch_strategy')`,
  );
  const m = Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value]));
  return {
    enabled: m.autofetch_enabled === '1',
    times: m.autofetch_times ?? '22:40,12:30',
    strategy: m.autofetch_strategy ?? 'auto',
  };
}

export async function saveSchedule(s: Partial<ScheduleSettings>, operatorId: number | null): Promise<void> {
  const entries: [string, string][] = [];
  if (s.enabled !== undefined) entries.push(['autofetch_enabled', s.enabled ? '1' : '0']);
  if (s.times !== undefined) entries.push(['autofetch_times', s.times]);
  if (s.strategy !== undefined) entries.push(['autofetch_strategy', s.strategy]);
  for (const [k, v] of entries) {
    await query(
      `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [k, v, operatorId],
    );
  }
}

function toSaveItem(r: ReviewRow): SaveItem {
  return {
    platformId: r.platformId, platformName: r.platformName, channelName: r.channelName,
    channelUrlName: r.channelUrlName, sourceSheet: r.sourceSheet, predictType: r.predictType,
    postId: r.postId, drawYear: r.drawYear, drawNo: r.drawNo, zodiacs: r.zodiacs, killed: r.killed,
    urlDisplay: r.urlDisplay, urlTarget: r.urlTarget,
  };
}

export type AutoFetchResult = {
  taskNo: string; channels: number; parsed: number;
  errors: { channelName: string; error: string }[];
  saved: { results: unknown[]; taskNo: string; settled: number; flushed: number } | { error: 'LOCKED' } | null;
  skippedSame: number;
};

/** 拉取最新一期并自动保存（新增/更新；未变跳过；无开奖日期的进挂起区）。trigger 决定日志类型。
 *  onlyMissingToday=true 时跳过今天已成功拉取过的栏目（按 platform_info.api_last_fetch_at）。 */
export async function runAutoFetch(trigger: 'cron' | 'manual' = 'cron', opts?: { onlyMissingToday?: boolean }): Promise<AutoFetchResult> {
  const fr = await fetchForReview({ maxDraws: 1, skipFetchedToday: !!opts?.onlyMissingToday });
  const need = fr.rows.filter((r) => r.dbStatus !== 'same');
  const skippedSame = fr.rows.length - need.length;
  let saved: AutoFetchResult['saved'] = null;
  if (need.length) {
    saved = await saveReviewed(need.map(toSaveItem), null, trigger === 'cron' ? 'cron' : 'manual');
  }
  return { taskNo: fr.taskNo, channels: fr.channels, parsed: fr.rows.length, errors: fr.errors, saved, skippedSame };
}