// 平台提取器（通用版）：按预测类型从 17图库 栏目接口枚举作者 → 解析预览 + 最新帖详情
// → 与 prediction_record 比对 → 写暂存表；确认后再落库。
//
// 类型可扩展：conf_entry_check_type 配置 tag_id（栏目接口 tags 参数）、expect_count、parser。
//   zodiac  → 9肖/8肖/7肖/6肖/4肖/2肖，按 expect_count 个不重复生肖
//   color   → 波色（红波、蓝波、绿波，可多选）
//   size    → 大小（大/小）
//   parity  → 单双（单/双）
//   jiaYe   → 家野（家/野）
import { pool, query } from '@/lib/db';
import { getJson } from './http';

export type ParserKind = 'zodiac' | 'color' | 'size' | 'parity' | 'jiaYe';

/** 数据源（平台连接配置）：地址、路径模板、参数名、响应类型都从表里读 */
export type SourceConfig = {
  source_key: string;
  name: string;
  api_base: string;
  category_path: string;
  detail_path: string;
  web_url_template: string;
  tag_param: string;
  per_page_param: string;
  cursor_param: string;
  page_param: string;
  response_type: 'cursor_json' | 'page_json';
  enabled: number;
  remark: string | null;
};

export type EntryTypeConfig = {
  source_key: string;
  predict_type: string;
  tag_id: number | null;
  expect_count: number;
  parser: ParserKind;
  enabled: number;
  remark: string | null;
  source: SourceConfig;
};

export type ParsedDraw = { drawNo: number; value: string; killed: string };

export type AuthorSummary = {
  nickname: string;
  channelName: string;
  platformId: number | null;
  draws: number;
  newCount: number;
  sameCount: number;
  diffCount: number;
  pending: number;
  isNew: boolean;
  note: string;
};

export type PreviewSummary = {
  batchNo: string;
  sourceKey: string;
  sourceName: string;
  predictType: string;
  tagId: number;
  year: number;
  lottery: string;
  authors: number;
  parsed: number;
  newCount: number;
  sameCount: number;
  diffCount: number;
  pending: number;
  newAuthors: number;
  elapsedMs: number;
  errors: string[];
  authorRows: AuthorSummary[];
};

export type StageRow = {
  id: number;
  batch_no: string;
  predict_type: string;
  platform_id: number | null;
  platform_name: string;
  channel_name: string;
  channel_url_name: string | null;
  source_sheet: string;
  post_id: number;
  draw_year: number;
  draw_no: number;
  prediction_content: string;
  killed_content: string | null;
  db_status: 'new' | 'same' | 'diff' | 'pending';
  db_content: string | null;
  draw_date: string | null;
  hit_result: '命中' | '未命中' | '待开奖';
  url_target: string | null;
  applied_at: string | null;
};

const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const ZODIAC_SET = new Set(ZODIAC.split(''));
const COLORS = ['红波', '蓝波', '绿波'];
const HOME_ZODIAC = new Set('牛马羊鸡狗猪'.split(''));
const pad3 = (n: number) => String(n).padStart(3, '0');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 简单并发池：限制同时进行的异步任务数 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return results;
}

/* ============================== 数据源 / 类型配置 ============================== */

const SOURCE_COLS = `s.source_key AS s_source_key, s.name AS s_name, s.api_base AS s_api_base,
  s.category_path AS s_category_path, s.detail_path AS s_detail_path, s.web_url_template AS s_web_url_template,
  s.tag_param AS s_tag_param, s.per_page_param AS s_per_page_param, s.cursor_param AS s_cursor_param,
  s.page_param AS s_page_param, s.response_type AS s_response_type, s.enabled AS s_enabled, s.remark AS s_remark`;

function rowToSource(r: any): SourceConfig {
  return {
    source_key: r.s_source_key ?? r.source_key ?? '',
    name: r.s_name ?? r.name ?? '',
    api_base: r.s_api_base ?? r.api_base ?? '',
    category_path: r.s_category_path ?? r.category_path ?? '',
    detail_path: r.s_detail_path ?? r.detail_path ?? '',
    web_url_template: r.s_web_url_template ?? r.web_url_template ?? '/#/users/{userId}/forums/{postId}',
    tag_param: r.s_tag_param ?? r.tag_param ?? 'tags',
    per_page_param: r.s_per_page_param ?? r.per_page_param ?? 'per_page',
    cursor_param: r.s_cursor_param ?? r.cursor_param ?? 'cursor',
    page_param: r.s_page_param ?? r.page_param ?? 'page',
    response_type: (r.s_response_type ?? r.response_type ?? 'cursor_json') as SourceConfig['response_type'],
    enabled: Number(r.s_enabled ?? r.enabled ?? 0),
    remark: r.s_remark ?? r.remark ?? null,
  };
}

function rowToType(r: any): EntryTypeConfig {
  return {
    source_key: r.source_key ?? '17tuku',
    predict_type: r.predict_type,
    tag_id: r.tag_id == null ? null : Number(r.tag_id),
    expect_count: Number(r.expect_count ?? 0),
    parser: r.parser as ParserKind,
    enabled: Number(r.enabled ?? 0),
    remark: r.remark ?? null,
    source: rowToSource(r),
  };
}

/** 数据源列表（平台地址、路径模板、参数名、响应类型） */
export async function listEntrySources(): Promise<SourceConfig[]> {
  const rows = await query<any>(
    `SELECT ${SOURCE_COLS}
       FROM conf_entry_check_source s
      WHERE s.enabled = 1
      ORDER BY s.source_key`,
  );
  return rows.map(rowToSource);
}

/** 类型列表；传 sourceKey 时只返回该数据源下的类型 */
export async function listEntryTypes(sourceKey?: string | null): Promise<EntryTypeConfig[]> {
  const where = ['t.enabled = 1', 's.enabled = 1'];
  const params: any[] = [];
  if (sourceKey) { where.push('t.source_key = ?'); params.push(sourceKey); }
  const rows = await query<any>(
    `SELECT t.source_key, t.predict_type, t.tag_id, t.expect_count, t.parser, t.enabled, t.remark,
            ${SOURCE_COLS}
       FROM conf_entry_check_type t
       JOIN conf_entry_check_source s ON s.source_key = t.source_key
      WHERE ${where.join(' AND ')}
      ORDER BY t.source_key, FIELD(t.predict_type, '9肖','8肖','7肖','6肖','4肖','2肖','波色','大小','单双','家野')`,
    params,
  );
  return rows.map(rowToType);
}

export async function getEntryType(predictType: string, sourceKey = '17tuku'): Promise<EntryTypeConfig | null> {
  const rows = await query<any>(
    `SELECT t.source_key, t.predict_type, t.tag_id, t.expect_count, t.parser, t.enabled, t.remark,
            ${SOURCE_COLS}
       FROM conf_entry_check_type t
       JOIN conf_entry_check_source s ON s.source_key = t.source_key
      WHERE t.predict_type = ? AND t.source_key = ? AND t.enabled = 1 AND s.enabled = 1
      LIMIT 1`,
    [predictType, sourceKey],
  );
  if (!rows.length) return null;
  return rowToType(rows[0]);
}

/* ============================== 正文解析 ============================== */

function toPlain(html: string): string {
  return String(html ?? '')
    .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>|<\/div>|<\/li>|<\/tr>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function zodiacRuns(text: string): Array<[number, number, string]> {
  const out: Array<[number, number, string]> = [];
  let i = 0;
  while (i < text.length) {
    if (ZODIAC_SET.has(text[i])) {
      const start = i;
      while (i < text.length && ZODIAC_SET.has(text[i])) i++;
      out.push([start, i, text.slice(start, i)]);
    } else i++;
  }
  return out;
}

function mergeRuns(text: string, runs: Array<[number, number, string]>): Array<[number, number, string]> {
  if (!runs.length) return [];
  const merged: Array<[number, number, string]> = [runs[0].slice() as [number, number, string]];
  for (const r of runs.slice(1)) {
    const prev = merged[merged.length - 1];
    const gap = text.slice(prev[1], r[0]);
    if (/^[\s、，,／/·.。\-]*$/.test(gap) && prev[2].length + r[2].length <= 12) {
      prev[1] = r[1];
      prev[2] += r[2];
    } else {
      merged.push(r.slice() as [number, number, string]);
    }
  }
  return merged;
}

function firstLine(content: string): string {
  const line = toPlain(content).split('\n').map((s) => s.trim()).find(Boolean) ?? '';
  return line.slice(0, 60);
}

/** 期号 → 该年日历上的大约日期，用于剔除帖子里拼接的上一年尾段 */
function impliedDate(drawNo: number, year: number): number {
  const d = new Date(Date.UTC(year, 0, 1));
  d.setUTCDate(d.getUTCDate() + drawNo - 1);
  return d.getTime();
}

function postTime(createdAt: string | null | undefined): number | null {
  const t = Date.parse(String(createdAt ?? '').replace(' ', 'T') + 'Z');
  return Number.isNaN(t) ? null : t;
}

function filterByPostTime<T extends { drawNo: number }>(items: T[], createdAt: string | null | undefined, year: number): T[] {
  const t = postTime(createdAt);
  if (t == null) return items;
  const limit = t + 10 * 24 * 3600 * 1000;
  return items.filter((p) => impliedDate(p.drawNo, year) <= limit);
}

/**
 * 解析一篇正文里的多期预测。
 * 按每个「NNN期」切分段（期号与生肖可能被 <br> 分到两行），段内取「开」之前的内容。
 */
export function parseContent(content: string, cfg: EntryTypeConfig): ParsedDraw[] {
  const plain = toPlain(content);
  const marks = [...plain.matchAll(/(\d{2,3})\s*期/g)];
  const parsed: ParsedDraw[] = [];
  const seen = new Set<number>();

  for (let i = 0; i < marks.length; i++) {
    const drawNo = Number(marks[i][1]);
    if (seen.has(drawNo)) continue;
    const seg = plain.slice(marks[i].index, marks[i + 1]?.index ?? plain.length);
    const beforeKai = seg.split('开')[0] ?? seg;
    let value = '';
    let killed = '';

    if (cfg.parser === 'zodiac') {
      const runs = mergeRuns(beforeKai, zodiacRuns(beforeKai));
      const candidates = runs.filter((r) => r[2].length >= cfg.expect_count);
      if (!candidates.length) continue;
      const chars = candidates[candidates.length - 1][2];
      const zs: string[] = [];
      for (const c of chars) {
        if (!zs.includes(c)) zs.push(c);
        if (zs.length === cfg.expect_count) break;
      }
      if (zs.length !== cfg.expect_count || new Set(zs).size !== cfg.expect_count) continue;
      value = zs.join('');
      killed = [...ZODIAC].filter((z) => !zs.includes(z)).join('');
    } else if (cfg.parser === 'color') {
      const found = [...beforeKai.matchAll(/[红蓝绿]/g)].map((m) => `${m[0]}波`);
      const uniq = [...new Set(found)];
      if (!uniq.length) continue;
      value = uniq.join('、');
      killed = COLORS.filter((c) => !uniq.includes(c)).join('、');
    } else if (cfg.parser === 'size') {
      const m = beforeKai.match(/[大小]/);
      if (!m) continue;
      value = m[0];
      killed = value === '大' ? '小' : '大';
    } else if (cfg.parser === 'parity') {
      const m = beforeKai.match(/[单双]/);
      if (!m) continue;
      value = m[0];
      killed = value === '单' ? '双' : '单';
    } else {
      const m = beforeKai.match(/[家野]/);
      if (!m) continue;
      // 落库统一使用「家禽 / 野兽」，不能存成单字「家 / 野」
      value = m[0] === '家' ? '家禽' : '野兽';
      killed = value === '家禽' ? '野兽' : '家禽';
    }

    seen.add(drawNo);
    parsed.push({ drawNo, value, killed });
  }
  if (!parsed.length) return [];

  // 正文可能把上一年尾段拼在后面（334→001 后接 365→202），按首个连续方向截断
  const direction = parsed.length > 1 ? Math.sign(parsed[1].drawNo - parsed[0].drawNo) || 1 : 1;
  let cut = parsed.length;
  for (let i = 1; i < parsed.length; i++) {
    const d = Math.sign(parsed[i].drawNo - parsed[i - 1].drawNo);
    if (d !== 0 && d !== direction) { cut = i; break; }
  }
  return parsed.slice(0, cut);
}

/* ============================== 栏目接口 ============================== */

type CategoryPost = {
  id: number;
  status: string;
  user_id: number;
  lottery: string;
  year: number;
  draw: number;
  topic: string;
  content: string;
  created_at: string;
  user: { id: number; nickname: string };
};

/** 栏目接口 URL：路径模板 + 参数名都来自数据源配置 */
function buildCategoryUrl(
  cfg: SourceConfig,
  p: { year: number; tagId: number; perPage: number; cursor?: string | null; page?: number | null },
): string {
  let path = cfg.category_path
    .replace('{year}', String(p.year))
    .replace('{tag}', String(p.tagId))
    .replace('{perPage}', String(p.perPage));
  if (p.cursor != null) path = path.replace('{cursor}', encodeURIComponent(p.cursor));
  if (p.page != null) path = path.replace('{page}', String(p.page));
  const u = new URL(path, cfg.api_base);
  // 模板里没带的参数，按配置的参数名补齐
  if (!u.searchParams.has(cfg.tag_param)) u.searchParams.set(cfg.tag_param, String(p.tagId));
  if (!u.searchParams.has(cfg.per_page_param)) u.searchParams.set(cfg.per_page_param, String(p.perPage));
  if (cfg.response_type === 'cursor_json' && p.cursor && !u.searchParams.has(cfg.cursor_param)) {
    u.searchParams.set(cfg.cursor_param, p.cursor);
  }
  if (cfg.response_type === 'page_json' && p.page != null && !u.searchParams.has(cfg.page_param)) {
    u.searchParams.set(cfg.page_param, String(p.page));
  }
  return u.toString();
}

function buildDetailUrl(cfg: SourceConfig, postId: number): string {
  return new URL(cfg.detail_path.replace('{postId}', String(postId)), cfg.api_base).toString();
}

function buildWebUrl(cfg: SourceConfig, userId: number | string, postId: number | string): string {
  const template = cfg.web_url_template || '/#/users/{userId}/forums/{postId}';
  const path = template.replace('{userId}', String(userId)).replace('{postId}', String(postId));
  return /^https?:\/\//i.test(path) ? path : new URL(path, cfg.api_base).toString();
}

/**
 * 拉取栏目帖子。
 * - cursor_json：?tags=&per_page=&cursor=，响应 {success,data[],next_cursor}
 * - page_json：?tags=&per_page=&page=，响应 {success,data[],total/last_page}
 */
export async function fetchCategoryPosts(
  cfg: SourceConfig,
  opts: { year: number; tagId: number; perPage?: number; maxPages?: number },
) {
  const perPage = Math.max(1, Math.min(200, opts.perPage ?? 200));
  const maxPages = Math.max(1, opts.maxPages ?? 50);
  const posts: CategoryPost[] = [];
  let cursor: string | null = null;
  let page = 0;
  let hasMore = true;
  do {
    page++;
    const url = buildCategoryUrl(cfg, {
      year: opts.year, tagId: opts.tagId, perPage,
      cursor: cfg.response_type === 'cursor_json' ? cursor : null,
      page: cfg.response_type === 'page_json' ? page : null,
    });
    // 栏目接口偶发 5xx/连接重置，重试 3 次
    let d: any = null;
    let lastErr = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await getJson(url);
      if (r.ok) { d = r.data as any; break; }
      lastErr = r.error;
      if (attempt < 2) await sleep(400 * (attempt + 1));
    }
    if (!d) throw new Error(`栏目接口失败（已重试 3 次）：${lastErr}`);
    if (!d?.success || !Array.isArray(d.data)) throw new Error(`栏目接口异常：${d?.message ?? '响应格式不对'}`);
    posts.push(...(d.data as CategoryPost[]));
    if (cfg.response_type === 'cursor_json') {
      cursor = d.next_cursor || null;
      hasMore = !!cursor;
    } else {
      const last = Number(d.last_page ?? 0);
      const total = Number(d.total ?? 0);
      hasMore = last ? page < last : total ? page * perPage < total : (d.data as any[]).length === perPage;
      cursor = null;
    }
  } while (hasMore && page < maxPages);
  return { posts, pages: page, hasMore };
}

/* ============================== 预览 ============================== */

function batchNo(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `entrycheck:${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}

async function loadDrawMap(year: number) {
  const rows = await query<any>(
    `SELECT issue_number,
            DATE_FORMAT(draw_date,'%Y-%m-%d') AS draw_date,
            special_number, special_zodiac, special_color
       FROM draw_history WHERE draw_year = ? AND status = 1`,
    [year],
  );
  const map = new Map<number, { drawDate: string; specialNumber: number | null; specialZodiac: string; specialColor: string }>();
  for (const r of rows) {
    map.set(Number(r.issue_number), {
      drawDate: r.draw_date,
      specialNumber: r.special_number == null ? null : Number(r.special_number),
      specialZodiac: String(r.special_zodiac ?? ''),
      specialColor: String(r.special_color ?? ''),
    });
  }
  return map;
}

function hitOf(cfg: EntryTypeConfig, value: string, d: { specialNumber: number | null; specialZodiac: string; specialColor: string } | undefined): '命中' | '未命中' | '待开奖' {
  if (!d) return '待开奖';
  if (cfg.parser === 'zodiac') {
    if (!d.specialZodiac) return '待开奖';
    return value.includes(d.specialZodiac) ? '命中' : '未命中';
  }
  if (cfg.parser === 'color') {
    if (!d.specialColor) return '待开奖';
    return value.includes(d.specialColor) ? '命中' : '未命中';
  }
  if (d.specialNumber == null) return '待开奖';
  if (cfg.parser === 'size') {
    return (d.specialNumber <= 24 ? '小' : '大') === value ? '命中' : '未命中';
  }
  if (cfg.parser === 'parity') {
    return (d.specialNumber % 2 === 1 ? '单' : '双') === value ? '命中' : '未命中';
  }
  // jiaYe
  if (!d.specialZodiac) return '待开奖';
  return (HOME_ZODIAC.has(d.specialZodiac) ? '家禽' : '野兽') === value ? '命中' : '未命中';
}

export async function runEntryPreview(opts: {
  predictType: string;
  year: number;
  tagId: number | null;
  lottery: string;
  maxPages?: number;
  minDraws?: number;
  detailConcurrency?: number;
  sourceKey?: string;
}): Promise<PreviewSummary> {
  const t0 = Date.now();
  const sourceKey = opts.sourceKey ?? '17tuku';
  const cfg = await getEntryType(opts.predictType, sourceKey);
  if (!cfg) throw new Error(`数据源 ${sourceKey} 下没有启用的类型 ${opts.predictType}`);
  const tagId = Number(opts.tagId ?? cfg.tag_id ?? 0);
  if (!tagId) throw new Error(`类型 ${opts.predictType} 尚未配置 tags 参数，请先在 conf_entry_check_type 里补 tag_id`);

  // 1) 栏目翻页
  const { posts, pages, hasMore } = await fetchCategoryPosts(cfg.source, { year: opts.year, tagId, maxPages: opts.maxPages ?? 50 });
  if (!posts.length) throw new Error('栏目接口返回 0 帖');

  // 2) 按作者分组
  const authors = new Map<string, { user: { id: number; nickname: string }; posts: CategoryPost[] }>();
  for (const p of posts) {
    if (!p?.user?.id || p.status !== 'published') continue;
    if (opts.lottery !== 'all' && p.lottery !== opts.lottery) continue;
    const key = String(p.user.id);
    if (!authors.has(key)) authors.set(key, { user: p.user, posts: [] });
    authors.get(key)!.posts.push(p);
  }
  for (const a of authors.values()) a.posts.sort((x, y) => y.id - x.id);

  // 3) platform_info 映射（昵称优先；老栏目名不在 feed 里 → 改名沿用）
  const platRows = await query<any>(
    `SELECT id, plat_type, plat_name, plat_predict_name, plat_url_name, plat_web_url, source_sheet
       FROM platform_info
      WHERE plat_name='17图库' AND plat_type=? AND deleted_at IS NULL`,
    [opts.predictType],
  );
  const byUid = new Map<string, any>();
  const byNick = new Map<string, any>();
  for (const r of platRows) {
    const uid = String(r.plat_web_url ?? '').match(/users\/(\d+)/)?.[1];
    if (uid) byUid.set(uid, r);
    byNick.set(r.plat_predict_name, r);
  }
  const feedNicknames = new Set([...authors.values()].map((a) => a.user.nickname));
  const drawMap = await loadDrawMap(opts.year);
  const [existRows] = await pool.query(
    `SELECT channel_name, issue_number, prediction_content
       FROM prediction_record
      WHERE platform_name='17图库' AND predict_type=? AND draw_year=? AND deleted_at IS NULL`,
    [opts.predictType, opts.year],
  );
  const existMap = new Map<string, string>();
  for (const r of existRows as any[]) existMap.set(`${r.channel_name}|${Number(r.issue_number)}`, r.prediction_content);

  // 4) 逐作者：预览 + 最新帖详情（并发抓详情，缩短等待）
  const stageRows: any[] = [];
  const authorRows: AuthorSummary[] = [];
  const errors: string[] = [];
  const minDraws = opts.minDraws ?? 10;
  let newAuthors = 0;

  type AuthorResult = { error: string | null; isNew: boolean; stage: any[]; authorRow: AuthorSummary | null };
  const processAuthor = async ([uid, a]: [string, { user: { id: number; nickname: string }; posts: CategoryPost[] }]): Promise<AuthorResult> => {
    const draws = new Map<number, string>();
    for (const p of a.posts) {
      for (const it of filterByPostTime(parseContent(p.content ?? '', cfg), p.created_at, opts.year)) {
        if (!draws.has(it.drawNo)) draws.set(it.drawNo, it.value);
      }
    }
    let note = '';
    const latest = a.posts[0];
    if (latest) {
      try {
        const r = await getJson(buildDetailUrl(cfg.source, latest.id));
        if (r.ok) {
          const d = r.data as any;
          if (d?.content) {
            for (const it of filterByPostTime(parseContent(d.content, cfg), d.created_at, opts.year)) {
              if (!draws.has(it.drawNo)) draws.set(it.drawNo, it.value);
            }
            note = firstLine(d.content);
          }
        } else {
          note = `详情失败：${r.error}`;
        }
      } catch (e) {
        note = `详情失败：${e instanceof Error ? e.message : String(e)}`;
      }
    }
    if (!draws.size) {
      return { error: `${a.user.nickname}：未解析出内容`, isNew: false, stage: [], authorRow: null };
    }

    // 映射栏目
    let row = byNick.get(a.user.nickname) ?? null;
    if (!row) {
      const byUser = byUid.get(uid);
      if (byUser && byUser.plat_predict_name === a.user.nickname) row = byUser;
      else if (byUser && !feedNicknames.has(byUser.plat_predict_name)) row = byUser; // 改名沿用
    }
    let isNew = false;
    if (!row) {
      if (draws.size < minDraws) {
        return { error: `${a.user.nickname}：期数 ${draws.size} < ${minDraws}，跳过`, isNew: false, stage: [], authorRow: null };
      }
      const sourceSheet = `${opts.predictType}-自动采集`;
      // 预览阶段不写 platform_info；确认入库时按勾选栏目再建（见 applyEntryBatch）
      row = { id: null, plat_predict_name: a.user.nickname, plat_url_name: `高手论讨->${a.user.nickname}`, source_sheet: sourceSheet };
      isNew = true;
    }
    const channelName = row.plat_predict_name;
    const channelUrl = row.plat_url_name ?? `高手论讨->${channelName}`;
    const sheet = row.source_sheet ?? `${opts.predictType}-自动采集`;
    const url = buildWebUrl(cfg.source, uid, latest?.id ?? 0);
    const platformId = row.id ? Number(row.id) : null;

    let newCount = 0, sameCount = 0, diffCount = 0, pendingCount = 0;
    const localStage: any[] = [];
    for (const [drawNo, value] of draws) {
      const d = drawMap.get(drawNo);
      const dbContent = existMap.get(`${channelName}|${drawNo}`) ?? null;
      let dbStatus: 'new' | 'same' | 'diff' | 'pending';
      if (dbContent != null) dbStatus = dbContent === value ? 'same' : 'diff';
      else dbStatus = d?.drawDate ? 'new' : 'pending';
      if (dbStatus === 'new') newCount++;
      else if (dbStatus === 'same') sameCount++;
      else if (dbStatus === 'diff') diffCount++;
      else pendingCount++;
      const cfgKilled = (() => {
        if (cfg.parser === 'zodiac') return [...ZODIAC].filter((z) => !value.includes(z)).join('');
        if (cfg.parser === 'color') return COLORS.filter((c) => !value.includes(c)).join('、');
        if (cfg.parser === 'size') return value === '大' ? '小' : '大';
        if (cfg.parser === 'parity') return value === '单' ? '双' : '单';
        return value === '家禽' ? '野兽' : '家禽';
      })();
      localStage.push({
        predictType: opts.predictType, platformId, platformName: '17图库', channelName,
        channelUrl, sheet, postId: latest?.id ?? 0, drawYear: opts.year, drawNo,
        predictionContent: value, killedContent: cfgKilled, dbStatus, dbContent,
        drawDate: d?.drawDate ?? null, hitResult: dbStatus === 'pending' ? '待开奖' : hitOf(cfg, value, d),
        url,
      });
    }
    const authorRow: AuthorSummary = {
      nickname: a.user.nickname, channelName, platformId, draws: draws.size,
      newCount, sameCount, diffCount, pending: pendingCount, isNew, note,
    };
    return { error: null, isNew, stage: localStage, authorRow };
  };

  const processed = await mapLimit([...authors.entries()], opts.detailConcurrency ?? 4, processAuthor);
  for (const r of processed) {
    if (r.error) errors.push(r.error);
    if (r.isNew) newAuthors++;
    stageRows.push(...r.stage);
    if (r.authorRow) authorRows.push(r.authorRow);
  }

  // 5) 写暂存表（先清过期）
  const bn = batchNo();
  await pool.query(`DELETE FROM conf_entry_check_stage WHERE expires_at < NOW()`);
  if (stageRows.length) {
    const sql = `INSERT INTO conf_entry_check_stage
      (batch_no, predict_type, platform_id, platform_name, channel_name, channel_url_name, source_sheet,
       post_id, draw_year, draw_no, prediction_content, killed_content, db_status, db_content,
       draw_date, hit_result, url_target, expires_at)
      VALUES ?`;
    for (let i = 0; i < stageRows.length; i += 500) {
      const chunk = stageRows.slice(i, i + 500).map((x) => [
        bn, x.predictType, x.platformId, x.platformName, x.channelName, x.channelUrl, x.sheet,
        x.postId, x.drawYear, x.drawNo, x.predictionContent, x.killedContent, x.dbStatus, x.dbContent,
        x.drawDate, x.hitResult, x.url, new Date(Date.now() + 2 * 3600 * 1000),
      ]);
      await pool.query(sql, [chunk]);
    }
  }

  const summary: PreviewSummary = {
    batchNo: bn,
    sourceKey: cfg.source_key,
    sourceName: cfg.source.name,
    predictType: opts.predictType,
    tagId,
    year: opts.year,
    lottery: opts.lottery,
    authors: authorRows.length,
    parsed: stageRows.length,
    newCount: stageRows.filter((x) => x.dbStatus === 'new').length,
    sameCount: stageRows.filter((x) => x.dbStatus === 'same').length,
    diffCount: stageRows.filter((x) => x.dbStatus === 'diff').length,
    pending: stageRows.filter((x) => x.dbStatus === 'pending').length,
    newAuthors,
    elapsedMs: Date.now() - t0,
    errors,
    authorRows: authorRows.sort((a, b) => b.draws - a.draws),
  };
  return summary;
}

/* ============================== 暂存查询 ============================== */

export async function listStageRows(opts: { batchNo: string; channelName?: string | null; status?: string | null }) {
  // 只返回未处理的行：已写库/已跳过的不再出现在差异检查里
  const where: string[] = ['batch_no = ?', 'applied_at IS NULL'];
  const params: any[] = [opts.batchNo];
  if (opts.channelName) { where.push('channel_name = ?'); params.push(opts.channelName); }
  if (opts.status && opts.status !== 'all') { where.push('db_status = ?'); params.push(opts.status); }
  const rows = await query<StageRow>(
    `SELECT id, batch_no, predict_type, platform_id, platform_name, channel_name, channel_url_name,
            source_sheet, post_id, draw_year, draw_no, prediction_content, killed_content,
            db_status, db_content, DATE_FORMAT(draw_date,'%Y-%m-%d') draw_date, hit_result, url_target,
            DATE_FORMAT(applied_at,'%Y-%m-%d %H:%i:%s') applied_at
       FROM conf_entry_check_stage
      WHERE ${where.join(' AND ')}
      ORDER BY channel_name, draw_no DESC`,
    params,
  );
  return rows;
}

/* ============================== 落库 ============================== */

// 历史暂存批次可能还是单字「家 / 野」，落库前统一成平台预测使用的内容格式
function normalizeStoredContent(type: string, v: string | null): string | null {
  if (type !== '家野') return v;
  if (v === '家') return '家禽';
  if (v === '野') return '野兽';
  return v;
}

export async function applyEntryBatch(opts: {
  batchNo: string;
  force?: number[];
  channels?: string[];
  onlyForce?: boolean;
  operatorId: number;
}) {
  // GET_LOCK/RELEASE_LOCK 必须同一连接，避免池化连接泄漏锁导致后续一直 LOCKED
  const lockConn = await pool.getConnection();
  let locked = false;
  try {
    const [lockRows] = await lockConn.query<any[]>(`SELECT GET_LOCK('entrycheck_v2', 0) ok`);
    locked = Number(lockRows?.[0]?.ok ?? 0) === 1;
    if (!locked) throw new Error('LOCKED');
    const allRows = await query<StageRow>(
      `SELECT * FROM conf_entry_check_stage WHERE batch_no = ? AND applied_at IS NULL ORDER BY id`,
      [opts.batchNo],
    );
    if (!allRows.length) return { inserted: 0, updated: 0, skipped: 0, pending: 0, taskNo: opts.batchNo };

    // 只处理勾选的栏目；不传 channels = 整批
    const channelSet = opts.channels?.length ? new Set(opts.channels) : null;
    const rows = channelSet ? allRows.filter((r) => channelSet.has(r.channel_name)) : allRows;
    if (!rows.length) return { inserted: 0, updated: 0, skipped: 0, pending: 0, taskNo: opts.batchNo };

    const force = new Set((opts.force ?? []).map(Number));
    const recordRows: StageRow[] = [];
    const pendingRows: StageRow[] = [];
    let skipped = 0;

    if (opts.onlyForce) {
      // 差异检查 Tab：只写勾选的 diff，不动 new/pending/same
      for (const r of rows) {
        if (r.db_status === 'diff' && force.has(Number(r.id))) recordRows.push(r);
        else skipped++;
      }
    } else {
      // 采集录入 Tab：写 new/pending；diff 默认跳过，勾选 force 才覆盖
      for (const r of rows) {
        if (r.db_status === 'same') { skipped++; continue; }
        if (r.db_status === 'diff' && !force.has(Number(r.id))) { skipped++; continue; }
        if (r.db_status === 'pending') pendingRows.push(r);
        else recordRows.push(r);
      }
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      // 勾选的新栏目在这里才真正写 platform_info（预览阶段不写）
      const newChannels = new Map<string, StageRow>();
      for (const r of [...recordRows, ...pendingRows]) {
        if (r.platform_id == null && !newChannels.has(r.channel_name)) newChannels.set(r.channel_name, r);
      }
      const pidByChannel = new Map<string, number>();
      for (const [channel, r] of newChannels) {
        const [ins] = await conn.query(
          `INSERT INTO platform_info
             (plat_type, plat_name, plat_predict_name, plat_url_name, plat_web_url,
              api_enabled, api_method, api_per_page, fetch_tag, source_sheet, plat_status)
           VALUES (?, ?, ?, ?, ?, 1, 'forum_api', 30, ?, ?, 1)
           ON DUPLICATE KEY UPDATE
             plat_web_url=VALUES(plat_web_url), api_enabled=1, api_method='forum_api',
             fetch_tag=VALUES(fetch_tag), plat_status=1`,
          [r.predict_type, r.platform_name, r.channel_name,
           r.channel_url_name ?? `高手论讨->${channel}`, r.url_target,
           r.predict_type === '9肖' ? '可自动获取' : '地址待适配', r.source_sheet],
        );
        let pid = Number((ins as any).insertId ?? 0);
        if (!pid) {
          const q = await conn.query<any[]>(
            `SELECT id FROM platform_info
              WHERE plat_type=? AND plat_name=? AND plat_predict_name=? AND deleted_at IS NULL LIMIT 1`,
            [r.predict_type, r.platform_name, channel],
          );
          pid = Number(q[0]?.[0]?.id ?? 0);
        }
        if (pid) pidByChannel.set(channel, pid);
      }
      const pidOf = (r: StageRow) => pidByChannel.get(r.channel_name) ?? r.platform_id;

      const recordSql = `INSERT INTO prediction_record
        (draw_date, draw_year, issue_number, predict_type, platform_id, platform_name,
         channel_url_name, channel_name, source_sheet, url_display, url_target,
         prediction_content, killed_content, hit_result, source_file, import_batch)
        VALUES ?
        ON DUPLICATE KEY UPDATE
          prediction_content=VALUES(prediction_content), killed_content=VALUES(killed_content),
          platform_id=VALUES(platform_id), channel_url_name=VALUES(channel_url_name),
          source_sheet=VALUES(source_sheet), url_display=VALUES(url_display), url_target=VALUES(url_target),
          source_file=VALUES(source_file), import_batch=VALUES(import_batch), deleted_at=NULL,
          hit_result=IF(prediction_record.hit_result='待开奖', VALUES(hit_result), prediction_record.hit_result)`;
      for (let i = 0; i < recordRows.length; i += 100) {
        const chunk = recordRows.slice(i, i + 100).map((x) => [
          x.draw_date, x.draw_year, pad3(x.draw_no), x.predict_type, pidOf(x), x.platform_name,
          x.channel_url_name, x.channel_name, x.source_sheet, x.url_target, x.url_target,
          normalizeStoredContent(x.predict_type, x.prediction_content),
          normalizeStoredContent(x.predict_type, x.killed_content),
          x.hit_result, `api:forum:${x.post_id}`, x.batch_no,
        ]);
        await conn.query(recordSql, [chunk]);
      }
      const pendingSql = `INSERT INTO conf_fetch_pending
        (source_id, platform_id, platform_name, channel_name, channel_url_name, source_sheet, predict_type,
         post_id, draw_year, draw_no, prediction_content, killed_content, url_display, url_target)
        VALUES ?
        ON DUPLICATE KEY UPDATE
          prediction_content=VALUES(prediction_content), killed_content=VALUES(killed_content),
          post_id=VALUES(post_id), url_display=VALUES(url_display), url_target=VALUES(url_target), flushed_at=NULL`;
      for (let i = 0; i < pendingRows.length; i += 100) {
        const chunk = pendingRows.slice(i, i + 100).map((x) => [
          0, pidOf(x), x.platform_name, x.channel_name, x.channel_url_name, x.source_sheet, x.predict_type,
          x.post_id, x.draw_year, x.draw_no,
          normalizeStoredContent(x.predict_type, x.prediction_content),
          normalizeStoredContent(x.predict_type, x.killed_content),
          x.url_target, x.url_target,
        ]);
        await conn.query(pendingSql, [chunk]);
      }
      const inserted = recordRows.filter((x) => x.db_status === 'new').length;
      const updated = recordRows.filter((x) => x.db_status === 'diff').length;
      const authors = new Set(rows.map((r) => r.channel_name)).size;
      // 同一预览批次可能分多次写（采集录入 → 差异检查），任务号加时间后缀避免唯一键冲突
      const taskNo = `${opts.batchNo}-${String(Date.now()).slice(-6)}`;
      const message = opts.onlyForce
        ? `平台提取器（仅覆盖差异）：${rows[0]?.predict_type ?? ''}，栏目 ${authors}，覆盖 ${updated}，跳过 ${skipped}`
        : `平台提取器：${rows[0]?.predict_type ?? ''}，栏目 ${authors}，新增 ${inserted}，更新 ${updated}，跳过 ${skipped}，挂起 ${pendingRows.length}`;
      await conn.query(
        `INSERT INTO conf_fetch_task
          (task_no, trigger_type, target_draw, status, source_total, inserted, updated, skipped, pending, failed, settled, operator_id, message, finished_at)
         VALUES (?, 'entrycheck', NULL, 'success', ?, ?, ?, ?, ?, 0, 0, ?, ?, NOW())`,
        [taskNo, authors, inserted, updated, skipped, pendingRows.length, opts.operatorId, message],
      );

      // 只标记本次真正处理/跳过的行；未覆盖的 diff 留给差异检查 Tab
      const appliedIds = [
        ...recordRows.map((r) => Number(r.id)),
        ...pendingRows.map((r) => Number(r.id)),
        ...rows.filter((r) => r.db_status === 'same').map((r) => Number(r.id)),
      ];
      if (appliedIds.length) {
        await conn.query(`UPDATE conf_entry_check_stage SET applied_at = NOW() WHERE batch_no = ? AND id IN (?)`, [opts.batchNo, appliedIds]);
      }
      await conn.commit();
      return { inserted, updated, skipped, pending: pendingRows.length, taskNo };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  } finally {
    if (locked) {
      try { await lockConn.query(`SELECT RELEASE_LOCK('entrycheck_v2')`); } catch { /* 连接归还时由 MySQL 兜底 */ }
    }
    lockConn.release();
  }
}

/* ============================== 执行记录 ============================== */

export async function listEntryTasks(opts: { page?: number; size?: number }) {
  const page = Math.max(1, opts.page ?? 1);
  const size = Math.min(50, Math.max(1, opts.size ?? 20));
  const total = await query<{ n: number }>(`SELECT COUNT(*) n FROM conf_fetch_task WHERE trigger_type='entrycheck'`);
  const rows = await query<any>(
    `SELECT t.*, DATE_FORMAT(t.started_at,'%Y-%m-%d %H:%i:%s') started_fmt,
            DATE_FORMAT(t.finished_at,'%Y-%m-%d %H:%i:%s') finished_fmt,
            u.username operator
       FROM conf_fetch_task t LEFT JOIN conf_user_account u ON u.id = t.operator_id
      WHERE t.trigger_type='entrycheck'
      ORDER BY t.id DESC LIMIT ? OFFSET ?`,
    [size, (page - 1) * size],
  );
  return { total: Number(total[0]?.n ?? 0), page, size, tasks: rows };
}
