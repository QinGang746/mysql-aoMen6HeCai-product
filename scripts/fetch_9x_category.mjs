// 9肖栏目批量采集（17图库）：
//   ① /api/v1/forums/categorys/forum/{year}/cursor?tags={tag} 游标翻页，枚举全部 9肖帖子（带 3 期预览）
//   ② /api/v1/forums/{postId} 取每个作者最新一帖的完整正文（整年历史）
//   ③ 预览 + 详情合并 → 按期号去重 → 写 prediction_record；开奖数据未入库的期写 conf_fetch_pending
//
// 用法：
//   node scripts/fetch_9x_category.mjs                     # 预览（默认不写库）
//   node scripts/fetch_9x_category.mjs --apply             # 写库
//   node scripts/fetch_9x_category.mjs --only 错过火车,停止武术 --apply
//   node scripts/fetch_9x_category.mjs --no-create-missing  # 只处理 platform_info 已配置栏目
//
// 可选参数：
//   --year 2026            栏目年份（默认当前年份）
//   --tag 74               栏目标签（默认 74=九肖）
//   --lottery macao        彩种过滤：macao|hongkong|taiwan|singapore|all（默认 macao）
//   --per-page 200         栏目接口每页条数（上限 200）
//   --max-pages 50         最多翻页数
//   --concurrency 4        详情请求并发数
//   --sheet 9肖-自动采集    新建 platform_info 栏目的 source_sheet
//   --no-detail            只解析预览，不调详情接口
//   --min-draws 10         新建栏目要求至少解析出 N 期（过滤「杀肖规/7尾」等噪声帖）
//   --force                已有记录内容不同也覆盖（默认只新增，不覆盖不同内容）
//   --max-authors N        最多处理 N 个作者（调试用）
//   --base URL             覆盖接口地址（默认 https://ypbgeg.o3h1q-wbdqu-onpvfc.work:21033）
//
// 说明：
//   - 详情正文格式不统一（<p>/<div>/<br>、带不带括号、生肖中间带空格、期号与生肖分行），
//     解析按「期号切分 + 生肖连续段」做，见 parseContent。
//   - 正文可能拼接上一年尾段（如 334→001 后接 365→202），按首个连续方向截断，
//     再按帖子 draw 字段过滤，避免把上一年期号写进今年。
//   - prediction_record 没有彩种字段：非 macao 的期号可能和 macao 同期号撞唯一键，
//     默认只跑 macao；要跑其它彩种请先确认数据口径。
//   - 本机对该域名有 SNI 阻断：原生 fetch 会 ECONNRESET，脚本自动降级为
//     https + 伪造 servername + 真实 Host 头（仅影响本机，服务器上通常用不到）。

import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import mysql from 'mysql2/promise';

/* ============================== 参数 ============================== */

function parseArgs(argv) {
  const out = {
    apply: false, year: new Date().getFullYear(), tag: 74, lottery: 'macao',
    perPage: 200, maxPages: 50, concurrency: 4, sheet: '9肖-自动采集',
    detail: true, createMissing: true, only: null, maxAuthors: 0, minDraws: 10, force: false,
    base: 'https://ypbgeg.o3h1q-wbdqu-onpvfc.work:21033',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--apply') out.apply = true;
    else if (a === '--year') out.year = Number(next());
    else if (a === '--tag') out.tag = Number(next());
    else if (a === '--lottery') out.lottery = String(next());
    else if (a === '--per-page') out.perPage = Math.max(1, Math.min(200, Number(next())));
    else if (a === '--max-pages') out.maxPages = Number(next());
    else if (a === '--concurrency') out.concurrency = Math.max(1, Number(next()));
    else if (a === '--sheet') out.sheet = String(next());
    else if (a === '--no-detail') out.detail = false;
    else if (a === '--min-draws') out.minDraws = Number(next());
    else if (a === '--force') out.force = true;
    else if (a === '--no-create-missing') out.createMissing = false;
    else if (a === '--create-missing') out.createMissing = true;
    else if (a === '--only') out.only = String(next()).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--max-authors') out.maxAuthors = Number(next());
    else if (a === '--base') out.base = String(next()).replace(/\/+$/, '');
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 28).join('\n')); process.exit(0); }
  }
  return out;
}

const opt = parseArgs(process.argv.slice(2));
if (opt.lottery !== 'macao') {
  console.warn(`\n警告：lottery=${opt.lottery}。prediction_record 没有彩种字段，非 macao 期号可能与 macao 同期号撞唯一键，请确认口径。`);
}

/* ============================== 环境 / DB ============================== */

function loadEnv() {
  const env = {};
  try {
    for (const line of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* 用默认值 */ }
  return env;
}

const env = loadEnv();
const conn = await mysql.createConnection({
  host: env.DB_HOST ?? '127.0.0.1',
  port: Number(env.DB_PORT ?? 3306),
  user: env.DB_USER ?? 'root',
  password: env.DB_PASSWORD ?? '',
  database: env.DB_NAME ?? 'lottery',
  charset: 'utf8mb4',
  dateStrings: true,
});

/* ============================== HTTP ============================== */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const FAKE_SNI = 'www.baidu.com';
let useFakeSni = false;
const isNetErr = (e) => /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|socket|network|请求超时/i.test(
  `${e?.message ?? ''} ${e?.cause?.code ?? ''} ${e?.cause?.message ?? ''}`,
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getJsonFakeSni(pathname) {
  return new Promise((resolve, reject) => {
    const u = new URL(opt.base);
    const req = https.request({
      host: u.hostname,
      port: u.port || 443,
      path: pathname,
      servername: FAKE_SNI,       // 绕过本机 SNI 阻断；服务器端一般按 Host 路由
      rejectUnauthorized: false,
      headers: {
        Host: u.host,
        accept: 'application/json, text/plain, */*',
        'accept-language': 'zh-CN,zh;q=0.9',
        'user-agent': UA,
      },
      timeout: 25_000,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(body)); } catch { reject(new Error('响应不是合法 JSON')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
    req.end();
  });
}

async function getJson(pathname) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!useFakeSni) {
      try {
        const res = await fetch(opt.base + pathname, {
          headers: { accept: 'application/json, text/plain, */*', 'user-agent': UA },
          signal: AbortSignal.timeout(25_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (e) {
        if (!isNetErr(e)) throw e;
        useFakeSni = true; // 本机 SNI 被阻断，后续全部走伪造 SNI
      }
    }
    try {
      return await getJsonFakeSni(pathname);
    } catch (e) {
      if (!isNetErr(e) || attempt === 2) throw e;
      await sleep(500 * (attempt + 1));
    }
  }
  throw new Error('请求失败');
}

/* ============================== 解析 ============================== */

const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const ZODIAC_SET = new Set(ZODIAC.split(''));
const pad3 = (n) => String(n).padStart(3, '0');

function toPlain(html) {
  return String(html ?? '')
    // 正文里常有零宽空格（<font> 标签残留），会把连续生肖串打断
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

/** 找出文本里所有「连续生肖段」[start, end, 生肖串] */
function zodiacRuns(text) {
  const out = [];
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

/** 把仅被空格/顿号等分隔的相邻生肖段合并（兼容「鼠龙虎兔 羊鸡狗猪牛」） */
function mergeRuns(text, runs) {
  if (!runs.length) return [];
  const merged = [runs[0].slice()];
  for (const r of runs.slice(1)) {
    const prev = merged[merged.length - 1];
    const gap = text.slice(prev[1], r[0]);
    if (/^[\s、，,／/·.。\-]*$/.test(gap) && prev[2].length + r[2].length <= 12) {
      prev[1] = r[1];
      prev[2] += r[2];
    } else {
      merged.push(r.slice());
    }
  }
  return merged;
}

/**
 * 解析一篇正文里的多期预测。
 * 按每个「NNN期」切分段（期号与生肖可能被 <br> 分到两行），
 * 段内取「开」之前最靠后的 ≥9 生肖连续段，取前 9 个并校验不重复。
 * 返回 [{ drawNo, zodiacs }]，按正文顺序；已按首个连续方向截断 + draw 上限过滤。
 */
function parseContent(content, maxDraw = 0) {
  const plain = toPlain(content);
  const marks = [...plain.matchAll(/(\d{2,3})\s*期/g)];
  const parsed = [];
  const seen = new Set();

  for (let i = 0; i < marks.length; i++) {
    const drawNo = Number(marks[i][1]);
    if (seen.has(drawNo)) continue;
    const seg = plain.slice(marks[i].index, marks[i + 1]?.index ?? plain.length);
    const beforeKai = seg.split('开')[0] ?? seg;
    const runs = mergeRuns(beforeKai, zodiacRuns(beforeKai));
    const candidates = runs.filter((r) => r[2].length >= 9);
    if (!candidates.length) continue;

    const chars = candidates[candidates.length - 1][2];
    const zodiacs = [];
    for (const c of chars) {
      if (!zodiacs.includes(c)) zodiacs.push(c);
      if (zodiacs.length === 9) break;
    }
    if (zodiacs.length < 9 || new Set(zodiacs).size !== 9) continue;

    seen.add(drawNo);
    parsed.push({ drawNo, zodiacs: zodiacs.join('') });
  }
  if (!parsed.length) return [];

  // 正文可能把上一年尾段拼在后面（334→001 后接 365→202）：
  // 按首个连续方向截断，避免把上一年期号当成今年。
  const direction = parsed.length > 1 ? Math.sign(parsed[1].drawNo - parsed[0].drawNo) || 1 : 1;
  let cut = parsed.length;
  for (let i = 1; i < parsed.length; i++) {
    const d = Math.sign(parsed[i].drawNo - parsed[i - 1].drawNo);
    if (d !== 0 && d !== direction) { cut = i; break; }
  }
  const out = parsed.slice(0, cut);
  return maxDraw ? out.filter((p) => p.drawNo >= 1 && p.drawNo <= maxDraw) : out;
}

/**
 * 期号 → 该年在日历上的大约日期（第 1 期 ≈ 1 月 1 日）。
 * 用于剔除帖子里拼接的上一年尾段：如果某期的日历日期比发帖时间晚太多，
 * 说明它不是今年的期（如 1 月 1 日帖子里出现 366 期）。
 */
function impliedDate(drawNo) {
  const d = new Date(Date.UTC(opt.year, 0, 1));
  d.setUTCDate(d.getUTCDate() + drawNo - 1);
  return d.getTime();
}

/** 发帖时间（站点本地时间，近似按 UTC 处理，误差由 10 天缓冲覆盖） */
function postTime(createdAt) {
  const t = Date.parse(String(createdAt ?? '').replace(' ', 'T') + 'Z');
  return Number.isNaN(t) ? null : t;
}

/** 按发帖时间剔除上一年尾段（允许 10 天缓冲，兼容提前一两期预测） */
function filterByPostTime(items, createdAt) {
  const t = postTime(createdAt);
  if (t == null) return items;
  const limit = t + 10 * 24 * 3600 * 1000;
  return items.filter((p) => impliedDate(p.drawNo) <= limit);
}

/** 正文首行，报告里展示用 */
function firstLine(content) {
  const line = toPlain(content).split('\n').map((s) => s.trim()).find(Boolean) ?? '';
  return line.slice(0, 60);
}

/* ============================== 栏目接口 ============================== */

async function fetchAllPosts() {
  const posts = [];
  let cursor = null;
  let page = 0;
  do {
    const q = new URLSearchParams({ tags: String(opt.tag), per_page: String(opt.perPage) });
    if (cursor) q.set('cursor', cursor);
    const d = await getJson(`/api/v1/forums/categorys/forum/${opt.year}/cursor?${q}`);
    if (!d?.success || !Array.isArray(d.data)) throw new Error(`栏目接口异常：${d?.message ?? '响应格式不对'}`);
    posts.push(...d.data);
    page++;
    cursor = d.next_cursor || null;
    process.stdout.write(`\r  栏目翻页 ${page}，累计 ${posts.length} 帖   `);
  } while (cursor && page < opt.maxPages);
  process.stdout.write('\n');
  return { posts, pages: page, hasMore: !!cursor };
}

/* ============================== 并发 ============================== */

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/* ============================== 主流程 ============================== */

const only = opt.only ? new Set(opt.only) : null;
const wantLottery = opt.lottery === 'all' ? null : opt.lottery;

console.log(`\n[1/4] 拉取 ${opt.year} 年 9肖 栏目（tag=${opt.tag}, lottery=${opt.lottery}）`);
const { posts, pages, hasMore } = await fetchAllPosts();
console.log(`      共 ${posts.length} 帖 / ${pages} 页${hasMore ? '（未翻完，已到 max-pages）' : ''}`);

// 按作者分组（保留全部帖子用于预览解析）
/** @type {Map<string, {user: any, posts: any[]}>} */
const authors = new Map();
for (const p of posts) {
  if (!p?.user?.id || p.status !== 'published') continue;
  if (wantLottery && p.lottery !== wantLottery) continue;
  const key = String(p.user.id);
  if (!authors.has(key)) authors.set(key, { user: p.user, posts: [] });
  authors.get(key).posts.push(p);
}
for (const a of authors.values()) a.posts.sort((x, y) => y.id - x.id);

let authorList = [...authors.entries()];
if (only) {
  authorList = authorList.filter(([uid, a]) => only.has(uid) || only.has(a.user.nickname));
}
if (opt.maxAuthors > 0) authorList = authorList.slice(0, opt.maxAuthors);
console.log(`      去重作者 ${authorList.length} 个`);

console.log(`\n[2/4] 解析预览${opt.detail ? ' + 抓取最新帖详情' : ''}（并发 ${opt.concurrency}）`);

/** @type {Array<{uid:string,nickname:string,row:any|null,draws:Map<number,string>,detailId:number,previewCount:number,detailCount:number,note:string}>} */
const results = await mapLimit(authorList, opt.concurrency, async ([uid, a]) => {
  // ① 预览：每帖 3 期，合起来覆盖最近约 70 期
  const draws = new Map();
  let previewCount = 0;
  for (const p of a.posts) {
    for (const it of filterByPostTime(parseContent(p.content ?? ''), p.created_at)) {
      if (!draws.has(it.drawNo)) { draws.set(it.drawNo, it.zodiacs); previewCount++; }
    }
  }

  // ② 最新一帖详情：整年历史（archive 型作者一帖就够）
  let detailCount = 0;
  let detailId = a.posts[0]?.id ?? 0;
  let note = '';
  if (opt.detail && a.posts.length) {
    try {
      const d = await getJson(`/api/v1/forums/${detailId}`);
      if (d?.id && d.content) {
        for (const it of filterByPostTime(parseContent(d.content), d.created_at)) {
          if (!draws.has(it.drawNo)) { draws.set(it.drawNo, it.zodiacs); detailCount++; }
        }
        note = firstLine(d.content);
      } else {
        note = `详情无正文（HTTP ${d?.code ?? '?'}）`;
      }
    } catch (e) {
      note = `详情失败：${e.message}`;
    }
  }

  return {
    uid,
    nickname: a.user.nickname,
    row: null,
    draws,
    detailId,
    previewCount,
    detailCount,
    note,
  };
});

console.log(`      解析完成：${results.length} 个作者，合计 ${results.reduce((n, r) => n + r.draws.size, 0)} 期`);

/* ---------- 映射 platform_info ---------- */

console.log(`\n[3/4] 匹配 platform_info（17图库 × 9肖）`);
const [platRows] = await conn.query(
  `SELECT id, plat_type, plat_name, plat_predict_name, plat_url_name, plat_web_url, source_sheet, plat_status
     FROM platform_info
    WHERE plat_name = '17图库' AND plat_type = '9肖' AND deleted_at IS NULL`,
);
const byUid = new Map();
const byNick = new Map();
for (const r of platRows) {
  const uid = String(r.plat_web_url ?? '').match(/users\/(\d+)/)?.[1];
  if (uid) byUid.set(uid, r);
  byNick.set(r.plat_predict_name, r);
}

// --apply 时把「建栏目 + 写记录」放在同一事务里，失败整体回滚
if (opt.apply) await conn.beginTransaction();
let created = 0;
let wouldCreate = 0;
const conflicts = [];
const renamed = [];
const feedNicknames = new Set(results.map((r) => r.nickname));
for (const r of results) {
  // 昵称优先：platform_info 的栏目名就是作者昵称；plat_web_url 里的 userId 可能配错
  //（实测「听海」的网址指向了 101886=给十次），只靠 userId 会串栏目。
  r.row = byNick.get(r.nickname) ?? null;
  if (!r.row) {
    const byUser = byUid.get(r.uid);
    if (byUser) {
      if (byUser.plat_predict_name === r.nickname) {
        r.row = byUser;
      } else if (!feedNicknames.has(byUser.plat_predict_name)) {
        // 老栏目名已不在 feed 里 → 同一作者改名（听海→给十次），沿用老栏目保历史连续
        r.row = byUser;
        renamed.push(`${byUser.plat_predict_name} → ${r.nickname}`);
      } else {
        conflicts.push(`${r.nickname}(uid=${r.uid}) 的 userId 已被「${byUser.plat_predict_name}」占用`);
      }
    }
  }
  if (!r.row && opt.createMissing) {
    // 新栏目要求有足够期数，过滤「杀肖规 / 7尾 / 六肖」等噪声帖
    if (r.draws.size < opt.minDraws) {
      r.skipReason = `期数 ${r.draws.size} < ${opt.minDraws}`;
      continue;
    }
    const [ex] = await conn.query(
      `SELECT id FROM platform_info
        WHERE plat_type='9肖' AND plat_name='17图库' AND plat_predict_name=? AND deleted_at IS NULL LIMIT 1`,
      [r.nickname],
    );
    if (ex.length) {
      r.row = platRows.find((x) => x.id === ex[0].id) ?? { id: ex[0].id, plat_predict_name: r.nickname, plat_url_name: null, source_sheet: opt.sheet };
    } else {
      // 只在 --apply 时真正建；预览阶段先给一个临时 id，方便统计
      if (!opt.apply) {
        r.row = { id: 0, plat_predict_name: r.nickname, plat_url_name: null, source_sheet: opt.sheet, _new: true };
        wouldCreate++;
      } else {
        const url = `${opt.base}/#/users/${r.uid}/forums/${r.detailId}`;
        const [ins] = await conn.query(
          `INSERT INTO platform_info
             (plat_type, plat_name, plat_predict_name, plat_url_name, plat_web_url,
              api_enabled, api_method, api_per_page, fetch_tag, source_sheet, plat_status)
           VALUES ('9肖','17图库',?,?,?,1,'forum_api',30,'可自动获取',?,1)
           ON DUPLICATE KEY UPDATE
             plat_web_url=VALUES(plat_web_url), api_enabled=1, api_method='forum_api',
             fetch_tag='可自动获取', plat_status=1`,
          [r.nickname, `高手论讨->${r.nickname}`, url, opt.sheet],
        );
        const id = ins.insertId || (await conn.query(
          `SELECT id FROM platform_info WHERE plat_type='9肖' AND plat_name='17图库' AND plat_predict_name=? AND deleted_at IS NULL LIMIT 1`,
          [r.nickname],
        ))[0][0].id;
        r.row = { id, plat_predict_name: r.nickname, plat_url_name: `高手论讨->${r.nickname}`, source_sheet: opt.sheet, _new: true };
        created++;
      }
    }
  }
}
const missing = results.filter((r) => !r.row).length;
console.log(`      已匹配 ${results.length - missing - created - wouldCreate} 个；${opt.apply ? '新建' : '将新建'} ${created + wouldCreate} 个；未匹配 ${missing} 个`);
if (conflicts.length) {
  console.log(`      userId 冲突 ${conflicts.length} 个（已按昵称新建/跳过，不串栏目）：`);
  for (const c of conflicts.slice(0, 8)) console.log(`        ${c}`);
}
if (renamed.length) {
  console.log(`      改名沿用老栏目 ${renamed.length} 个：${renamed.join('、')}`);
}
const newRows = results.filter((r) => r.row?._new);
if (newRows.length) {
  console.log(`      新建栏目：${newRows.map((r) => `${r.nickname}(${r.draws.size}期)`).join('、')}`);
}

/* ---------- 生成待写行 ---------- */

const [drawRows] = await conn.query(
  `SELECT issue_number, DATE_FORMAT(draw_date,'%Y-%m-%d') AS draw_date, special_zodiac
     FROM draw_history WHERE draw_year = ? AND status = 1`,
  [opt.year],
);
const dateMap = new Map(drawRows.map((r) => [Number(r.issue_number), r]));

const batch = `category9x:${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(Date.now()).slice(-6)}`;
/** @type {Array<any>} */
const records = [];
/** @type {Array<any>} */
const pendings = [];

for (const r of results) {
  if (!r.row) continue;
  r.recCount = 0;
  r.pendCount = 0;
  const channelName = r.row.plat_predict_name;
  const channelUrl = r.row.plat_url_name ?? `高手论讨->${channelName}`;
  const sheet = r.row.source_sheet ?? opt.sheet;
  const url = `${opt.base}/#/users/${r.uid}/forums/${r.detailId}`;
  const platformId = r.row.id || null;

  for (const [drawNo, zodiacs] of r.draws) {
    const killed = [...ZODIAC].filter((z) => !zodiacs.includes(z)).join('');
    const dh = dateMap.get(drawNo);
    const base = {
      platformId, platformName: '17图库', channelName, channelUrl, sheet,
      predictType: '9肖', postId: r.detailId, drawYear: opt.year, drawNo,
      zodiacs, killed, url,
    };
    if (dh?.draw_date) {
      const hit = dh.special_zodiac && zodiacs.includes(dh.special_zodiac) ? '命中' : (dh.special_zodiac ? '未命中' : '待开奖');
      records.push({ ...base, drawDate: dh.draw_date, hit });
      r.recCount++;
    } else {
      pendings.push(base);
      r.pendCount++;
    }
  }
}

/* ---------- 与库内已有记录比对（默认不覆盖不同内容） ---------- */

const [existRows] = await conn.query(
  `SELECT channel_name, issue_number, prediction_content
     FROM prediction_record
    WHERE platform_name='17图库' AND predict_type='9肖' AND draw_year=? AND deleted_at IS NULL`,
  [opt.year],
);
const existMap = new Map(existRows.map((r) => [`${r.channel_name}|${Number(r.issue_number)}`, r.prediction_content]));
let sameCount = 0;
let diffCount = 0;
let freshCount = 0;
const diffSamples = [];
for (const rec of records) {
  const old = existMap.get(`${rec.channelName}|${rec.drawNo}`);
  if (old == null) { freshCount++; continue; }
  if (old === rec.zodiacs) { sameCount++; rec.skip = true; continue; }
  diffCount++;
  rec.oldZodiacs = old;
  if (!opt.force) rec.skip = true;
  if (diffSamples.length < 10) diffSamples.push(`${rec.channelName} ${rec.drawNo}期：库=${old} / 新=${rec.zodiacs}`);
}
const writeRecords = records.filter((r) => !r.skip);
console.log(`\n      与库内比对：一致 ${sameCount}，不同 ${diffCount}（${opt.force ? '强制覆盖' : '默认跳过'}），新增 ${freshCount}`);
if (diffSamples.length) {
  console.log('      差异样例：');
  for (const s of diffSamples) console.log(`        ${s}`);
}

/* ---------- 报告 ---------- */

console.log(`\n[4/4] ${opt.apply ? '写库' : '预览结果（未写库，加 --apply 执行）'}`);
console.log(`      prediction_record：${writeRecords.length} 行（待写；总解析 ${records.length}）`);
console.log(`      conf_fetch_pending：${pendings.length} 行（开奖数据未入库，后续 flush 落库）`);
console.log(`      新建 platform_info：${created + wouldCreate} 个${opt.apply ? '' : '（预览，未真正创建）'}`);

const sorted = [...results].sort((a, b) => b.draws.size - a.draws.size);
console.log('\n      作者            期数   可落库   挂起   详情首行');
console.log('      ─────────────────────────────────────────────────────────────────────');
for (const info of sorted.slice(0, 60)) {
  console.log(`      ${info.nickname.padEnd(12, '　')} ${String(info.draws.size).padStart(5)} ${String(info.recCount ?? 0).padStart(7)} ${String(info.pendCount ?? 0).padStart(6)}   ${(info.note ?? '').slice(0, 36)}`);
}
if (sorted.length > 60) console.log(`      … 其余 ${sorted.length - 60} 个作者略`);

if (!opt.apply) {
  console.log('\n预览完成，未写库。确认无误后加 --apply。');
  await conn.end();
  process.exit(0);
}

/* ---------- 写库 ---------- */

try {
  const recordSql = `INSERT INTO prediction_record
    (draw_date, draw_year, issue_number, predict_type, platform_id, platform_name,
     channel_url_name, channel_name, source_sheet, url_display, url_target,
     prediction_content, killed_content, hit_result, source_file, import_batch)
    VALUES ?
    ON DUPLICATE KEY UPDATE
      prediction_content=VALUES(prediction_content),
      killed_content=VALUES(killed_content),
      platform_id=VALUES(platform_id),
      channel_url_name=VALUES(channel_url_name),
      source_sheet=VALUES(source_sheet),
      url_display=VALUES(url_display),
      url_target=VALUES(url_target),
      source_file=VALUES(source_file),
      import_batch=VALUES(import_batch),
      deleted_at=NULL,
      hit_result=IF(prediction_record.hit_result='待开奖', VALUES(hit_result), prediction_record.hit_result)`;
  for (let i = 0; i < writeRecords.length; i += 100) {
    const chunk = writeRecords.slice(i, i + 100).map((x) => [
      x.drawDate, x.drawYear, pad3(x.drawNo), x.predictType, x.platformId, x.platformName,
      x.channelUrl, x.channelName, x.sheet, x.url, x.url, x.zodiacs, x.killed, x.hit,
      `api:forum:${x.postId}`, batch,
    ]);
    await conn.query(recordSql, [chunk]);
  }

  const pendingSql = `INSERT INTO conf_fetch_pending
    (source_id, platform_id, platform_name, channel_name, channel_url_name, source_sheet, predict_type,
     post_id, draw_year, draw_no, prediction_content, killed_content, url_display, url_target)
    VALUES ?
    ON DUPLICATE KEY UPDATE
      prediction_content=VALUES(prediction_content),
      killed_content=VALUES(killed_content),
      post_id=VALUES(post_id),
      url_display=VALUES(url_display),
      url_target=VALUES(url_target),
      flushed_at=NULL`;
  for (let i = 0; i < pendings.length; i += 100) {
    const chunk = pendings.slice(i, i + 100).map((x) => [
      0, x.platformId, x.platformName, x.channelName, x.channelUrl, x.sheet, x.predictType,
      x.postId, x.drawYear, x.drawNo, x.zodiacs, x.killed, x.url, x.url,
    ]);
    await conn.query(pendingSql, [chunk]);
  }

  // 更新栏目采集时间/最新期
  for (const r of results) {
    if (!r.row?.id) continue;
    const maxDraw = r.draws.size ? Math.max(...r.draws.keys()) : null;
    await conn.query(
      `UPDATE platform_info SET api_last_fetch_at = NOW(), api_last_draw = ? WHERE id = ?`,
      [maxDraw, r.row.id],
    );
  }

  await conn.commit();
  console.log(`\n写库完成：prediction_record ${writeRecords.length} 行，conf_fetch_pending ${pendings.length} 行，批次 ${batch}`);
} catch (e) {
  await conn.rollback();
  console.error('\n写库失败，已回滚：', e.message);
  process.exitCode = 1;
} finally {
  await conn.end();
}
