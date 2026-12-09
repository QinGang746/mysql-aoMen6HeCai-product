import https from 'node:https';
import { previewDraws } from '@/lib/drawImport';
import { json } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 上游开奖接口（与 scripts/fetch_config.json 保持一致）；可用环境变量切换镜像：DRAW_API_HOST / DRAW_API_PORT
const API = {
  hostname: process.env.DRAW_API_HOST || 'kj.9bkj.com',
  port: Number(process.env.DRAW_API_PORT || 1888),
  path: '/kj',
  timeoutMs: 300_000, // 接口很慢，单年可能要几分钟
  headers: {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    Accept: 'application/json, text/plain, */*',
    Referer: 'https://9.48kk50.com:1888/',
    // 长连接/压缩流易被上游中途 reset：显式短连接 + 不压缩
    Connection: 'close',
    'Accept-Encoding': 'identity',
  },
  maxBytes: 20 * 1024 * 1024,
};

// 强制 IPv4 + 不复用连接：规避 IPv6 路径/keep-alive 复用导致的 read ECONNRESET
const AGENT = new https.Agent({ keepAlive: false, family: 4 });

export const runtime = 'nodejs';
export const maxDuration = 600;

function fetchYear(year: number): Promise<{ records: unknown[]; ms: number }> {
  const t0 = Date.now();
  const body = JSON.stringify({ g: 'am', y: year });
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => { if (!settled) { settled = true; clearTimeout(deadline); fn(); } };
    const req = https.request({
      hostname: API.hostname, port: API.port, path: API.path, method: 'POST',
      headers: { ...API.headers, 'Content-Length': Buffer.byteLength(body) },
      timeout: API.timeoutMs,
      agent: AGENT,
    }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        done(() => reject(new Error(`接口返回 HTTP ${res.statusCode}`)));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size > API.maxBytes) {
          req.destroy(new Error('接口响应过大'));
          return;
        }
        chunks.push(c);
      });
      res.on('error', (e) => done(() => reject(e)));
      res.on('end', () => {
        const txt = Buffer.concat(chunks).toString('utf8');
        let parsed: any;
        try { parsed = JSON.parse(txt.replace(/^﻿/, '')); }
        catch { done(() => reject(new Error('接口返回的不是合法 JSON'))); return; }
        const records = Array.isArray(parsed) ? parsed : parsed?.data ?? parsed?.list;
        if (!Array.isArray(records)) { done(() => reject(new Error('接口返回格式无法识别（没有 data/list 数组）'))); return; }
        done(() => resolve({ records, ms: Date.now() - t0 }));
      });
    });
    const deadline = setTimeout(() => req.destroy(new Error('接口响应超时（300 秒），请稍后重试')), API.timeoutMs + 30_000);
    req.on('timeout', () => req.destroy(new Error('接口连接超时（300 秒），请稍后重试')));
    req.on('error', (e) => done(() => reject(e)));
    req.end(body);
  });
}

async function fetchWithRetry(year: number) {
  let lastErr: unknown;
  const MAX = 4;
  for (let attempt = 1; attempt <= MAX; attempt++) {
    try {
      const r = await fetchYear(year);
      return { ...r, attempts: attempt };
    } catch (e) {
      lastErr = e;
      const err = e as any;
      // 只重试网络层错误（连接被重置/超时等），接口明确返回的 HTTP 错误不重试
      const retriable = !!err?.code || /ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|超时/.test(String(err?.message ?? ''));
      if (!retriable || attempt === MAX) break;
      const wait = 2000 * 2 ** (attempt - 1); // 2s/4s/8s 指数退避
      console.warn(`[draws/fetch] 第 ${attempt} 次拉取失败（${err?.message ?? err}），${wait / 1000}s 后重试`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastErr;
}

export async function POST(req: Request) {
  const t0 = Date.now();
  try {
    const auth = await requireApiAuth(['admin.draws']);
    if (!auth.ok) return auth.res;
    const b = await req.json().catch(() => ({}));
    const now = new Date();
    const year = b?.year === undefined || b?.year === '' ? now.getFullYear() : Number(b.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return json({ error: '年份不合法' }, 400);

    const { records, ms, attempts } = await fetchWithRetry(year);
    if (!records.length) return json({ error: `${year} 年接口没有返回任何记录` }, 502);

    // 只拉取 + 预览，不写库；确认后由前端调用 /api/admin/draws/import 写入
    const preview = await previewDraws({ records, overwrite: false });
    return json({ ...preview, records, year, fetched: records.length, fetchedMs: ms, attempts, totalMs: Date.now() - t0 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[draws/fetch]', msg);
    return json({ error: `拉取失败：${msg}` }, 502);
  }
}
