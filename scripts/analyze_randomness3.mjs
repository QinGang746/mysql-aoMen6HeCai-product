// 随机性审计 v3：判定 v2 唯一存活发现（B2 平台超额延续性 r=0.37）是
// 「真实可交易信号」还是「结构性偏差（口径/解析/杀肖混记）」。
// 方法：
//  1) 按平台检查超额是否被"杀肖口径反转"解释；
//  2) 检查超额平台的记录内容特征（生肖数异常、类型混记）；
//  3) 直接做**可交易的 walk-forward**：每期只用 t 之前的已结算数据挑选「历史超额最高的 N 个平台」，
//     按它们的推荐下注，实测命中 vs 精确期望；并与随机选平台对照。
//  4) 分段稳定性（三分段），看超额是否持续。
// 用法：node scripts/analyze_randomness3.mjs
import mysql from 'mysql2/promise';
import fs from 'fs';

const conn = await mysql.createConnection({
  host: '127.0.0.1', port: 3306, user: 'root', password: 'Ab123456',
  database: 'lottery', dateStrings: true,
});
const q = async (sql, args) => (await conn.query(sql, args))[0];

function lgamma(x) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += g[j] / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}
function gammaincP(a, x) {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let sum = 1 / a, del = sum, ap = a;
    for (let n = 0; n < 300; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-15) break; }
    return sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  let b = x + 1 - a, c = 1e30, d = 1 / b, h = d;
  for (let i = 1; i <= 300; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c; if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}
const chi2P = (s, df) => 1 - gammaincP(df / 2, s / 2);
const ZODIAC = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];

// ---------- 数据 ----------
const draws = await q(
  `SELECT draw_date, draw_year, issue_number, lunar_year, special_number, special_zodiac
     FROM draw_history WHERE status = 1 ORDER BY draw_date, id`);
const numMap = await q(`SELECT lunar_year, num, zodiac FROM conf_number_map`);
const yearZodiacCount = new Map();
for (const r of numMap) {
  if (!yearZodiacCount.has(r.lunar_year)) yearZodiacCount.set(r.lunar_year, new Map());
  const m = yearZodiacCount.get(r.lunar_year);
  m.set(r.zodiac, (m.get(r.zodiac) ?? 0) + 1);
}
const preds = await q(
  `SELECT p.draw_date, p.draw_year, p.issue_number, d.lunar_year, p.platform_id, p.platform_name,
          p.channel_name, p.predict_type, p.prediction_content, p.hit_result
     FROM prediction_record p
     JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
    WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中')
      AND p.prediction_content NOT IN ('不确定','不明确')
      AND p.predict_type IN ('9肖','8肖','7肖','6肖','4肖','2肖')`);

const expFollow = (content, lunarYear) => {
  const m = yearZodiacCount.get(lunarYear);
  if (!m) return null;
  const zs = [...new Set([...String(content)].filter(ch => ZODIAC.includes(ch)))];
  if (!zs.length) return null;
  return zs.reduce((s, z) => s + (m.get(z) ?? 0) / 49, 0);
};

const rows = [];
for (const p of preds) {
  const pFollow = expFollow(p.prediction_content, p.lunar_year);
  if (pFollow == null) continue;
  const isKill = p.predict_type === '2肖';
  const pExp = isKill ? 1 - pFollow : pFollow;
  rows.push({ ...p, pFollow, pExp, isKill, hit: p.hit_result === '命中' ? 1 : 0 });
}
console.log(`usable rows=${rows.length}, platforms=${new Set(rows.map(r => r.platform_id)).size}`);

// ---------- 1) 每个平台的超额，及「反转口径」能否解释 ----------
const byPlat = new Map();
for (const r of rows) {
  if (!byPlat.has(r.platform_id)) byPlat.set(r.platform_id, []);
  byPlat.get(r.platform_id).push(r);
}
const platStats = [];
for (const [pid, arr] of byPlat) {
  if (arr.length < 150) continue;
  const obs = arr.reduce((s, r) => s + r.hit, 0);
  const exp = arr.reduce((s, r) => s + r.pExp, 0);
  // 反转口径：把命中定义反过来（杀肖口径）
  const expRev = arr.reduce((s, r) => s + (1 - r.pFollow), 0);
  const obsRev = arr.reduce((s, r) => s + (1 - r.hit), 0);
  // 内容中生肖数分布
  const lens = {};
  for (const r of arr) {
    const n = new Set([...String(r.prediction_content)].filter(ch => ZODIAC.includes(ch))).size;
    lens[n] = (lens[n] ?? 0) + 1;
  }
  const lensTotal = arr.length;
  const modalLen = Object.entries(lens).sort((a, b) => b[1] - a[1])[0];
  platStats.push({
    pid, name: arr[0].platform_name, n: arr.length,
    obs, exp, excess: obs - exp,
    // 若反转口径后"超额"接近 0，说明该平台其实是杀肖口径
    excessIfKill: obsRev - expRev,
    types: [...new Set(arr.map(r => r.predict_type))].join('/'),
    modalZodiacCount: modalLen?.[0], modalShare: modalLen ? (modalLen[1] / lensTotal) : null,
    lens,
  });
}
platStats.sort((a, b) => b.excess - a.excess);
console.log('\n=== Top 12 platforms by excess ===');
for (const p of platStats.slice(0, 12)) {
  console.log(`${p.name.padEnd(10)} n=${String(p.n).padStart(5)} types=${p.types.padEnd(18)} obsExp=${p.excess.toFixed(1).padStart(6)} killModeExcess=${p.excessIfKill.toFixed(1).padStart(6)} modalZod=${p.modalZodiacCount}(${(p.modalShare * 100).toFixed(0)}%)`);
}
console.log('\n=== Bottom 6 platforms by excess ===');
for (const p of platStats.slice(-6)) {
  console.log(`${p.name.padEnd(10)} n=${String(p.n).padStart(5)} types=${p.types.padEnd(18)} obsExp=${p.excess.toFixed(1).padStart(6)} killModeExcess=${p.excessIfKill.toFixed(1).padStart(6)}`);
}

// 反转口径解释度：超额为正且 killModeExcess 接近 0 的平台占比
const posExcess = platStats.filter(p => p.excess > 10);
const explainedByKill = posExcess.filter(p => Math.abs(p.excessIfKill) < Math.abs(p.excess) * 0.35);
console.log(`\n正超额平台(>10)=${posExcess.length}，其中「反转口径基本解释掉」=${explainedByKill.length}`);
console.log('这些平台:', explainedByKill.slice(0, 10).map(p => `${p.name}(${p.excess.toFixed(0)}→${p.excessIfKill.toFixed(0)})`).join(' '));

// ---------- 2) 三分段稳定性：真实技能应各段均正 ----------
console.log('\n=== 三分段超额（真实技能应各段同号）===');
const byDrawKeys = [...new Set(rows.map(r => `${r.draw_date}|${r.issue_number}`))].sort();
const cut1 = Math.floor(byDrawKeys.length / 3), cut2 = Math.floor(byDrawKeys.length * 2 / 3);
const segOf = (r) => {
  const k = `${r.draw_date}|${r.issue_number}`;
  const i = byDrawKeys.indexOf(k);
  return i < cut1 ? 0 : i < cut2 ? 1 : 2;
};
// 取正超额 top15 平台，看三段
const top15 = platStats.filter(p => p.excess > 10).slice(0, 15);
for (const p of top15) {
  const arr = rows.filter(r => r.platform_id === p.pid);
  const segs = [0, 1, 2].map(s => {
    const a = arr.filter(r => segOf(r) === s);
    const obs = a.reduce((x, r) => x + r.hit, 0);
    const exp = a.reduce((x, r) => x + r.pExp, 0);
    return { n: a.length, excess: obs - exp };
  });
  const pos = segs.filter(s => s.excess > 0).length;
  console.log(`${p.name.padEnd(10)} segs: ${segs.map(s => `${s.excess.toFixed(0)}/n${s.n}`).join(' | ')}  正段数=${pos}/3`);
}

// ---------- 3) 可交易 walk-forward：选历史超额最高平台下注 ----------
console.log('\n=== Walk-forward: 每期用「此前已结算」数据挑 top-N 平台下注 ===');
const drawList = byDrawKeys;
const rowsByDraw = new Map();
for (const r of rows) {
  const k = `${r.draw_date}|${r.issue_number}`;
  if (!rowsByDraw.has(k)) rowsByDraw.set(k, []);
  rowsByDraw.get(k).push(r);
}
for (const N of [5, 10, 20]) {
  // 历史超额（累计）
  const histExcess = new Map(); // pid -> {obs, exp}
  let totObs = 0, totExp = 0, periods = 0, periodsWithBet = 0;
  const perPeriod = [];
  for (const k of drawList) {
    const cur = rowsByDraw.get(k) ?? [];
    // 选：历史超额最高（至少 100 条历史）的 N 个平台
    const cand = [...histExcess.entries()]
      .filter(([, v]) => v.obs + v.exp >= 100)
      .map(([pid, v]) => ({ pid, excess: v.obs - v.exp, rate: (v.obs - v.exp) / Math.max(1, v.exp) }))
      .sort((a, b) => b.excess - a.excess)
      .slice(0, N);
    const selected = new Set(cand.map(c => c.pid));
    let o = 0, e = 0, nn = 0;
    for (const r of cur) {
      if (!selected.has(r.platform_id)) continue;
      o += r.hit; e += r.pExp; nn++;
    }
    if (nn > 0) { totObs += o; totExp += e; periodsWithBet++; perPeriod.push(o - e); }
    periods++;
    // 更新历史（用当期真实结算）
    for (const r of cur) {
      if (!histExcess.has(r.platform_id)) histExcess.set(r.platform_id, { obs: 0, exp: 0 });
      const h = histExcess.get(r.platform_id);
      h.obs += r.hit; h.exp += r.pExp;
    }
  }
  // 净超额是否显著：用逐期超额的和做 bootstrap（按期重采样）
  const B = 4000; let ge = 0;
  const total = totObs - totExp;
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let i = 0; i < perPeriod.length; i++) s += perPeriod[Math.floor(Math.random() * perPeriod.length)];
    if (s >= total) ge++;
  }
  console.log(`topN=${String(N).padStart(2)}: 下注记录=${String(totObs + 0).padStart(5)} obs=${(totObs / Math.max(1, totObs + totExp) * 100).toFixed(2)}% exp=${(totExp / Math.max(1, totObs + totExp) * 100).toFixed(2)}% 净超额=${total.toFixed(0)} p_boot=${((ge + 1) / (B + 1)).toFixed(4)} 期数=${periodsWithBet}`);
}

// 对照：随机选 N 个平台（同样历史门槛）
console.log('\n=== 对照：随机选平台 ===');
for (const N of [5, 10, 20]) {
  const histExcess = new Map();
  let totObs = 0, totExp = 0;
  for (const k of drawList) {
    const cur = rowsByDraw.get(k) ?? [];
    const elig = [...histExcess.entries()].filter(([, v]) => v.obs + v.exp >= 100).map(([pid]) => pid);
    let selected = new Set();
    if (elig.length > N) {
      const shuffled = [...elig].sort(() => Math.random() - 0.5);
      selected = new Set(shuffled.slice(0, N));
    }
    for (const r of cur) {
      if (!selected.has(r.platform_id)) continue;
      totObs += r.hit; totExp += r.pExp;
    }
    for (const r of cur) {
      if (!histExcess.has(r.platform_id)) histExcess.set(r.platform_id, { obs: 0, exp: 0 });
      const h = histExcess.get(r.platform_id);
      h.obs += r.hit; h.exp += r.pExp;
    }
  }
  console.log(`randN=${String(N).padStart(2)}: obs=${(totObs / Math.max(1, totObs + totExp) * 100).toFixed(2)}% exp=${(totExp / Math.max(1, totObs + totExp) * 100).toFixed(2)}% 净超额=${(totObs - totExp).toFixed(0)}`);
}

await conn.end();
