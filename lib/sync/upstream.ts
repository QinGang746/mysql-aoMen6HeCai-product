import https from 'node:https';

// 向上游 POST JSON。返回 { status, body(字符串), ms }，不抛异常（由调用方决定如何展示）。
export function postJson(baseUrl: string, path: string, body: unknown, timeoutMs = 60_000) {
  const u = new URL(baseUrl);
  const payload = JSON.stringify(body);
  const t0 = Date.now();
  return new Promise<{ status: number; body: string; ms: number }>((resolve, reject) => {
    const req = https.request({
      hostname: u.hostname,
      port: u.port || 443,
      path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      timeout: timeoutMs,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode ?? 0,
        body: Buffer.concat(chunks).toString('utf8'),
        ms: Date.now() - t0,
      }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error(`连接超时（${timeoutMs / 1000} 秒）`)));
    req.on('error', reject);
    req.end(payload);
  });
}

// 拉取最近 N 期（页面同样的 /kj 接口，s 参数为期数）
export async function fetchRecent(baseUrl: string, game: string, count: number) {
  const r = await postJson(baseUrl, '/kj', { g: game, s: count });
  if (r.status !== 200) throw new Error(`上游返回 HTTP ${r.status}`);
  let parsed: any;
  try { parsed = JSON.parse(r.body); } catch { throw new Error('上游返回的不是合法 JSON'); }
  if (!Array.isArray(parsed?.data)) throw new Error('上游返回格式无法识别（没有 data 数组）');
  return { records: parsed.data as any[], ms: r.ms };
}
