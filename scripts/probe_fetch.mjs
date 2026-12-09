// 探针：对比 node fetch 与浏览器差异，定位 HTML 抓取失败原因（只读，不写库）。
// 用法：node scripts/probe_fetch.mjs [栏目名,栏目名,...]   默认探代表性子集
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

console.log('proxy env:', {
  HTTP_PROXY: process.env.HTTP_PROXY ?? process.env.http_proxy ?? null,
  HTTPS_PROXY: process.env.HTTPS_PROXY ?? process.env.https_proxy ?? null,
  NO_PROXY: process.env.NO_PROXY ?? process.env.no_proxy ?? null,
});

const conn = await mysql.createConnection({
  host: env.DB_HOST ?? '127.0.0.1', port: Number(env.DB_PORT ?? 3306),
  user: env.DB_USER ?? 'root', password: env.DB_PASSWORD ?? '', database: env.DB_NAME ?? 'lottery', charset: 'utf8mb4',
});
const names = (process.argv[2] ?? '实力九肖,一肖一码,九肖一码,天线宝宝,无错九肖王,红颜白发').split(',');
const [rows] = await conn.query(
  `SELECT plat_name, plat_predict_name, plat_type, plat_web_url, api_url FROM platform_info
    WHERE deleted_at IS NULL AND plat_status = 1 AND api_enabled = 1 AND plat_predict_name IN (?)`, [names]);
await conn.end();

const stripHtml = (h) => String(h ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
const segRe = /(\d{2,3})期([^【】]{0,30})【([^【】]{2,20})】[^【】]{0,20}开/g;

for (const r of rows) {
  const url = r.plat_web_url || '';
  console.log('\n=====', r.plat_name, '/', r.plat_predict_name, '|', r.plat_type, '=====');
  console.log('plat_web_url:', url);
  console.log('api_url     :', r.api_url ?? '(null)');
  if (!url) { console.log('无地址'); continue; }
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', Accept: 'text/html,application/xhtml+xml,application/javascript,*/*' },
      signal: AbortSignal.timeout(25_000),
    });
    const html = await res.text();
    const ms = Date.now() - t0;
    const jsUrls = [...new Set([...html.matchAll(/https?:\/\/[^"'\s]+\/upload\/script\/[^"'\s]+?\.js/g)].map((m) => m[0]))];
    let decoded = '';
    for (const u of jsUrls.slice(0, 3)) {
      try {
        const js = await (await fetch(u, { signal: AbortSignal.timeout(15_000) })).text();
        for (const m of js.matchAll(/strdecode\("([^"]+)"\)/g)) {
          const seg = Buffer.from(m[1], 'base64').toString('utf8');
          if (!seg.includes('�')) decoded += seg;
        }
      } catch (e) { console.log('  js fetch err:', e.message, e.cause?.code ?? ''); }
    }
    const body = jsUrls.length ? decoded : html;
    const plain = stripHtml(body);
    const matches = [...plain.matchAll(segRe)].length;
    console.log(`HTTP ${res.status} | ${ms}ms | html ${html.length}B | script ${jsUrls.length} | decoded ${decoded.length}B | 期段匹配 ${matches}`);
    console.log('plain head:', JSON.stringify(plain.slice(0, 260)));
    if (!jsUrls.length) console.log('html head:', JSON.stringify(html.slice(0, 260)));
  } catch (e) {
    console.log(`FETCH ERR ${Date.now() - t0}ms:`, e.message, '| cause:', e.cause?.code ?? e.cause?.message ?? e.cause ?? '');
  }
}