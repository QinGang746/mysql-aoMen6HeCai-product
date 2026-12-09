// 探针2：确认括号变体 / gb2312 解码 / art_zhuanqu 正文格式 / SPA 数据接口（只读）。
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
const env = {};
try { for (const l of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch {}
const conn = await mysql.createConnection({ host: env.DB_HOST ?? '127.0.0.1', port: Number(env.DB_PORT ?? 3306), user: env.DB_USER ?? 'root', password: env.DB_PASSWORD ?? '', database: env.DB_NAME ?? 'lottery', charset: 'utf8mb4' });
const [rows] = await conn.query(`SELECT plat_predict_name, plat_web_url FROM platform_info WHERE deleted_at IS NULL AND api_enabled = 1 AND plat_web_url <> '' AND plat_predict_name IN ('实力九肖','天线宝宝','无错九肖王','九肖一码')`);
await conn.end();
const stripHtml = (h) => String(h ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
const get = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) }); return { r, buf: Buffer.from(await r.arrayBuffer()) }; };

for (const row of rows) {
  const name = row.plat_predict_name, url = row.plat_web_url;
  console.log('\n=====', name, '=====');
  if (!url) { console.log('  (empty url)'); continue; }
  let r, buf;
  try { ({ r, buf } = await get(url)); } catch (e) { console.log('  fetch err:', e.message, e.cause?.code ?? ''); continue; }
  const ct = r.headers.get('content-type') ?? '';
  const metaM = buf.toString('latin1').match(/charset=["']?([a-zA-Z0-9-]+)/i);
  const charset = (ct.match(/charset=([a-zA-Z0-9-]+)/i)?.[1] ?? metaM?.[1] ?? 'utf-8').toLowerCase();
  console.log('content-type:', ct, '| meta charset:', metaM?.[1], '| use:', charset);
  let html;
  try { html = new TextDecoder(charset).decode(buf); } catch { html = buf.toString('utf8'); }
  const jsUrls = [...new Set([...html.matchAll(/https?:\/\/[^"'\s]+\/upload\/script\/[^"'\s]+?\.js/g)].map((m) => m[0]))];
  let decoded = '';
  for (const u of jsUrls) {
    try { const j = await (await fetch(u, { signal: AbortSignal.timeout(15_000) })).text(); for (const m of j.matchAll(/strdecode\("([^"]+)"\)/g)) { const s = Buffer.from(m[1], 'base64').toString('utf8'); if (!s.includes('�')) decoded += s; } } catch {}
  }
  const body = jsUrls.length ? decoded : html;
  const plain = stripHtml(body);
  // 括号变体匹配计数
  const variants = { '【】': /(\d{2,3})期[^【】]{0,30}【([^【】]{2,20})】[^【】]{0,20}开/g, '《》': /(\d{2,3})期[^《》]{0,30}《([^《》]{2,20})》[^《》]{0,20}开/g, '（）': /(\d{2,3})期[^（）]{0,30}（([^（）]{2,20})）[^（）]{0,20}开/g, '{}': /(\d{2,3})期[^{}]{0,30}\{([^{}]{2,20})\}[^{}]{0,20}开/g, '〖〗': /(\d{2,3})期[^〖〗]{0,30}〖([^〖〗]{2,20})〗[^〖〗]{0,20}开/g };
  for (const [k, re] of Object.entries(variants)) console.log('  bracket', k, 'matches:', [...plain.matchAll(re)].length);
  // 含「期」的样本行
  const lines = plain.split('\n').map((s) => s.trim()).filter((s) => /\d{2,3}\s*期/.test(s));
  console.log('  期-lines sample:', JSON.stringify(lines.slice(0, 4)));
  // SPA：列出所有 script src 与可能的数据接口
  if (!jsUrls.length && /#(am|\/)/.test(url)) {
    console.log('  all script src:', [...html.matchAll(/<script[^>]+src=["']([^"']+)/g)].map((m) => m[1]).slice(0, 12));
    console.log('  api-ish urls:', [...new Set([...html.matchAll(/["'](\/[a-z0-9_\/.-]*(?:api|json|data|ajax)[a-z0-9_\/.-]*)["']/gi)].map((m) => m[1]))].slice(0, 12));
  }
}