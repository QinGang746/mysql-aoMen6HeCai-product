// 诊断：列出「接口获取」启用栏目中抓取/解析失败的栏目（与 lib/fetch 同口径，含 charset 解码 + 括号/裸行双变体）。
// 只读：不写库。采集地址 = plat_web_url（api_url 已废弃）。
// 用法：node scripts/diag_fetch_failures.mjs   （cwd 需为项目根，读 .env.local 的 DB_*）
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const env = {};
try {
  for (const line of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const ZSET = new Set(ZODIAC.split(''));
const EXPECT = { '4肖': 4, '6肖': 6, '7肖': 7, '8肖': 8, '9肖': 9 };
const stripHtml = (h) => String(h ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&diams;/g, '♦').replace(/&hearts;/g, '♥').replace(/&spades;/g, '♠').replace(/&clubs;/g, '♣').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

function parseTopicDraws(html, expect, contentLabel) {
  const plain = stripHtml(html);
  const out = [];
  const seen = new Set();
  const consider = (drawNo, labelSource, zsRaw, after, skipLabel = false) => {
    const zs = [...zsRaw].filter((c) => ZSET.has(c));
    if (!zs.length) return false;
    if (new Set(zs).size !== zs.length) return false;
    if (expect && zs.length !== expect) return false;
    if (!after.includes('开')) return false;
    let label = '';
    const lm = labelSource.match(/[一-龥]{2,10}(?:肖|中特|必中|一头|波色|单双|大小)/);
    if (lm) label = lm[0].replace(/^[期第]/, '');
    if (!skipLabel && contentLabel && !(label && label.includes(contentLabel)) && !labelSource.includes(contentLabel)) return false;
    if (seen.has(drawNo)) return false;
    seen.add(drawNo);
    out.push({ drawNo });
    return true;
  };
  const bracketRe = /([【《（{〖♥۞♦♠♣])([^【】《》（）{}〖〗♥۞♦♠♣]{1,30})([】》）}〗♥۞♦♠♣])/g;
  for (const pm of plain.matchAll(/(\d{2,3})期/g)) {
    const drawNo = Number(pm[1]);
    if (seen.has(drawNo)) continue;
    const start = pm.index + pm[0].length;
    const rest = plain.slice(start, start + 140);
    for (const bm of rest.matchAll(bracketRe)) {
      const ci = bm.index + bm[0].length;
      if (consider(drawNo, rest.slice(0, ci), bm[2], rest.slice(ci, ci + 30))) break;
    }
  }
  const bareRe = /(\d{2,3})期([^\n]{0,40})\n[ \t]*([鼠牛虎兔龙蛇马羊猴鸡狗猪]{2,12})[ \t]*\n[^\n]{0,30}开/g;
  for (const m of plain.matchAll(bareRe)) consider(Number(m[1]), m[2], m[3], '开', true);
  const kaiLineRe = /(\d{2,3})期([^\n]*开[^\n]*)\n[^\n]{0,12}[（(]([鼠牛虎兔龙蛇马羊猴鸡狗猪]{2,12})[）)]/g;
  for (const m of plain.matchAll(kaiLineRe)) consider(Number(m[1]), m[2], m[3], '开', true);
  return out;
}

function decodeBody(ct, buf) {
  const meta = buf.toString('latin1').match(/charset=["']?([a-zA-Z0-9-]+)/i);
  const label = (ct?.match(/charset=([a-zA-Z0-9-]+)/i)?.[1] ?? meta?.[1] ?? 'utf-8').toLowerCase();
  try { return new TextDecoder(label).decode(buf); } catch { return buf.toString('utf8'); }
}
async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', Accept: 'text/html,application/xhtml+xml,application/javascript,*/*' },
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return decodeBody(res.headers.get('content-type'), Buffer.from(await res.arrayBuffer()));
}
async function fetchHtmlContent(url) {
  const html = await fetchText(url);
  if (!html.trim()) throw new Error('页面为空');
  const jsUrls = [...new Set([...html.matchAll(/https?:\/\/[^"'\s]+\/upload\/script\/[^"'\s]+?\.js/g)].map((m) => m[0]))];
  if (!jsUrls.length) return html;
  let content = '';
  for (const u of jsUrls) {
    const js = await fetchText(u);
    for (const m of js.matchAll(/strdecode\("([^"]+)"\)/g)) {
      try { const seg = Buffer.from(m[1], 'base64').toString('utf8'); if (!seg.includes('�')) content += seg; } catch {}
    }
  }
  if (!content.trim()) throw new Error('内容脚本解码后为空');
  return content;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const conn = await mysql.createConnection({
  host: env.DB_HOST ?? '127.0.0.1', port: Number(env.DB_PORT ?? 3306),
  user: env.DB_USER ?? 'root', password: env.DB_PASSWORD ?? '', database: env.DB_NAME ?? 'lottery', charset: 'utf8mb4',
});
const [rows] = await conn.query(
  `SELECT id, plat_name, plat_predict_name, plat_type, source_sheet, plat_web_url
     FROM platform_info
    WHERE deleted_at IS NULL AND plat_status = 1 AND api_enabled = 1
    ORDER BY plat_name, source_sheet, plat_sort_no, plat_predict_name`,
);
await conn.end();

const failures = [];
let okCount = 0, forumSkip = 0;
for (const r of rows) {
  const eff = r.plat_web_url || '';
  const isForum = /^(https?:\/\/[^/]+)\/?#\/users\/(\d+)\/forums\//.test(eff);
  const expect = EXPECT[r.plat_type] ?? 0;
  if (!expect || !eff) continue;
  if (isForum) { forumSkip++; continue; }
  try {
    const content = await fetchHtmlContent(eff);
    const draws = parseTopicDraws(content, expect, null);
    if (!draws.length) throw new Error('解析失败：页面没有可识别的期段');
    okCount++;
  } catch (e) {
    failures.push({ plat: r.plat_name, channel: r.plat_predict_name, type: r.plat_type, sheet: r.source_sheet, url: eff, error: e instanceof Error ? e.message : String(e) });
  }
  await sleep(300);
}

console.log(`启用HTML栏目诊断：成功 ${okCount}，失败 ${failures.length}（论坛型跳过 ${forumSkip}）`);
console.log('');
console.log('| # | 平台 | 栏目 | 类型 | 来源sheet | 失败原因 | 网址(plat_web_url) |');
console.log('|---|------|------|------|-----------|----------|------|');
failures.forEach((f, i) => console.log(`| ${i + 1} | ${f.plat} | ${f.channel} | ${f.type} | ${f.sheet} | ${f.error} | ${f.url} |`));