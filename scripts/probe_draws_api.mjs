// 探针：开奖上游 kj.9bkj.com:1888 多种连接变体，找不被 RST 的方式（只读预览请求）。
import https from 'node:https';
import http from 'node:http';

const body = JSON.stringify({ g: 'am', y: 2026 });
const baseHeaders = {
  'Content-Type': 'application/json',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  Referer: 'https://9.48kk50.com:1888/',
  Connection: 'close',
  'Accept-Encoding': 'identity',
  'Content-Length': Buffer.byteLength(body),
};

function attempt(name, mod, opts) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const req = mod.request({ hostname: 'kj.9bkj.com', port: 1888, path: '/kj', method: 'POST', headers: baseHeaders, timeout: 15000, ...opts }, (res) => {
      let n = 0; const chunks = [];
      res.on('data', (c) => { n += c.length; chunks.push(c); });
      res.on('error', (e) => resolve(`${name}: resErr ${e.code ?? e.message} (${Date.now() - t0}ms)`));
      res.on('end', () => resolve(`${name}: HTTP ${res.statusCode} bytes=${n} (${Date.now() - t0}ms) head=${Buffer.concat(chunks).toString('utf8').slice(0, 60)}`));
    });
    req.on('timeout', () => { req.destroy(); resolve(`${name}: timeout15s`); });
    req.on('error', (e) => resolve(`${name}: ${e.code ?? e.message} (${Date.now() - t0}ms)`));
    req.end(body);
  });
}

const noRef = { ...baseHeaders }; delete noRef.Referer;
const variants = [
  ['https-no-referer', https, { headers: noRef }],
  ['http-plain', http, {}],
  ['http-ipv4', http, { family: 4 }],
];
for (const [name, mod, opts] of variants) {
  if (opts.headers) { /* headers merged below via request opts override */ }
  console.log(await attempt(name, mod, opts));
}