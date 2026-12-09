// 端到端验证重点关注接口（临时插入一个超管会话，验证后删除）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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

async function api(pathname, cookie, init = {}) {
  const r = await fetch(`http://127.0.0.1:3000${pathname}`, {
    ...init,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(init.headers ?? {}) },
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: r.status, json, text };
}

try {
  const [admin] = await q(`SELECT id, username FROM conf_user_account
    WHERE role='super_admin' AND status=1 AND deleted_at IS NULL ORDER BY id LIMIT 1`);
  if (!admin) throw new Error('没有可用的超级管理员账号');
  await q(
    `INSERT INTO conf_user_session (user_id, token_hash, ip, user_agent, device_type, last_seen_at, expires_at)
     VALUES (?, ?, '127.0.0.1', 'claude-insights-verify', 'desktop', NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
    [admin.id, hash],
  );
  const cookie = `lottery_session=${token}`;
  console.log('test user:', admin.username, 'id=', admin.id);

  const me = await api('/api/auth/me', cookie);
  console.log('/api/auth/me:', me.status, 'insights perms:', (me.json?.permissions ?? []).filter((x) => x.includes('insights')));

  const ins = await api('/api/insights', cookie);
  console.log('/api/insights:', ins.status, ins.json?.error ?? '');
  const d = ins.json ?? {};
  console.log('latest=', d.latest, 'issue=', d.issue, 'draws=', d.drawCount,
    'omissions=', d.omissions?.length, 'streaks=', d.streaks?.length, 'summary=', d.summary);
  console.log('mapping=', d.lunarYear, d.mapZodiac,
    'horse=', (d.numberMap ?? []).filter((x) => x.zodiac === d.mapZodiac).map((x) => `${x.label}${x.color}`).join(','),
    'n41=', (d.numberMap ?? []).find((x) => x.number === 41));
  console.log('zodiac 兔=', (d.omissions ?? []).find((x) => x.category === 'zodiac' && x.value === '兔')?.relatedNumbers,
    '号码41=', (d.omissions ?? []).find((x) => x.category === 'number' && x.value === '41')?.relation);
  console.log('top omissions:', (d.omissions ?? []).filter((x) => x.status !== 'none').slice(0, 5)
    .map((x) => `${x.categoryLabel}${x.displayValue}:${x.current}(avg ${x.average}, max ${x.max}, ${x.percentile}%, ${x.level})`));
  console.log('top streaks:', (d.streaks ?? []).filter((x) => x.status !== 'none').slice(0, 5)
    .map((x) => `${x.platform}/${x.channel}:${x.currentHit ? '中' : '断'}${x.current}(avgH ${x.averageHit?.toFixed?.(1)}, maxH ${x.maxHit}, maxM ${x.maxMiss}, ${x.level})`));
  console.log('bestHit:', d.bestHit?.platform, d.bestHit?.channel, d.bestHit?.maxHit, 'bestMiss:', d.bestMiss?.platform, d.bestMiss?.channel, d.bestMiss?.maxMiss);

  const rules = await api('/api/insights/rules', cookie);
  console.log('/api/insights/rules:', rules.status, 'rules=', rules.json?.rules?.length);

  const sameRules = (rules.json?.rules ?? []).map((r) => ({
    key: r.rule_key, threshold: Number(r.threshold), enabled: Number(r.enabled) === 1,
  }));
  const put = await api('/api/insights/rules', cookie, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: sameRules }),
  });
  console.log('PUT /api/insights/rules (same values):', put.status, 'rules=', put.json?.rules?.length);

  const page = await api('/insights', cookie);
  console.log('/insights page:', page.status, page.text.slice(0, 80).replace(/\n/g, ' '));

  const anon = await api('/api/insights', '');
  console.log('anon /api/insights:', anon.status, anon.json?.code);
} finally {
  await q(`DELETE FROM conf_user_session WHERE token_hash = ?`, [hash]);
  const [left] = await q(`SELECT COUNT(*) n FROM conf_user_session WHERE token_hash = ?`, [hash]);
  console.log('cleanup session rows:', Number(left.n));
  await conn.end();
}
