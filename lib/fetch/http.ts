// 出站 HTTP：GET JSON / POST JSON（浏览器风格头），带超时，不抛异常
// 与 lib/sync/upstream.ts 的约定一致：错误由调用方决定如何展示
import https from 'node:https';

export type HttpJsonResult =
  | { ok: true; status: number; data: unknown; ms: number }
  | { ok: false; status: number; error: string; ms: number };

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const FAKE_SNI = 'www.baidu.com';
// 部分网络环境会按 SNI 重置连接（17图库域名实测），首次失败后自动降级为
// https + 伪造 servername + 真实 Host 头；服务器上通常用不到。
let useFakeSni = false;
const isNetErr = (e: unknown) =>
  /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|socket|network|请求超时/i.test(
    `${e instanceof Error ? e.message : String(e)} ${(e as any)?.cause?.code ?? ''} ${(e as any)?.cause?.message ?? ''}`,
  );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function err(status: number, e: unknown, t0: number): HttpJsonResult {
  const msg = e instanceof Error ? e.message : String(e);
  const error = e instanceof Error && e.name === 'TimeoutError' ? '请求超时' : msg;
  return { ok: false, status, error, ms: Date.now() - t0 };
}

function getJsonFakeSni(url: string, timeoutMs: number, t0: number): Promise<HttpJsonResult> {
  return new Promise((resolve) => {
    let u: URL;
    try { u = new URL(url); } catch { resolve(err(0, new Error('URL 不合法'), t0)); return; }
    const req = https.request(
      {
        host: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        servername: FAKE_SNI,
        rejectUnauthorized: false,
        headers: {
          Host: u.host,
          Accept: 'application/json, text/plain, */*',
          'User-Agent': UA,
        },
        timeout: timeoutMs,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (d) => { body += d; });
        res.on('end', () => {
          const ms = Date.now() - t0;
          if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
            resolve({ ok: false, status: res.statusCode, error: `HTTP ${res.statusCode}`, ms });
            return;
          }
          try { resolve({ ok: true, status: res.statusCode ?? 0, data: JSON.parse(body), ms }); }
          catch { resolve({ ok: false, status: res.statusCode ?? 0, error: '响应不是合法 JSON', ms }); }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', (e) => resolve(err(0, e, t0)));
    req.end();
  });
}

/** GET 一个 JSON 接口。25s 超时。 */
export async function getJson(url: string, timeoutMs = 25_000): Promise<HttpJsonResult> {
  const t0 = Date.now();
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!useFakeSni) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        const ms = Date.now() - t0;
        if (!res.ok) {
          const bad = { ok: false as const, status: res.status, error: `HTTP ${res.status}`, ms };
          if (res.status >= 500 && attempt < 2) { await sleep(400 * (attempt + 1)); continue; }
          return bad;
        }
        const text = await res.text();
        try {
          return { ok: true as const, status: res.status, data: JSON.parse(text), ms };
        } catch {
          return { ok: false as const, status: res.status, error: '响应不是合法 JSON', ms };
        }
      } catch (e) {
        if (!isNetErr(e)) return err(0, e, t0);
        useFakeSni = true;
      }
    }
    const r = await getJsonFakeSni(url, timeoutMs, t0);
    if (r.ok) return r;
    // 网络错误 / 5xx 重试；4xx 不重试（站点不会因为重试变好）
    const retryable = isNetErr(r.error) || r.status === 0 || r.status >= 500;
    if (!retryable || attempt === 2) return r;
    await sleep(400 * (attempt + 1));
  }
  throw new Error('请求失败');
}

/** POST JSON（浏览器风格头）。给未来 POST 型接口用。 */
export async function postJsonLikeBrowser(
  url: string,
  body: unknown,
  timeoutMs = 30_000,
): Promise<HttpJsonResult> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA, Accept: 'application/json, text/plain, */*' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ms = Date.now() - t0;
    if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}`, ms };
    const text = await res.text();
    try {
      return { ok: true, status: res.status, data: JSON.parse(text), ms };
    } catch {
      return { ok: false, status: res.status, error: '响应不是合法 JSON', ms };
    }
  } catch (e) {
    return err(0, e, t0);
  }
}
