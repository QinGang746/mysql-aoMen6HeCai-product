// topic 型站点页面采集（123开奖 等）：/topic/{id}.html
// 页面结构：正文不在 HTML 里，而是引用若干 <script src=".../upload/script/**.js">，
// 每个 JS 内是 document.writeln(utf8to16(strdecode("..."))) 的 base64 段（已实测：解码即 UTF-8 明文）。
// 采集链路：HTML → 按序提取 script JS 列表 → 下载 → 收集 strdecode 段 → base64 解码拼接 → 交给解析器。
// 与论坛型（forum_api，17图库）不同：一个页面含该栏目全部历史期（如 326~229 期逐段），一次抓全。
import { getJson } from './http';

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

/** 抓纯文本（非 JSON），按页面 charset 解码（兼容 gb2312/gbk/big5 站点，避免 UTF-8 乱码导致解析 0） */
async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'text/html,application/xhtml+xml,application/javascript,*/*',
    },
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return decodeBody(res.headers.get('content-type'), buf);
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
