// 数据源：直接读 platform_info（接口获取配置已并入该表，见 lottery_14 / lottery_15）
// 支持两类采集方式（api_method）：
//   forum_api  —— 论坛用户页（17图库）：https://站点/#/users/{userId}/forums/{postId}，JSON 接口，一帖一期
//   topic_html —— topic 静态页（123开奖等）：https://站点/topic/{id}.html，正文在内容脚本里 base64 编码，一页全部历史期
// 采集地址 = plat_web_url（平台信息·完整网页地址）。api_url 字段已废弃，不再读写。
import { query } from '@/lib/db';
import { EXPECT_COUNT, CHOICE_TYPES } from './parser';
import { normalizeParseModes, isSkipMode, type ParseModeKey } from './parseModes';
import { parseGalleryUrl } from './gallery';

/** 从采集地址提取论坛 baseUrl / userId；非论坛 URL 返回 null */
export function extractFromPlatUrl(url: string): { baseUrl: string; userId: number } | null {
  const m = String(url ?? '').match(/^(https?:\/\/[^/]+)\/?#\/users\/(\d+)\/forums\//);
  if (!m) return null;
  return { baseUrl: m[1], userId: Number(m[2]) };
}

/** 从采集地址提取 topic 页地址；非 topic URL 返回 null */
export function extractTopicUrl(url: string): string | null {
  const m = String(url ?? '').match(/^(https?:\/\/[^/]+\/topic\/\d+\.html)$/);
  return m ? m[1] : null;
}

/** 从采集地址提取 article 页地址（1588 等 /Article/ar_content/id/*.html）；正文直接在 HTML 里 */
export function extractArticleUrl(url: string): string | null {
  const m = String(url ?? '').match(/^(https?:\/\/[^/]+\/Article\/ar_content\/id\/\d+(?:\/tid\/\d+)?\.html)$/);
  return m ? m[1] : null;
}

export type ApiChannel = {
  id: number;                    // platform_info.id
  platName: string;              // plat_name 平台名
  channelName: string;           // plat_predict_name 栏目名
  channelUrlName: string | null; // plat_url_name
  predictType: string;           // plat_type
  sourceSheet: string;           // source_sheet
  webUrl: string;                // plat_web_url（完整网页地址，即采集地址）
  effUrl: string;                // 有效采集地址 = webUrl
  apiEnabled: boolean;
  apiMethod: string | null;       // forum_api | topic_html | article_html
  urlKind: 'forum' | 'topic' | 'article' | 'gallery' | 'none';  // 有效地址属于哪种采集格式
  galleryId: number | null;      // 图库 galleries/{id}
  contentLabel: string | null;
  perPage: number;
  baseUrl: string | null;        // 论坛格式解析出的 baseUrl
  userId: number | null;         // 论坛格式解析出的 userId
  topicUrl: string | null;      // topic 格式解析出的页面地址
  articleUrl: string | null;    // article 格式解析出的页面地址
  typeSupported: boolean;         // predict_type 是否可解析（4/6/7/8/9肖）
  platStatus: number;             // 平台状态：1启用 0停用
  lastFetchAt: string | null;
  lastDraw: number | null;
  fetchTag: string | null;       // fetch_tag 采集能力标签（一键打标/人工维护）
  fetchMessage: string | null;   // 最近一次采集/试采结果提示
  parseModes: ParseModeKey[];    // 解析方案有序列表
};

function rowToChannel(r: any): ApiChannel {
  const eff = r.plat_web_url || '';
  const ex = extractFromPlatUrl(eff);
  const topic = ex ? null : extractTopicUrl(eff);
  const article = ex || topic ? null : extractArticleUrl(eff);
  const gallery = ex || topic || article ? null : parseGalleryUrl(eff);
  return {
    id: r.id,
    platName: r.plat_name,
    channelName: r.plat_predict_name,
    channelUrlName: r.plat_url_name ?? null,
    predictType: r.plat_type,
    sourceSheet: r.source_sheet ?? '',
    webUrl: r.plat_web_url ?? '',
    effUrl: eff,
    apiEnabled: Number(r.api_enabled) === 1,
    // api_method 为空时按网址格式自动判定（兼容历史数据 method 未填但网址合法的情况）
    apiMethod: r.api_method ?? (ex ? 'forum_api' : topic ? 'topic_html' : article ? 'article_html' : gallery ? 'gallery_api' : null),
    urlKind: ex ? 'forum' : topic ? 'topic' : article ? 'article' : gallery ? 'gallery' : 'none',
    galleryId: gallery?.galleryId ?? null,
    contentLabel: r.api_content_label ?? null,
    perPage: Number(r.api_per_page ?? 30),
    baseUrl: ex?.baseUrl ?? null,
    userId: ex?.userId ?? null,
    topicUrl: topic,
    articleUrl: article,
    typeSupported: !!EXPECT_COUNT[r.plat_type] || CHOICE_TYPES.has(r.plat_type),
    platStatus: Number(r.plat_status) === 1 ? 1 : 0,
    lastFetchAt: r.api_last_fetch_at ?? null,
    lastDraw: r.api_last_draw ?? null,
    fetchTag: r.fetch_tag ?? null,
    fetchMessage: r.fetch_message ?? null,
    parseModes: normalizeParseModes(r.parse_modes),
  };
}

/** fetch_tag 列是否已建（lottery_18 迁移前兼容：未建列时读 NULL、不写，避免报错） */
let fetchTagColCache: boolean | null = null;
export async function hasFetchTagCol(): Promise<boolean> {
  if (fetchTagColCache === null) {
    const r = await query<{ c: number }>(
      `SELECT COUNT(*) c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'platform_info' AND COLUMN_NAME = 'fetch_tag'`,
    );
    fetchTagColCache = Number(r[0]?.c ?? 0) > 0;
  }
  return fetchTagColCache;
}

let fetchMessageColCache: boolean | null = null;
export async function hasFetchMessageCol(): Promise<boolean> {
  if (fetchMessageColCache === null) {
    const r = await query<{ c: number }>(
      `SELECT COUNT(*) c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'platform_info' AND COLUMN_NAME = 'fetch_message'`,
    );
    fetchMessageColCache = Number(r[0]?.c ?? 0) > 0;
  }
  return fetchMessageColCache;
}

/** 列出平台信息中可作为接口数据源的栏目（未删除 & 启用状态），带解析结果 */
export async function listApiChannels(opts?: { includeDisabled?: boolean }): Promise<ApiChannel[]> {
  const tagCol = (await hasFetchTagCol()) ? 'fetch_tag' : 'NULL AS fetch_tag';
  const msgCol = (await hasFetchMessageCol()) ? 'fetch_message' : 'NULL AS fetch_message';
  const rows = await query<any>(
    `SELECT id, plat_name, plat_predict_name, plat_url_name, plat_type, source_sheet, plat_status, plat_web_url,
            api_enabled, api_method, api_content_label, api_per_page, api_last_fetch_at, api_last_draw,
            ${tagCol}, ${msgCol}, parse_modes
       FROM platform_info
      WHERE deleted_at IS NULL ${opts?.includeDisabled ? '' : 'AND plat_status = 1'}
      ORDER BY plat_name, source_sheet, plat_sort_no, plat_predict_name`,
  );
  return rows.map(rowToChannel);
}

/** 取一批启用中的可拉取栏目（供 fetch 用）：论坛需 baseUrl；其它 HTML 型有网址即可（通用抓取自动适配） */
export async function loadEnabledChannels(ids?: number[] | null): Promise<ApiChannel[]> {
  const all = await listApiChannels();
  return all.filter((c) =>
    c.apiEnabled && c.typeSupported && !isSkipMode(c.parseModes)
    && (c.urlKind === 'forum' ? !!c.baseUrl : !!c.effUrl)
    && (!ids?.length || ids.includes(c.id)),
  );
}

/**
 * 更新接口配置。采集地址统一用 plat_web_url（api_url 已废弃，不再读写）。
 * 开启（apiEnabled=true）时按有效地址格式自动判定采集方式：
 *   论坛格式 → forum_api（17图库）；topic 格式 → topic_html（123开奖 等）
 * 类型须为 4/6/7/8/9肖。
 */
export async function patchApiConfig(
  id: number,
  patch: { apiEnabled?: boolean; contentLabel?: string | null; perPage?: number; fetchTag?: string | null; parseModes?: unknown },
): Promise<{ ok: boolean; error?: string }> {
  const rows = await query<any>(
    `SELECT id, plat_web_url, plat_type FROM platform_info WHERE id = ? AND deleted_at IS NULL`,
    [id],
  );
  if (!rows.length) return { ok: false, error: '平台栏目不存在' };
  const cur = rows[0];

  if (patch.apiEnabled !== undefined) {
    if (patch.apiEnabled) {
      // 不再阻止网址格式：能判定就记 method，判不出留空（后续逐步适配），均可开启
      const eff = cur.plat_web_url || '';
      const method = extractFromPlatUrl(eff) ? 'forum_api' : extractTopicUrl(eff) ? 'topic_html' : null;
      await query(`UPDATE platform_info SET api_enabled = 1, api_method = ? WHERE id = ?`, [method, id]);
    } else {
      await query(`UPDATE platform_info SET api_enabled = 0, api_method = NULL WHERE id = ?`, [id]);
    }
  }

  const sets: string[] = [];
  const params: any[] = [];
  if (patch.contentLabel !== undefined) { sets.push('api_content_label = ?'); params.push(patch.contentLabel || null); }
  if (patch.perPage !== undefined) { sets.push('api_per_page = ?'); params.push(Math.max(5, Math.min(5000, Number(patch.perPage)))); }
  if (patch.fetchTag !== undefined && (await hasFetchTagCol())) { sets.push('fetch_tag = ?'); params.push(patch.fetchTag || null); }
  if (patch.parseModes !== undefined) { sets.push('parse_modes = CAST(? AS JSON)'); params.push(JSON.stringify(normalizeParseModes(patch.parseModes))); }
  if (sets.length) await query(`UPDATE platform_info SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
  return { ok: true };
}
