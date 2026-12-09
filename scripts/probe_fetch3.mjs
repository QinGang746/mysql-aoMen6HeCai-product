// 探针3：看 实力九肖 原始期段 / 红牛 gb2312 解码后正文 / SPA 脚本与数据接口（只读）。
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
const env = {};
try { for (const l of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch {}
const conn = await mysql.createConnection({ host: env.DB_HOST ?? '127.0.0.1', port: Number(env.DB_PORT ?? 3306), user: env.DB_USER ?? 'root', password: env.DB_PASSWORD ?? '', database: env.DB_NAME ?? 'lottery', charset: 'utf8mb4' });
const [rows] = await conn.query(`SELECT plat_predict_name, plat_web_url FROM platform_info WHERE deleted_at IS NULL AND api_enabled = 1 AND plat_web_url <> '' AND plat_predict_name IN ('实力九肖','无错九肖王','九肖一码')`);
await conn.end();
const stripHtml = (h) => String(h ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
for (const row of rows) {
  const name = row.plat_predict_name, url = row.plat_web_url;
  console.log('\n=====', name, '=====');
  let r, buf;
  try { r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) }); buf = Buffer.from(await r.arrayBuffer()); } catch (e) { console.log(' fetch err', e.cause?.code ?? e.message); continue; }
  const metaM = buf.toString('latin1').match(/charset=["']?([a-zA-Z0-9-]+)/i);
  const charset = (r.headers.get('content-type')?.match(/charset=([a-zA-Z0-9-]+)/i)?.[1] ?? metaM?.[1] ?? 'utf-8').toLowerCase();
  let html; try { html = new TextDecoder(charset).decode(buf); } catch { html = buf.toString('utf8'); }
  const jsUrls = [...new Set([...html.matchAll(/https?:\/\/[^"'\s]+\/upload\/script\/[^"'\s]+?\.js/g)].map((m) => m[0]))];
  let decoded = '';
  for (const u of jsUrls) { try { const j = await (await fetch(u, { signal: AbortSignal.timeout(15_000) })).text(); for (const m of j.matchAll(/strdecode\("([^"]+)"\)/g)) { const s = Buffer.from(m[1], 'base64').toString('utf8'); if (!s.includes('�')) decoded += s; } } catch {} }
  const plain = stripHtml(jsUrls.length ? decoded : html);
  if (name === '实力九肖') {
    const i = plain.indexOf('330期');
    console.log(' raw window:', JSON.stringify(plain.slice(Math.max(0, i - 20), i + 400)));
  } else if (name === '无错九肖王') {
    console.log(' gbk plain head:', JSON.stringify(plain.slice(0, 400)));
    console.log(' 期-lines:', JSON.stringify(plain.split('\n').map((s) => s.trim()).filter((s) => /\d{2,3}\s*期/.test(s)).slice(0, 5)));
    console.log(' links:', [...new Set([...html.matchAll(/href=["']([^"']+)["']/g)].map((m) => m[1]))].slice(0, 10));
  } else {
    console.log(' script src:', [...html.matchAll(/<script[^>]+src=["']([^"']+)/g)].map((m) => m[1]).slice(0, 15));
    console.log(' api-ish:', [...new Set([...html.matchAll(/["'](\/[a-zA-Z0-9_\/.-]*(?:api|json|data|ajax|list)[a-zA-Z0-9_\/.-]*)["']/gi)].map((m) => m[1]))].slice(0, 15));
    console.log(' plain head:', JSON.stringify(plain.slice(0, 200)));
  }
}