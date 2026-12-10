// topic 型站点页面采集（123开奖 等）：/topic/{id}.html
// 页面结构：正文不在 HTML 里，而是引用若干 <script src=".../upload/script/**.js">，
// 每个 JS 内是 document.writeln(utf8to16(strdecode("..."))) 的 base64 段（已实测：解码即 UTF-8 明文）。
// 采集链路：HTML → 按序提取 script JS 列表 → 下载 → 收集 strdecode 段 → base64 解码拼接 → 交给解析器。
// 与论坛型（forum_api，17图库）不同：一个页面含该栏目全部历史期（如 326~229 期逐段），一次抓全。
import http from 'node:http';
import https from 'node:https';
import { getJson } from './http';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const FAKE_SNI = 'www.baidu.com';
const TIMEOUT_MS = 25_000;

/** 把 Node fetch 的内层原因带出来：线上只显示「fetch failed」时无法定位是 DNS、TCP、
 *  TLS 还是超时；undici 把真正原因放在 error.cause 里（如 ECONNRESET / ENOTFOUND）。 */
function causeText(e: unknown): string {
  const err = e as any;
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof Error && e.name === 'TimeoutError') return '请求超时';
  const cause = err?.cause;
  const detail = cause?.code ?? cause?.message ?? cause;
  return detail ? `${msg}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : msg;
}

type TextResult = { ok: true; text: string } | { ok: false; error: string };

/** 原生 https 通道：真实 SNI 在部分网络（实测阿里云服务器访问 1588 等站点）会被 RST，
 *  改用无关的 SNI 完成握手，再靠 Host 头让 CDN 路由到真实站点。
 *  这类 CDN 对非预期 SNI 会返回默认自签/过期证书，因此必须关闭证书校验（只抓公开页面）。 */
function nativeGetText(u: URL, timeoutMs = TIMEOUT_MS, redirects = 0): Promise<TextResult> {
  return new Promise((resolve) => {
    if (redirects > 5) { resolve({ ok: false, error: '重定向次数过多' }); return; }
    const isHttps = u.protocol === 'https:';
    const headers = {
      Host: u.host,
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml,application/javascript,*/*',
    };
    const onRes = (res: http.IncomingMessage) => {
      const status = res.statusCode ?? 0;
      const loc = res.headers.location;
      if (status >= 300 && status < 400 && loc) {
        res.resume();
        try {
          resolve(nativeGetText(new URL(loc, u), timeoutMs, redirects + 1));
        } catch {
          resolve({ ok: false, error: '重定向地址不合法' });
        }
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (d) => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
      res.on('end', () => {
        if (status < 200 || status >= 300) { resolve({ ok: false, error: `HTTP ${status}` }); return; }
        const ct = res.headers['content-type'];
        resolve({ ok: true, text: decodeBody(Array.isArray(ct) ? ct[0] : ct ?? null, Buffer.concat(chunks)) });
      });
      res.on('error', (e) => resolve({ ok: false, error: causeText(e) }));
    };
    const options = {
      host: u.hostname,
      port: u.port || (isHttps ? 443 : 80),
      path: `${u.pathname}${u.search}`,
      method: 'GET',
      headers,
      timeout: timeoutMs,
    };
    const req = isHttps
      ? https.request({ ...options, servername: FAKE_SNI, rejectUnauthorized: false }, onRes)
      : http.request(options, onRes);
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', (e) => resolve({ ok: false, error: causeText(e) }));
    req.end();
  });
}

export type TopicResult =
  | { ok: true; content: string; jsCount: number; ms: number }
  | { ok: false; error: string; ms: number };

/** 抓取并解码一个 topic 页面的全部正文 */
export async function fetchTopicContent(topicUrl: string): Promise<TopicResult> {
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  try {
    // ① 抓 HTML
    const html = await fetchText(topicUrl);
    // ② 按序提取 upload/script 的 JS 地址（保序去重）
    const jsUrls = [...new Set(
      [...html.matchAll(/https?:\/\/[^"'\s]+\/upload\/script\/[^"'\s]+?\.js/g)].map((m) => m[0]),
    )];
    if (!jsUrls.length) return { ok: false, error: '页面里没有内容脚本（结构可能已变化）', ms: ms() };

    // ③ 逐个下载 + 收集 strdecode 段并解码拼接（按页面内顺序）
    let content = '';
    for (const u of jsUrls) {
      const js = await fetchText(u);
      for (const m of js.matchAll(/strdecode\("([^"]+)"\)/g)) {
        try {
          const seg = Buffer.from(m[1], 'base64').toString('utf8');
          // 启发式：解码失败（非 UTF-8）时该段是二进制噪声，跳过
          if (!seg.includes('�')) content += seg;
        } catch { /* 忽略坏段 */ }
      }
    }
    if (!content.trim()) return { ok: false, error: '内容脚本解码后为空', ms: ms() };
    return { ok: true, content, jsCount: jsUrls.length, ms: ms() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), ms: ms() };
  }
}

/** 抓纯文本（非 JSON），按页面 charset 解码（兼容 gb2312/gbk/big5 站点，避免 UTF-8 乱码导致解析 0）。
 *  先走 Node fetch；失败（线上典型是真实 SNI 被 RESET → fetch failed / ECONNRESET）时，
 *  自动降级到 nativeGetText（伪 SNI + 真实 Host），保证 HTML 页在受限网络也能抓回来。 */
async function fetchText(url: string, timeoutMs = TIMEOUT_MS): Promise<string> {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error('URL 不合法'); }

  let res: Response;
  try {
    res = await fetch(u, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/javascript,*/*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const fb = await nativeGetText(u, timeoutMs);
    if (fb.ok) return fb.text;
    throw new Error(`${causeText(e)}；备用通道失败：${fb.error}`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  try {
    const buf = Buffer.from(await res.arrayBuffer());
    return decodeBody(res.headers.get('content-type'), buf);
  } catch (e) {
    const fb = await nativeGetText(u, timeoutMs);
    if (fb.ok) return fb.text;
    throw new Error(`${causeText(e)}；备用通道失败：${fb.error}`);
  }
}

/** 优先 Content-Type charset，其次 HTML meta charset，默认 utf-8 */
function decodeBody(ct: string | null, buf: Buffer): string {
  const meta = buf.toString('latin1').match(/charset=["']?([a-zA-Z0-9-]+)/i);
  const label = (ct?.match(/charset=([a-zA-Z0-9-]+)/i)?.[1] ?? meta?.[1] ?? 'utf-8').toLowerCase();
  try {
    return new TextDecoder(label).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

/** article 型站点（1588 等 /Article/ar_content/id/*.html）：正文直接在 HTML 里，无 base64 脚本，抓回整页交给解析器 */
export async function fetchArticleContent(url: string): Promise<TopicResult> {
  const t0 = Date.now();
  try {
    const content = await fetchText(url);
    if (!content.trim()) return { ok: false, error: '页面为空', ms: Date.now() - t0 };
    return { ok: true, content, jsCount: 0, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 };
  }
}

/** 通用 HTML 抓取：自动判断页面类型——有 upload/script 脚本则 base64 解码（topic 型），否则直接用纯 HTML（article 型）。
 *  适配各种非论坛网址（topic 页 / Article 页 / 根地址等），统一交给 parseTopicDraws 解析。 */
export async function fetchHtmlContent(url: string): Promise<TopicResult> {
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  try {
    const html = await fetchText(url);
    if (!html.trim()) return { ok: false, error: '页面为空', ms: ms() };
    const jsUrls = [...new Set(
      [...html.matchAll(/https?:\/\/[^"'\s]+\/upload\/script\/[^"'\s]+?\.js/g)].map((m) => m[0]),
    )];
    // 无内容脚本 → 纯 HTML 页面（article 型）。部分站点正文在 iframe 里（红牛网等），继续抓一层 iframe。
    if (!jsUrls.length) {
      let content = html;
      const iframes = [...new Set([...html.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]))];
      for (const src of iframes.slice(0, 8)) {
        try {
          const abs = new URL(src, url).toString();
          const inner = await fetchText(abs);
          if (inner.trim()) content += `
${inner}`;
        } catch { /* 忽略广告/失效 iframe */ }
      }
      return { ok: true, content, jsCount: 0, ms: ms() };
    }
    // 有脚本 → 解码拼接（topic 型）
    let content = '';
    for (const u of jsUrls) {
      const js = await fetchText(u);
      for (const m of js.matchAll(/strdecode\("([^"]+)"\)/g)) {
        try {
          const seg = Buffer.from(m[1], 'base64').toString('utf8');
          if (!seg.includes('�')) content += seg;
        } catch { /* 忽略坏段 */ }
      }
    }
    if (!content.trim()) return { ok: false, error: '内容脚本解码后为空', ms: ms() };
    return { ok: true, content, jsCount: jsUrls.length, ms: ms() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), ms: ms() };
  }
}

// 保留给未来 JSON 型接口扩展（当前未用）
export { getJson };
