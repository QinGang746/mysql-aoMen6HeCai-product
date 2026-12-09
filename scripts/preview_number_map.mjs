// 用临时超管会话 + 无头 Chrome 截图检查 /insights 页面（不写业务数据，结束后清理会话）
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mysql from 'mysql2/promise';

const root = path.resolve(import.meta.dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}
const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4',
});
const q = async (sql, p = []) => (await conn.query(sql, p))[0];
const token = crypto.randomBytes(32).toString('base64url');
const hash = crypto.createHash('sha256').update(token).digest('hex');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lottery-number-map-'));
const port = 9334;
let chrome;
let send;
let ws;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function jsonUrl(pathname) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}${pathname}`);
      if (r.ok) return await r.json();
    } catch { /* starting */ }
    await sleep(250);
  }
  throw new Error('Chrome DevTools 未启动');
}

try {
  const [admin] = await q(`SELECT id, username FROM conf_user_account
    WHERE role='super_admin' AND status=1 AND deleted_at IS NULL ORDER BY id LIMIT 1`);
  if (!admin) throw new Error('没有可用的超级管理员账号');
  await q(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, last_seen_at, expires_at)
     VALUES (?, ?, '127.0.0.1', 'claude-insights-preview', 'desktop', NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
    [admin.id, hash],
  );
  console.log('test user:', admin.username);

  chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${tempDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--window-size=1440,1100', 'about:blank',
  ], { stdio: 'ignore' });

  const list = await jsonUrl('/json/list');
  const page = list.find((x) => x.type === 'page');
  if (!page) throw new Error('没有页面 target');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(m.error.message)); else res(m.result);
    }
  });
  const sendCdp = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  send = sendCdp;

  await send('Network.enable');
  await send('Page.enable');
  await send('Network.setCookie', {
    name: 'lottery_session', value: token, url: 'http://127.0.0.1:3000/',
    path: '/', httpOnly: true, sameSite: 'Lax',
  });
  
  await send('Page.navigate', { url: 'http://127.0.0.1:3000/config/number-map' });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const t = await send('Runtime.evaluate', { expression: `document.body.innerText`, returnByValue: true });
    const body = String(t.result?.value ?? '');
    if (body.includes('1–49 号码对照')) { ready = true; break; }
  }
  const text = await send('Runtime.evaluate', { expression: `document.body.innerText.slice(0, 5000)`, returnByValue: true });
  console.log('ready:', ready);
  console.log('--- config body ---');
  console.log(text.result?.value ?? '');
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(root, 'scripts', 'number-map-preview2.png'), Buffer.from(shot.data, 'base64'));
  console.log('screenshot:', path.join(root, 'scripts', 'number-map-preview2.png'));
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  if (chrome) chrome.kill();
  await q(`DELETE FROM conf_user_session WHERE token_hash = ?`, [hash]);
  await conn.end();
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
}
