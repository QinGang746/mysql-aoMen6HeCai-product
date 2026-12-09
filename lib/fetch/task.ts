// 采集编排（重构版）：拉取与保存彻底分离
//   fetchForReview  拉取 + 解析 + 与库内比对 → 返回预览行（绝不写 prediction_record）
//   saveReviewed    保存用户确认的条目 → UPSERT / 挂起 → 结算 → 挂起落库 → 记任务日志
// 并发控制：保存时在同一连接上 GET_LOCK('autofetch_save_v2', 0) / RELEASE_LOCK，防止双开页面同时保存。
// 注意：锁必须与连接绑定；早期用 pool.query 分别取/放锁会泄漏（锁留在池中连接上，后续一直报 LOCKED）。
import { pool, query } from '@/lib/db';
import { fetchUserHistory, fetchForumPost, sleep } from './forumApi';
import { fetchHtmlContent } from './topicApi';
import { loadGallery, galleryDrawPrediction, type GalleryDraw } from './gallery';
import { parsePostContent, parseTopicDraws, parseChoicePostContent, parseChoiceTopicDraws, labelMatches, EXPECT_COUNT, CHOICE_TYPES, topicHasIssue, type ParseOk } from './parser';
import { parseForumPostByModes, parseTopicByModes, normalizeParseModes, isSkipMode } from './parseModes';
import { loadEnabledChannels, listApiChannels, hasFetchTagCol, hasFetchMessageCol, type ApiChannel } from './sources';
import { saveItems, settlePendingRecords, flushPending, validateItem, loadDrawDateMap, type SaveItem, type SaveItemResult } from './ingest';

export type ReviewRow = {
  key: string;                 // 前端行 key：platformId-postId
  platformId: number;
  platformName: string;
  channelName: string;
  channelUrlName: string | null;
  predictType: string;
  sourceSheet: string;
  postId: number;
  drawYear: number;
  drawNo: number;
  zodiacs: string;
  killed: string;
  contentLabel: string;        // 正文解析出的栏目名
  labelHit: boolean;           // 栏目名是否匹配配置
  drawDate: string | null;    // draw_history 中的开奖日期；null = 该期开奖数据未入库（保存时进挂起区）
  dbStatus: 'new' | 'same' | 'diff' | null;  // 与库内记录比对：新增/内容一致/内容不同；null=挂起比对无意义
  dbContent: string | null;   // 库内已有内容（dbStatus = diff 时展示）
  urlDisplay: string;         // '/forums/{postId}'（与 prediction_record.url_display 同口径）
  urlTarget: string;          // 完整帖子地址（与 prediction_record.url_target 同口径）
  publishedAt: string;
  rawLine: string;            // 正文首行（核查用）
};

export type FetchResult = {
  taskNo: string;
  channels: number;
  rows: ReviewRow[];
  errors: { channelName: string; error: string }[];
};

function taskNoOf(tag: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${tag}`;
}

// 本地日期（用于判断拉取区间是否包含今天/未来：这类区间允许保留「开奖库暂无日期」的挂起行）
function localTodayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 拉取一个栏目并解析（不写库）。maxDraws=最近 N 期；dateFrom/dateTo=按开奖日期范围筛选 */
async function fetchChannelForReview(c: ApiChannel, onlyDraw: number | null, maxDraws: number | null, dateFrom: string | null, dateTo: string | null): Promise<ReviewRow[]> {
  // 日期范围采集需要拉更多帖子覆盖区间（论坛接口按 per_page 取最近 N 帖）
  const perPage = dateFrom ? Math.max(c.perPage, 300) : c.perPage;
  if (c.apiMethod === 'forum_api' && c.urlKind === 'forum') {
    return fetchForumChannel(c, onlyDraw, maxDraws, dateFrom, dateTo, perPage);
  }
  if (c.urlKind === 'gallery') {
    return fetchGalleryChannel(c, onlyDraw, maxDraws, dateFrom, dateTo);
  }
  // 其它一律走通用 HTML 抓取（topic 脚本 / article 纯页 / 根地址等自动适配）
  return fetchHtmlChannel(c, onlyDraw, maxDraws, dateFrom, dateTo);
}

/* ---------- 图库型（金牛网 galleries）：图片型，OCR 识别九肖 ---------- */
async function fetchGalleryChannel(c: ApiChannel, onlyDraw: number | null, maxDraws: number | null, dateFrom: string | null, dateTo: string | null): Promise<ReviewRow[]> {
  if (isSkipMode(c.parseModes)) throw new Error('该栏目已配置为不采集');
  const g = await loadGallery(c.effUrl);
  const dateMap = new Map<number, string>();
  const years = [...new Set(g.draws.map((d) => d.year))];
  for (const y of years) {
    const m = await loadDrawDateMap(y, g.draws.filter((d) => d.year === y).map((d) => d.draw));
    for (const [issue, d] of m) dateMap.set(y * 10000 + issue, d);
  }
  let candidates: GalleryDraw[] = g.draws;
  if (dateFrom || dateTo) {
    const includeUnknownDate = !!dateTo && dateTo >= localTodayStr();
    candidates = candidates.filter((d) => {
      const dt = dateMap.get(d.year * 10000 + d.draw) ?? null;
      if (!dt) return includeUnknownDate;
      return (!dateFrom || dt >= dateFrom) && (!dateTo || dt <= dateTo);
    });
  }
  if (onlyDraw) candidates = candidates.filter((d) => d.draw === onlyDraw);
  if (maxDraws) candidates = [...candidates].sort((a, b) => b.draw - a.draw).slice(0, maxDraws);
  else if (!dateFrom && !dateTo && !onlyDraw) candidates = [...candidates].sort((a, b) => b.draw - a.draw).slice(0, 1);
  if (!candidates.length) throw new Error(onlyDraw ? `图库里没有 ${onlyDraw} 期` : '图库页面没有可采集的期段');

  const rows: ReviewRow[] = [];
  for (const d of candidates.slice(0, 30)) {
    const pred = await galleryDrawPrediction(g.apiBase, d);
    const drawDate = dateMap.get(d.year * 10000 + d.draw) ?? null;
    const issue = String(d.draw).padStart(3, '0');
    let dbStatus: ReviewRow['dbStatus'] = null;
    let dbContent: string | null = null;
    if (drawDate) {
      const ex = await query<{ prediction_content: string }>(
        `SELECT prediction_content FROM prediction_record
          WHERE draw_date = ? AND issue_number = ? AND platform_name = ? AND channel_name = ? AND deleted_at IS NULL`,
        [drawDate, issue, c.platName, c.channelName],
      );
      dbStatus = ex.length ? (ex[0].prediction_content === pred.zodiacs ? 'same' : 'diff') : 'new';
      dbContent = ex[0]?.prediction_content ?? null;
    }
    rows.push({
      key: `g-${c.id}-${d.id}`,
      platformId: c.id,
      platformName: c.platName,
      channelName: c.channelName,
      channelUrlName: c.channelUrlName,
      predictType: c.predictType,
      sourceSheet: c.sourceSheet,
      postId: d.id,
      drawYear: d.year,
      drawNo: d.draw,
      zodiacs: pred.zodiacs,
      killed: pred.killed,
      contentLabel: '',
      labelHit: true,
      drawDate,
      dbStatus,
      dbContent,
      urlDisplay: c.effUrl,
      urlTarget: c.effUrl,
      publishedAt: pred.publishedAt,
      rawLine: pred.imageUrl,
    });
  }
  return rows;
}

/* ---------- 论坛型（forum_api，17图库）：JSON 接口，一帖一期 ---------- */
async function fetchForumChannel(c: ApiChannel, onlyDraw: number | null, maxDraws: number | null, dateFrom: string | null, dateTo: string | null, perPage: number): Promise<ReviewRow[]> {
  const fr = await fetchUserHistory(c.baseUrl!, c.userId!, perPage);
  if (!fr.ok) throw new Error(fr.error);
  const posts = fr.posts;
  if (!posts.length) throw new Error('接口返回空（该用户无帖子）');
  const choice = CHOICE_TYPES.has(c.predictType);
  const expect = EXPECT_COUNT[c.predictType] ?? 0;
  if (!choice && !expect) throw new Error(`类型 ${c.predictType} 暂不支持解析`);

  // 同 draw 多帖（多发/编辑/多栏目）：栏目命中优先，其次发布时间新的
  type Cand = { post: typeof posts[number]; p: ParseOk; labelHit: boolean };
  const byDraw = new Map<number, Cand>();
  for (const post of posts) {
    if (onlyDraw && post.draw !== onlyDraw) continue;
    let pr = parseForumPostByModes(c, post.content, post.topic, post.draw);
    const forceDetail = normalizeParseModes(c.parseModes).includes('forum_detail');
    if (forceDetail || !pr.ok || pr.drawNo !== post.draw) {
      // 列表 content 可能被截断；解析失败时回退到单帖详情接口
      try {
        const detail = await fetchForumPost(c.baseUrl!, post.id);
        if (detail.ok) {
          const d: any = detail.data;
          const target = Number(d.draw) || post.draw;
          const p2 = parseForumPostByModes(c, String(d.content ?? ''), String(d.topic ?? post.topic), target);
          if (p2.ok && p2.drawNo === target) pr = p2;
        }
      } catch { /* 详情接口失败则保留原解析结果 */ }
    }
    if (!pr.ok || pr.drawNo !== post.draw) continue;
    const labelHit = labelMatches(pr.contentLabel, post.topic, c.contentLabel);
    const prev = byDraw.get(pr.drawNo);
    if (!prev) byDraw.set(pr.drawNo, { post, p: pr, labelHit });
    else {
      const takeNew = (labelHit && !prev.labelHit)
        || (labelHit === prev.labelHit && String(post.published_at) > String(prev.post.published_at));
      if (takeNew) byDraw.set(pr.drawNo, { post, p: pr, labelHit });
    }
  }
  if (!byDraw.size) throw new Error(onlyDraw ? `最新 ${posts.length} 帖里没有 ${onlyDraw} 期` : '解析失败：无可识别的帖子');

  // 只保留最近 N 期（「获取最新数据」用，避免整页帖子灌进预览表）
  if (maxDraws && byDraw.size > maxDraws) {
    const keep = [...byDraw.keys()].sort((a, b) => b - a).slice(0, maxDraws);
    for (const k of [...byDraw.keys()]) if (!keep.includes(k)) byDraw.delete(k);
  }

  // draw_date 解析 + 库内比对
  const years = [...new Set([...byDraw.values()].map((x) => x.post.year))];
  const dateMap = new Map<number, string>();
  for (const y of years) {
    const m = await loadDrawDateMap(y, [...byDraw.keys()]);
    for (const [issue, d] of m) dateMap.set(y * 10000 + issue, d);
  }
  const rows: ReviewRow[] = [];
  const includeUnknownDate = !!dateTo && dateTo >= localTodayStr();
  for (const [drawNo, cand] of byDraw) {
    const drawDate = dateMap.get(cand.post.year * 10000 + drawNo) ?? null;
    // 日期范围筛选：只保留开奖日期落在 [dateFrom, dateTo] 的期；区间含今天/未来时保留无日期的挂起行
    if (dateFrom || dateTo) {
      if (!drawDate) {
        if (!includeUnknownDate) continue;
      } else {
        if (dateFrom && drawDate < dateFrom) continue;
        if (dateTo && drawDate > dateTo) continue;
      }
    }
    let dbStatus: ReviewRow['dbStatus'] = null;
    let dbContent: string | null = null;
    if (drawDate) {
      const ex = await query<{ prediction_content: string }>(
        `SELECT prediction_content FROM prediction_record
          WHERE draw_date = ? AND issue_number = ? AND platform_name = ? AND channel_name = ? AND deleted_at IS NULL`,
        [drawDate, String(drawNo).padStart(3, '0'), c.platName, c.channelName],
      );
      dbStatus = ex.length ? (ex[0].prediction_content === cand.p.zodiacs ? 'same' : 'diff') : 'new';
      dbContent = ex[0]?.prediction_content ?? null;
    }
    rows.push({
      key: `${c.id}-${cand.post.id}`,
      platformId: c.id,
      platformName: c.platName,
      channelName: c.channelName,
      channelUrlName: c.channelUrlName,
      predictType: c.predictType,
      sourceSheet: c.sourceSheet,
      postId: cand.post.id,
      drawYear: cand.post.year,
      drawNo,
      zodiacs: cand.p.zodiacs,
      killed: cand.p.killed,
      contentLabel: cand.p.contentLabel,
      labelHit: cand.labelHit,
      drawDate,
      dbStatus,
      dbContent,
      urlDisplay: `/forums/${cand.post.id}`,
      urlTarget: `${c.baseUrl}/#/users/${c.userId}/forums/${cand.post.id}`,
      publishedAt: cand.post.published_at,
      rawLine: cand.p.rawLine,
    });
  }
  return rows;
}

/* ---------- 通用 HTML 型（topic 脚本 / article 纯页 / 根地址等）：fetchHtmlContent 自动适配，一页多期 ---------- */
async function fetchHtmlChannel(c: ApiChannel, onlyDraw: number | null, maxDraws: number | null, dateFrom: string | null, dateTo: string | null): Promise<ReviewRow[]> {
  const tr = await fetchHtmlContent(c.effUrl);
  if (!tr.ok) throw new Error(tr.error);
  const choice = CHOICE_TYPES.has(c.predictType);
  const expect = EXPECT_COUNT[c.predictType] ?? 0;
  if (!choice && !expect) throw new Error(`类型 ${c.predictType} 暂不支持解析`);

  // 页面无年份上下文，按当前公历年解析（跨年旧期在 draw_history 对照不到 → 自动挂起，不会写错）
  const drawYear = new Date().getFullYear();
  // HTML 页为单栏目页，不做栏目名过滤（栏目词写法各异，过滤易误杀）；多栏目区分仅论坛型需要
  const draws = parseTopicByModes(c, tr.content);
  if (!draws.length) throw new Error(onlyDraw ? `页面里没有 ${onlyDraw} 期的可识别内容` : '解析失败：页面没有可识别的期段');
  let picked = onlyDraw ? draws.filter((d) => d.drawNo === onlyDraw) : draws;
  if (maxDraws && picked.length > maxDraws) {
    picked = [...picked].sort((a, b) => b.drawNo - a.drawNo).slice(0, maxDraws);
  }
  if (!picked.length) throw new Error(onlyDraw ? `页面里没有 ${onlyDraw} 期` : '没有可保存的期');

  const dateMap = await loadDrawDateMap(drawYear, picked.map((d) => d.drawNo));
  const rows: ReviewRow[] = [];
  const includeUnknownDate = !!dateTo && dateTo >= localTodayStr();
  for (const d of picked) {
    const drawDate = dateMap.get(d.drawNo) ?? null;
    if (dateFrom || dateTo) {
      if (!drawDate) {
        if (!includeUnknownDate) continue;
      } else {
        if (dateFrom && drawDate < dateFrom) continue;
        if (dateTo && drawDate > dateTo) continue;
      }
    }
    let dbStatus: ReviewRow['dbStatus'] = null;
    let dbContent: string | null = null;
    if (drawDate) {
      const ex = await query<{ prediction_content: string }>(
        `SELECT prediction_content FROM prediction_record
          WHERE draw_date = ? AND issue_number = ? AND platform_name = ? AND channel_name = ? AND deleted_at IS NULL`,
        [drawDate, String(d.drawNo).padStart(3, '0'), c.platName, c.channelName],
      );
      dbStatus = ex.length ? (ex[0].prediction_content === d.zodiacs ? 'same' : 'diff') : 'new';
      dbContent = ex[0]?.prediction_content ?? null;
    }
    rows.push({
      key: `${c.id}-h${d.drawNo}`,
      platformId: c.id,
      platformName: c.platName,
      channelName: c.channelName,
      channelUrlName: c.channelUrlName,
      predictType: c.predictType,
      sourceSheet: c.sourceSheet,
      postId: 0, // HTML 页面无单期帖子 ID
      drawYear,
      drawNo: d.drawNo,
      zodiacs: d.zodiacs,
      killed: d.killed,
      contentLabel: d.contentLabel,
      labelHit: !c.contentLabel || !!d.contentLabel,
      drawDate,
      dbStatus,
      dbContent,
      urlDisplay: c.effUrl,
      urlTarget: c.effUrl,
      publishedAt: '',
      rawLine: `${d.drawNo}期${d.contentLabel}【${d.zodiacs}】`,
    });
  }
  return rows;
}

/** 拉取供预览：platformIds 为空 = 全部启用栏目；onlyDraw 指定期号；maxDraws 最近 N 期；dateFrom/dateTo 按开奖日期范围。
 *  skipFetchedToday=true 时跳过「今天已成功拉取过」的栏目（api_last_fetch_at 为今天，按服务器本地日期）。不写库。 */
function successMessage(rows: ReviewRow[]): string {
  if (!rows.length) return '无数据：未解析到可识别的期';
  const latest = rows.reduce((a, b) => (b.drawNo > a.drawNo ? b : a), rows[0]);
  return `成功：${latest.drawNo}期 ${latest.zodiacs}`.slice(0, 255);
}

export async function fetchForReview(opts: { platformIds?: number[] | null; onlyDraw?: number | null; maxDraws?: number | null; dateFrom?: string | null; dateTo?: string | null; skipFetchedToday?: boolean }): Promise<FetchResult> {
  const allChannels = await loadEnabledChannels(opts.platformIds ?? null);
  const today = localTodayStr();
  const channels = opts.skipFetchedToday
    ? allChannels.filter((c) => String(c.lastFetchAt ?? '').slice(0, 10) !== today)
    : allChannels;
  const rows: ReviewRow[] = [];
  const errors: { channelName: string; error: string }[] = [];
  for (const c of channels) {
    try {
      const chRows = await fetchChannelForReview(c, opts.onlyDraw ?? null, opts.maxDraws ?? null, opts.dateFrom ?? null, opts.dateTo ?? null);
      rows.push(...chRows);
      // 记录上次拉取时间 + 最新期号 + 本次获取标签（数据源列表展示用）
      const latest = chRows.length ? Math.max(...chRows.map((r) => r.drawNo)) : null;
      try {
        const withMsg = await hasFetchMessageCol();
        await query(
          `UPDATE platform_info SET api_last_fetch_at = NOW(), api_last_draw = COALESCE(?, api_last_draw), fetch_tag = ?${withMsg ? ', fetch_message = ?' : ''} WHERE id = ?`,
          [latest, classifyFetchTag(chRows.length, null), ...(withMsg ? [successMessage(chRows)] : []), c.id],
        );
      } catch { /* 标签更新失败不影响采集结果 */ }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push({ channelName: c.channelName, error: msg });
      try {
        const withMsg = await hasFetchMessageCol();
        await query(
          `UPDATE platform_info SET api_last_fetch_at = NOW(), fetch_tag = ?${withMsg ? ', fetch_message = ?' : ''} WHERE id = ?`,
          [classifyFetchTag(0, msg), ...(withMsg ? [`失败：${msg}`.slice(0, 255)] : []), c.id],
        );
      } catch { /* 标签更新失败不影响采集结果 */ }
    }
    await sleep(400); // 礼貌间隔
  }
  return { taskNo: taskNoOf('F'), channels: channels.length, rows, errors };
}

/** 保存已确认条目：校验 → 保存 →（默认）结算/挂起落库 →（默认）任务日志。返回逐条结果。
 *  opts.log=false 只写业务数据，不写 conf_fetch_task/log（供监控逐栏目即时入库后统一汇总日志）；
 *  opts.settle=false 跳过每批结算，调用方可在全部完成后统一调 /flush。 */
export async function saveReviewed(
  items: SaveItem[],
  operatorId: number | null,
  triggerType: 'manual' | 'cron' | 'retry' = 'manual',
  opts?: { log?: boolean; settle?: boolean; allowEstimated?: boolean },
): Promise<
  | { results: SaveItemResult[]; taskNo: string; settled: number; flushed: number }
  | { error: 'LOCKED' }
> {
  // 并发控制：GET_LOCK 必须与 RELEASE_LOCK 在同一连接上执行，否则池化连接会泄漏锁
  const lockConn = await pool.getConnection();
  let locked = false;
  try {
    const [lockRows] = await lockConn.query<any[]>(`SELECT GET_LOCK('autofetch_save_v2', 0) ok`);
    locked = Number(lockRows?.[0]?.ok ?? 0) === 1;
    if (!locked) return { error: 'LOCKED' };
    const taskNo = taskNoOf('S');
    // 只允许保存「启用中的栏目」的数据，防止前端伪造其它平台
    const channels = await loadEnabledChannels(null);
    const okIds = new Set(channels.map((c) => c.id));
    const expectMap = new Map(channels.map((c) => [c.id, EXPECT_COUNT[c.predictType] ?? 0]));

    const valid: SaveItem[] = [];
    const results: SaveItemResult[] = [];
    for (const it of items) {
      const err = validateItem(it, expectMap.get(it.platformId) ?? 0);
      if (err) {
        results.push({ platformName: it.platformName, channelName: it.channelName, drawNo: it.drawNo, status: 'error', error: err });
        continue;
      }
      if (!okIds.has(it.platformId)) {
        results.push({ platformName: it.platformName, channelName: it.channelName, drawNo: it.drawNo, status: 'error', error: '该栏目未启用接口获取' });
        continue;
      }
      valid.push(it);
    }

    const saveResults = await saveItems(valid, taskNo, { allowEstimated: !!opts?.allowEstimated });
    const all = [...results, ...saveResults];
    // 保存成功即说明该平台能取到数据，实时回写数据源标签
    const okPids = [...new Set(valid.map((x) => Number(x.platformId)).filter((x) => Number.isInteger(x)))];
    if (okPids.length) {
      try {
        await query(`UPDATE platform_info SET fetch_tag = '可自动获取' WHERE id IN (?)`, [okPids]);
      } catch { /* 标签更新失败不影响保存结果 */ }
    }

    // 结算 + 挂起落库（不阻塞返回）
    let settled = 0, flushed = 0;
    if (opts?.settle !== false) {
      try {
        settled = await settlePendingRecords();
        flushed = await flushPending();
      } catch { /* 结算失败不影响保存结果 */ }
    }

    // 任务日志（来源=platform_info）；逐栏目即时入库时可关闭，由调用方统一写一条拉取任务
    if (opts?.log !== false) {
      const byPlat = new Map<string, { n: number; ins: number; upd: number; skip: number; pend: number; fail: number }>();
    for (const r of all) {
      const k = `${r.platformName}|${r.channelName}`;
      const agg = byPlat.get(k) ?? { n: 0, ins: 0, upd: 0, skip: 0, pend: 0, fail: 0 };
      agg.n++;
      if (r.status === 'inserted') agg.ins++;
      else if (r.status === 'updated') agg.upd++;
      else if (r.status === 'skipped') agg.skip++;
      else if (r.status === 'pending') agg.pend++;
      else agg.fail++;
      byPlat.set(k, agg);
    }
    const total = all.length;
    const ins = all.filter((r) => r.status === 'inserted').length;
    const upd = all.filter((r) => r.status === 'updated').length;
    const skip = all.filter((r) => r.status === 'skipped').length;
    const pend = all.filter((r) => r.status === 'pending').length;
    const fail = all.filter((r) => r.status === 'error').length;

    await query(
      `INSERT INTO conf_fetch_task (task_no, trigger_type, target_draw, status, source_total, inserted, updated, skipped, pending, failed, settled, operator_id, message, finished_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [taskNo, triggerType,
       fail && !ins && !upd ? 'failed' : (fail || errorsPartial(all)) ? 'partial' : 'success',
       byPlat.size, ins, upd, skip, pend, fail, settled, operatorId,
       all.filter((r) => r.error).map((r) => `${r.channelName}(${r.drawNo}): ${r.error}`).join('；').slice(0, 490) || null],
    );
    const taskId = (await query<{ id: number }>(`SELECT id FROM conf_fetch_task WHERE task_no = ?`, [taskNo]))[0].id;
    for (const [k, agg] of byPlat) {
      const [platName, channelName] = k.split('|');
      const pid = items.find((i) => i.platformName === platName && i.channelName === channelName)?.platformId ?? 0;
      await query(
        `INSERT INTO conf_fetch_log
          (task_id, source_id, platform_name, channel_name, user_id, http_status, fetched_count, parsed_count,
           inserted, updated, skipped, pending, error, duration_ms)
         VALUES (?,?,?, ?, 0, 200, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [taskId, pid, platName, channelName,
         agg.n, agg.ins + agg.upd + agg.skip + agg.pend, agg.ins, agg.upd, agg.skip, agg.pend, agg.fail || null],
      );
      }
    }
    return { results: all, taskNo, settled, flushed };
  } finally {
    if (locked) {
      try { await lockConn.query(`SELECT RELEASE_LOCK('autofetch_save_v2')`); } catch { /* 释放失败随连接归还由 MySQL 兜底 */ }
    }
    lockConn.release();
  }
}

const errorsPartial = (all: SaveItemResult[]) => all.some((r) => r.status === 'error');

/* ============================== 采集能力标签（一键打标） ============================== */

export const FETCH_TAGS = ['可自动获取', '自动获取失败', '地址待适配', '连接失败', '不支持采集'] as const;
export type FetchTag = typeof FETCH_TAGS[number];

const isNetErr = (msg: string) => /timeout|aborted|fetch failed|ECONN|ENOTFOUND|EAI_|socket|network|HTTP \d/i.test(msg);

/** 根据本次拉取结果生成数据源标签：有数据=可自动获取；无数据/报错=失败类标签 */
export function classifyFetchTag(rowCount: number, error?: string | null): FetchTag {
  const msg = String(error ?? '');
  if (!msg) return rowCount > 0 ? '可自动获取' : '自动获取失败';
  if (/不支持/.test(msg)) return '不支持采集';
  if (/地址|网址|URL|url|格式|待适配/.test(msg)) return '地址待适配';
  return isNetErr(msg) ? '连接失败' : '自动获取失败';
}

/** 逐栏目真实抓取+解析，按结果写 platform_info.fetch_tag。只更新标签列，不动预测数据。 */
export async function refreshFetchTags(): Promise<{ total: number; counts: Record<string, number> }> {
  if (!(await hasFetchTagCol())) throw new Error('fetch_tag 列不存在，请先执行 lottery_18 迁移');
  const all = await listApiChannels();
  const counts: Record<string, number> = {};
  for (const c of all) {
    const choice = CHOICE_TYPES.has(c.predictType);
    const expect = EXPECT_COUNT[c.predictType] ?? 0;
    const skipped = isSkipMode(c.parseModes);
    let tag: FetchTag;
    let message = '';
    if (skipped) {
      tag = '不支持采集';
      message = '不采集：解析方案配置为 skip';
    } else if ((!choice && !expect) || !c.effUrl) {
      tag = '不支持采集';
      message = !c.effUrl ? '未配置采集网址' : `类型 ${c.predictType} 暂不支持解析`;
    } else if (c.urlKind === 'forum') {
      if (!c.baseUrl) { tag = '地址待适配'; message = '论坛地址格式不完整'; }
      else {
        try {
          const rows = await fetchChannelForReview(c, null, 1, null, null);
          tag = rows.length ? '可自动获取' : '自动获取失败';
          message = successMessage(rows);
        } catch (e) {
          const err = e instanceof Error ? e.message : String(e);
          tag = isNetErr(err) ? '连接失败' : '自动获取失败';
          message = `失败：${err}`;
        }
      }
    } else if (c.urlKind === 'gallery') {
      try {
        const rows = await fetchChannelForReview(c, null, 1, null, null);
        tag = rows.length ? '可自动获取' : '自动获取失败';
        message = successMessage(rows);
      } catch (e) {
        const err = e instanceof Error ? e.message : String(e);
        tag = isNetErr(err) ? '连接失败' : '自动获取失败';
        message = `失败：${err}`;
      }
    } else {
      const tr = await fetchHtmlContent(c.effUrl);
      if (!tr.ok) {
        tag = isNetErr(tr.error) ? '连接失败' : '地址待适配';
        message = `失败：${tr.error}`;
      } else {
        const draws = parseTopicByModes(c, tr.content);
        tag = draws.length ? '可自动获取' : (topicHasIssue(tr.content) ? '自动获取失败' : '地址待适配');
        message = draws.length
          ? `成功：${draws.reduce((a, b) => (b.drawNo > a.drawNo ? b : a), draws[0]).drawNo}期`
          : (topicHasIssue(tr.content) ? '无数据：页面有期号但没有可识别的期段' : '地址待适配：页面没有可识别的内容');
      }
    }
    counts[tag] = (counts[tag] ?? 0) + 1;
    const withMsg = await hasFetchMessageCol();
    await query(
      `UPDATE platform_info SET fetch_tag = ?${withMsg ? ', fetch_message = ?' : ''} WHERE id = ?`,
      [tag, ...(withMsg ? [message.slice(0, 255)] : []), c.id],
    );
    await sleep(300); // 礼貌间隔
  }
  return { total: all.length, counts };
}
