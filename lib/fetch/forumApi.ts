// 论坛站点 API 客户端（forum_api 型数据源）
// 站点结构：{base}/api/v1/users/{userId}/forums/history?per_page=N
// 特性：无鉴权；page 无效、只能靠 per_page 拉取；响应为 JSON 数组
import { postJsonLikeBrowser, getJson } from './http';

export type ForumPost = {
  id: number;
  user_id: number;
  lottery: string;
  year: number;
  draw: number;
  topic: string;
  content: string;
  created_at: string;
  published_at: string;
  user?: { id: number; nickname: string; avatar: string };
};

export type FetchResult =
  | { ok: true; httpStatus: number; posts: ForumPost[]; ms: number }
  | { ok: false; error: string; httpStatus: number; ms: number };

/** 拉取某用户的帖子历史。重试 1 次，间隔 800ms。 */
export async function fetchUserHistory(
  baseUrl: string,
  userId: number,
  perPage = 100,
): Promise<FetchResult> {
  const url = `${baseUrl.replace(/\/+$/, '')}/api/v1/users/${userId}/forums/history?per_page=${perPage}`;
  const t0 = Date.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await getJson(url);
    if (r.ok) {
      const ms = Date.now() - t0;
      if (!Array.isArray(r.data)) return { ok: false, error: '响应顶层不是数组', httpStatus: r.status, ms };
      return { ok: true, httpStatus: r.status, posts: r.data as ForumPost[], ms };
    }
    // 4xx 不重试（站点不会因为重试变好）；网络错误/超时/5xx 重试一次
    if (r.status >= 400 && r.status < 500) {
      return { ok: false, error: `HTTP ${r.status}`, httpStatus: r.status, ms: Date.now() - t0 };
    }
    if (attempt === 0) await sleep(800);
  }
  const last = await getJson(url);
  if (last.ok) {
    const ms = Date.now() - t0;
    if (!Array.isArray(last.data)) return { ok: false, error: '响应顶层不是数组', httpStatus: last.status, ms };
    return { ok: true, httpStatus: last.status, posts: last.data as ForumPost[], ms };
  }
  return { ok: false, error: last.error, httpStatus: last.status, ms: Date.now() - t0 };
}

/** 拉取单帖详情（列表接口的 content 可能只保留前几期，详情页才是完整正文） */
export async function fetchForumPost(baseUrl: string, id: number): Promise<
  { ok: true; data: ForumPost } | { ok: false; error: string }
> {
  const r = await getJson(`${baseUrl.replace(/\/+$/, '')}/api/v1/forums/${id}`);
  if (!r.ok) return { ok: false, error: r.error };
  if (!r.data || typeof r.data !== 'object') return { ok: false, error: '帖子详情格式无法识别' };
  return { ok: true, data: r.data as ForumPost };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 保留给未来 POST 型接口（与 sync/upstream.ts 风格一致）
export { postJsonLikeBrowser };
