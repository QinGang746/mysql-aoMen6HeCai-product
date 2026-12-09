// 探针4：看剩余 topic 失败页的原始期段写法（只读）。
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
const env = {};
try { for (const l of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch {}
const conn = await mysql.createConnection({ host: env.DB_HOST ?? '127.0.0.1', port: Number(env.DB_PORT ?? 3306), user: env.DB_USER ?? 'root', password: env.DB_PASSWORD ?? '', database: env.DB_NAME ?? 'lottery', charset: 'utf8mb4' });
const [rows] = await conn.query(`SELECT plat_predict_name, plat_web_url FROM platform_info WHERE deleted_at IS NULL AND api_enabled = 1 AND plat_web_url <> '' AND plat_predict_name IN ('恍然大悟','公西柔是','七口八嘴')`);
await conn.end();
const stripHtml = (h) => String(h ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
for (const row of rows) {
  console.log('\n=====', row.plat_predict_name, '=====');
  let html;
  try {
    const r = await fetch(row.plat_web_url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) });
    const buf = Buffer.from(await r.arrayBuffer());
    const meta = buf.toString('latin1').match(/charset=["']?([a-zA-Z0-9-]+)/i);
    const cs = (r.headers.get('content-type')?.match(/charset=([a-zA-Z0-9-]+)/i)?.[1] ?? meta?.[1] ?? 'utf-8').toLowerCase();
    try { html = new TextDecoder(cs).decode(buf); } catch { html = buf.toString('utf8'); }
  } catch (e) { console.log(' fetch err', e.cause?.code ?? e.message); continue; }
  const jsUrls = [...new Set([...html.matchAll(/https?:\/\/[^"'\s]+\/upload\/script\/[^"'\s]+?\.js/g)].map((m) => m[0]))];
  let decoded = '';
  for (const u of jsUrls) { try { const j = await (await fetch(u, { signal: AbortSignal.timeout(15_000) })).text(); for (const m of j.matchAll(/strdecode\("([^"]+)"\)/g)) { const s = Buffer.from(m[1], 'base64').toString('utf8'); if (!s.includes('�')) decoded += s; } } catch {} }
  const plain = stripHtml(jsUrls.length ? decoded : html);
  const i = plain.search(/\d{2,3}期/);
  console.log(' window:', JSON.stringify(plain.slice(Math.max(0, i - 10), i + 360)));
}