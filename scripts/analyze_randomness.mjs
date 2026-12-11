// 随机性审计 v1：用真实开奖 + 预测数据检验「是否存在可利用的预测信号」。
// 纯 Node 实现（无外部依赖）。所有检验给出统计量、p 值，并做多重比较校正。
// 用法：node scripts/analyze_randomness.mjs
import mysql from 'mysql2/promise';
import fs from 'fs';

const conn = await mysql.createConnection({
  host: '127.0.0.1', port: 3306, user: 'root', password: 'Ab123456',
  database: 'lottery', dateStrings: true,
});
const q = async (sql, args) => (await conn.query(sql, args))[0];

// ---------- 统计工具 ----------
// 正则化不完全伽马（Numerical Recipes），用于卡方/伽马分布的 p 值
function gammaincP(a, x) {
  if (x < 0 || a <= 0) return NaN;
  if (x === 0) return 0;
  if (x < a + 1) {
    let sum = 1 / a, del = sum, ap = a;
    for (let n = 0; n < 200; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-14) break; }
    return sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  // 连分式求 Q，再 1-Q
  let b = x + 1 - a, c = 1e30, d = 1 / b, h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c; if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}
function lgamma(x) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += g[j] / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}
function chi2Df(k) { return gammaincP(k / 2, x => 0) ; }
function chi2P(stat, df) { return 1 - gammaincP(df / 2, stat / 2); }
// 二项检验（正态近似，足够 n 大；返回单侧 z 和双侧 p）
function binomZ(k, n, p) {
  if (!n) return { z: NaN, p: NaN, rate: NaN };
  const rate = k / n;
  const se = Math.sqrt(p * (1 - p) / n);
  const z = se ? (rate - p) / se : NaN;
  const pv = 2 * (1 - normCdf(Math.abs(z)));
  return { z, p: pv, rate, expected: p };
}
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
function mean(a) { return a.reduce((x, y) => x + y, 0) / a.length; }
function sd(a) { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); }
function pearson(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}
// 正态近似下相关系数 p 值
function corrP(r, n) {
  if (!Number.isFinite(r) || n < 3) return NaN;
  const z = 0.5 * Math.log((1 + r) / (1 - r)) * Math.sqrt(n - 3);
  return 2 * (1 - normCdf(Math.abs(z)));
}
// Benjamini-Hochberg FDR
function bh(pvals, alpha = 0.05) {
  const items = pvals.map((p, i) => ({ p, i })).filter(x => Number.isFinite(x.p)).sort((a, b) => a.p - b.p);
  const m = items.length;
  let cutoff = -1;
  for (let k = m; k >= 1; k--) {
    if (items[k - 1].p <= (k / m) * alpha) { cutoff = k; break; }
  }
  return { m, pass: cutoff, rejected: items.slice(0, Math.max(0, cutoff)).map(x => x.i), minP: items[0]?.p, bonferroni: alpha / m };
}

// ---------- 数据装载 ----------
const draws = await q(
  `SELECT draw_date, draw_year, issue_number, lunar_year, numbers, special_number,
          special_zodiac, special_color, special_wuxing, week_day
     FROM draw_history WHERE status = 1 ORDER BY draw_date, id`);
// 号码→生肖 映射（按农历年，来自 conf_number_map，权威口径）
const numMapRows = await q(`SELECT lunar_year, num, zodiac, color, wuxing FROM conf_number_map`);
const mapByYear = new Map();
for (const r of numMapRows) {
  if (!mapByYear.has(r.lunar_year)) mapByYear.set(r.lunar_year, []);
  mapByYear.get(r.lunar_year).push(r);
}
const ZODIAC = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];
const COLORS = ['红', '蓝', '绿'];

const tests = [];   // { name, stat, df, p, note }

// ================= A. 边际均匀性（特码） =================
const specials = draws.map(d => Number(d.special_number));
const N = specials.length;

// A1 号码 1-49
{
  const cnt = new Array(50).fill(0);
  specials.forEach(n => cnt[n]++);
  let chi = 0;
  const exp = N / 49;
  for (let i = 1; i <= 49; i++) chi += (cnt[i] - exp) ** 2 / exp;
  tests.push({ name: 'A1 special number (1-49) uniformity', stat: chi, df: 48, p: chi2P(chi, 48), note: `n=${N}` });
}

// A2 生肖（按当年号码集合精确基线）
{
  const cnt = Object.fromEntries(ZODIAC.map(z => [z, 0]));
  let expCnt = Object.fromEntries(ZODIAC.map(z => [z, 0]));
  for (const d of draws) {
    cnt[d.special_zodiac] = (cnt[d.special_zodiac] ?? 0) + 1;
    const yearNums = mapByYear.get(d.lunar_year) ?? [];
    for (const z of ZODIAC) expCnt[z] += yearNums.filter(x => x.zodiac === z).length / 49;
  }
  let chi = 0;
  for (const z of ZODIAC) chi += (cnt[z] - expCnt[z]) ** 2 / expCnt[z];
  tests.push({
    name: 'A2 special zodiac (exact year-weighted baseline)', stat: chi, df: 11, p: chi2P(chi, 11),
    note: `n=${N}; ` + ZODIAC.map(z => `${z}:${cnt[z]}/${expCnt[z].toFixed(1)}`).join(' '),
  });
}

// A3 波色（按当年号码集合精确基线）
{
  const cnt = Object.fromEntries(COLORS.map(c => [c, 0]));
  const expCnt = Object.fromEntries(COLORS.map(c => [c, 0]));
  for (const d of draws) {
    cnt[d.special_color] = (cnt[d.special_color] ?? 0) + 1;
    const yearNums = mapByYear.get(d.lunar_year) ?? [];
    for (const c of COLORS) expCnt[c] += yearNums.filter(x => x.color === c).length / 49;
  }
  let chi = 0;
  for (const c of COLORS) chi += (cnt[c] - expCnt[c]) ** 2 / expCnt[c];
  tests.push({
    name: 'A3 special color', stat: chi, df: 2, p: chi2P(chi, 2),
    note: COLORS.map(c => `${c}:${cnt[c]}/${expCnt[c].toFixed(1)}`).join(' '),
  });
}

// A4 大小 / 单双 / 五行 / 头尾
{
  const groups = {
    'A4a size(1-24 small)': { keys: ['小', '大'], get: d => (Number(d.special_number) <= 24 ? '小' : '大'), p: { '小': 24 / 49, '大': 25 / 49 } },
    'A4b parity': { keys: ['单', '双'], get: d => (Number(d.special_number) % 2 ? '单' : '双'), p: { '单': 25 / 49, '双': 24 / 49 } },
    'A4c wuxing': { keys: ['金', '木', '水', '火', '土'], get: d => d.special_wuxing, p: null },
    'A4d head(十位)': { keys: ['0', '1', '2', '3', '4'], get: d => String(Math.floor(Number(d.special_number) / 10)), p: null },
    'A4e tail(个位)': { keys: [...'0123456789'], get: d => String(Number(d.special_number) % 10), p: null },
  };
  for (const [name, g] of Object.entries(groups)) {
    const cnt = Object.fromEntries(g.keys.map(k => [k, 0]));
    for (const d of draws) cnt[g.get(d)] = (cnt[g.get(d)] ?? 0) + 1;
    let expCnt;
    if (g.p) expCnt = Object.fromEntries(g.keys.map(k => [k, g.p[k] * N]));
    else {
      // 用 conf_number_map 精确算期望
      expCnt = Object.fromEntries(g.keys.map(k => [k, 0]));
      for (const d of draws) {
        const yearNums = mapByYear.get(d.lunar_year) ?? [];
        for (const r of yearNums) {
          let k;
          if (name.includes('wuxing')) k = r.wuxing;
          else if (name.includes('head')) k = String(Math.floor(Number(r.num) / 10));
          else k = String(Number(r.num) % 10);
          expCnt[k] += 1 / 49;
        }
      }
    }
    let chi = 0;
    for (const k of g.keys) if (expCnt[k] > 0) chi += (cnt[k] - expCnt[k]) ** 2 / expCnt[k];
    tests.push({
      name, stat: chi, df: g.keys.length - 1, p: chi2P(chi, g.keys.length - 1),
      note: g.keys.map(k => `${k}:${cnt[k]}/${expCnt[k].toFixed(1)}`).join(' '),
    });
  }
}

// ================= B. 记忆性 / 独立性 =================
// B1 遗漏（gap）分布是否接近几何分布 = 无记忆性
{
  const gaps = [];
  const lastSeen = new Map();
  draws.forEach((d, i) => {
    const n = Number(d.special_number);
    if (lastSeen.has(n)) gaps.push(i - lastSeen.get(n) - 1);
    lastSeen.set(n, i);
  });
  const p = 1 / 49;
  const maxGap = 12;
  const obs = new Array(maxGap + 1).fill(0); // 0..maxGap, 最后桶=>=maxGap+1
  for (const g of gaps) obs[Math.min(g, maxGap)]++;
  const tot = gaps.length;
  // 期望：P(gap=k) = (1-p)^k * p ；尾桶 = (1-p)^maxGap
  const exp = [];
  for (let k = 0; k < maxGap; k++) exp.push(tot * (1 - p) ** k * p);
  exp.push(tot * (1 - p) ** maxGap);
  let chi = 0;
  for (let k = 0; k <= maxGap; k++) if (exp[k] > 0) chi += (obs[k] - exp[k]) ** 2 / exp[k];
  tests.push({
    name: 'B1 gap distribution vs geometric (memorylessness)', stat: chi, df: maxGap, p: chi2P(chi, maxGap),
    note: `gaps=${tot}, meanGap=${mean(gaps).toFixed(2)} (geom mean=48)`,
  });
}

// B2 特码与上期特码无关？（独立性：滞后 1 的自相关）
{
  const xs = specials.slice(0, -1), ys = specials.slice(1);
  const r = pearson(xs, ys);
  tests.push({ name: 'B2 special number lag-1 autocorrelation', stat: r, df: null, p: corrP(r, xs.length), note: `r=${r.toFixed(4)}, n=${xs.length}` });
  // 滞后 2..5
  for (const lag of [2, 3, 4, 5]) {
    const a = specials.slice(0, -lag), b = specials.slice(lag);
    const rr = pearson(a, b);
    tests.push({ name: `B2 special number lag-${lag} autocorrelation`, stat: rr, df: null, p: corrP(rr, a.length), note: `r=${rr.toFixed(4)}` });
  }
}

// B3 重号（本期特码 = 上期任一号码）期望 vs 实测
{
  let hits = 0, tot = 0;
  for (let i = 1; i < draws.length; i++) {
    const prev = new Set((draws[i - 1].numbers ?? []).map(Number));
    tot++;
    if (prev.has(Number(draws[i].special_number))) hits++;
  }
  const p = 7 / 49;
  const t = binomZ(hits, tot, p);
  tests.push({ name: 'B3 special repeats previous draw number', stat: t.z, df: null, p: t.p, note: `obs=${hits}/${tot}=${(t.rate * 100).toFixed(1)}% exp=${(p * 100).toFixed(1)}%` });
}

// B4 相邻号（特码 = 上期某号码 ±1）
{
  let hits = 0, tot = 0;
  for (let i = 1; i < draws.length; i++) {
    const s = new Set();
    for (const n of (draws[i - 1].numbers ?? []).map(Number)) { if (n > 1) s.add(n - 1); if (n < 49) s.add(n + 1); }
    tot++;
    if (s.has(Number(draws[i].special_number))) hits++;
  }
  const p = 12 / 49; // 近似期望（去重后约 12 个不同邻号）
  const t = binomZ(hits, tot, p);
  tests.push({ name: 'B4 special is neighbor of previous number', stat: t.z, df: null, p: t.p, note: `obs=${hits}/${tot}=${(t.rate * 100).toFixed(1)}% exp≈${(p * 100).toFixed(1)}%` });
}

// B5 星期效应：星期几 × 大小/单双/波色 独立性
{
  const byWeek = new Map();
  for (const d of draws) {
    const w = Number(d.week_day);
    if (!byWeek.has(w)) byWeek.set(w, { n: 0, big: 0, odd: 0, colors: { 红: 0, 蓝: 0, 绿: 0 } });
    const g = byWeek.get(w);
    g.n++;
    if (Number(d.special_number) > 24) g.big++;
    if (Number(d.special_number) % 2) g.odd++;
    g.colors[d.special_color] = (g.colors[d.special_color] ?? 0) + 1;
  }
  const weeks = [...byWeek.keys()].sort((a, b) => a - b);
  // 卡方独立性：星期 × 大小
  let chi = 0;
  const totBig = weeks.reduce((s, w) => s + byWeek.get(w).big, 0);
  const totN = weeks.reduce((s, w) => s + byWeek.get(w).n, 0);
  for (const w of weeks) {
    const g = byWeek.get(w);
    const eBig = g.n * totBig / totN, eSmall = g.n - eBig;
    chi += (g.big - eBig) ** 2 / eBig + ((g.n - g.big) - eSmall) ** 2 / eSmall;
  }
  tests.push({ name: 'B5a weekday x size independence', stat: chi, df: weeks.length - 1, p: chi2P(chi, weeks.length - 1), note: `weeks=${weeks.join(',')}` });
  // 星期 × 波色
  let chi2 = 0;
  const totC = { 红: 0, 蓝: 0, 绿: 0 };
  for (const w of weeks) for (const c of COLORS) totC[c] += byWeek.get(w).colors[c] ?? 0;
  for (const w of weeks) {
    const g = byWeek.get(w);
    for (const c of COLORS) {
      const e = g.n * totC[c] / totN;
      if (e > 0) chi2 += ((g.colors[c] ?? 0) - e) ** 2 / e;
    }
  }
  tests.push({ name: 'B5b weekday x color independence', stat: chi2, df: (weeks.length - 1) * 2, p: chi2P(chi2, (weeks.length - 1) * 2), note: '' });
}

// B6 连中/连断是否真的"过热"：特码同属性的连续段长分布 vs 几何
{
  const attrs = {
    'B6a size streak': d => (Number(d.special_number) > 24 ? '大' : '小'),
    'B6b parity streak': d => (Number(d.special_number) % 2 ? '单' : '双'),
    'B6c color streak': d => d.special_color,
  };
  for (const [name, f] of Object.entries(attrs)) {
    const seq = draws.map(f);
    const runs = [];
    let cur = 1;
    for (let i = 1; i < seq.length; i++) { if (seq[i] === seq[i - 1]) cur++; else { runs.push(cur); cur = 1; } }
    runs.push(cur);
    // 游程数检验（Wald–Wolfowitz）
    const n1 = seq.filter(x => x === seq[0]).length; // 近似：该属性的第一个值
    const n2 = seq.length - n1;
    const R = runs.length;
    const mu = 2 * n1 * n2 / (n1 + n2) + 1;
    const varR = (2 * n1 * n2 * (2 * n1 * n2 - n1 - n2)) / ((n1 + n2) ** 2 * (n1 + n2 - 1));
    const z = (R - mu) / Math.sqrt(varR);
    tests.push({ name: `${name} (runs test)`, stat: z, df: null, p: 2 * (1 - normCdf(Math.abs(z))), note: `runs=${R}, E[runs]=${mu.toFixed(1)}, maxRun=${Math.max(...runs)}` });
  }
}

// B7 和值：7 个数之和的分布 vs 理论（均匀抽样 49 选 7 无放回）
{
  const sums = draws.map(d => (d.numbers ?? []).reduce((s, x) => s + Number(x), 0));
  const mu = 7 * 25;
  // 无放回方差 = n * (N^2-1)/12 * (N-n)/(N-1) / ... 用标准公式：Var = n*(N+1)*(N-n)/12
  const varSum = 7 * 50 * 42 / 12;
  const t = (mean(sums) - mu) / Math.sqrt(varSum / sums.length);
  tests.push({ name: 'B7 sum of 7 numbers (mean test)', stat: t, df: null, p: 2 * (1 - normCdf(Math.abs(t))), note: `mean=${mean(sums).toFixed(2)} vs 175, sd=${sd(sums).toFixed(2)}` });
}

// ================= C. 预测源（平台）是否有效 =================
const preds = await q(
  `SELECT draw_date, issue_number, platform_id, platform_name, channel_name, predict_type,
          prediction_content, hit_result
     FROM prediction_record
    WHERE deleted_at IS NULL AND hit_result IN ('命中','未命中')
      AND prediction_content NOT IN ('不确定','不明确')
      AND predict_type IN ('9肖','8肖','7肖','6肖','4肖','2肖')`);

// C1 9肖 共识 Top-K 置换检验
{
  const zRows = preds.filter(p => p.predict_type === '9肖');
  const drawMap = new Map(draws.map(d => [`${d.draw_date}|${String(d.issue_number).padStart(3, '0')}`, d]));
  const byDraw = new Map();
  for (const r of zRows) {
    const k = `${r.draw_date}|${String(r.issue_number).padStart(3, '0')}`;
    if (!drawMap.has(k)) continue;
    if (!byDraw.has(k)) byDraw.set(k, new Map());
    const m = byDraw.get(k);
    for (const ch of String(r.prediction_content)) if (ZODIAC.includes(ch)) m.set(ch, (m.get(ch) ?? 0) + 1);
  }
  const cases = [];
  for (const [k, m] of byDraw) {
    const testCounts = new Map([...m.entries()]);
    const d = drawMap.get(k);
    cases.push({ d, counts: testCounts });
  }
  const K = 3;
  const observe = (arr) => {
    let hits = 0;
    for (const c of arr) {
      const ranked = [...c.counts.entries()].sort((a, b) => b[1] - a[1]);
      const top = ranked.slice(0, K).map(x => x[0]);
      if (top.includes(c.d.special_zodiac)) hits++;
    }
    return hits / arr.length;
  };
  const obsRate = observe(cases);
  // 置换：每期把 counts 向量在 12 生肖间随机置换
  const PERM = 5000;
  let ge = 0; const permRates = [];
  for (let it = 0; it < PERM; it++) {
    const permuted = cases.map(c => {
      const vals = [...c.counts.values()];
      for (let i = vals.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [vals[i], vals[j]] = [vals[j], vals[i]]; }
      const nm = new Map();
      const keys = [...c.counts.keys()];
      keys.forEach((k2, i) => nm.set(k2, vals[i]));
      return { d: c.d, counts: nm };
    });
    const r = observe(permuted);
    permRates.push(r);
    if (r >= obsRate) ge++;
  }
  const baseRate = mean(permRates);
  tests.push({
    name: `C1 consensus Top-${K} vs permutation null`, stat: obsRate - baseRate, df: null,
    p: (ge + 1) / (PERM + 1),
    note: `obs=${(obsRate * 100).toFixed(1)}% nullMean=${(baseRate * 100).toFixed(1)}% (${PERM} perms, n=${cases.length})`,
  });
}

// C2 平台历史命中率 → 未来命中率 的可预测性（前半 vs 后半）
{
  const byPlat = new Map();
  for (const r of preds) {
    const k = `${r.platform_id}|${r.predict_type}`;
    if (!byPlat.has(k)) byPlat.set(k, []);
    byPlat.get(k).push({ d: r.draw_date, hit: r.hit_result === '命中' ? 1 : 0 });
  }
  const xs = [], ys = [], names = [];
  for (const [k, arr] of byPlat) {
    if (arr.length < 200) continue;
    arr.sort((a, b) => a.d < b.d ? -1 : 1);
    const mid = Math.floor(arr.length / 2);
    const h1 = arr.slice(0, mid), h2 = arr.slice(mid);
    const r1 = h1.reduce((s, x) => s + x.hit, 0) / h1.length;
    const r2 = h2.reduce((s, x) => s + x.hit, 0) / h2.length;
    xs.push(r1); ys.push(r2); names.push(k);
  }
  const r = pearson(xs, ys);
  tests.push({
    name: 'C2 platform first-half -> second-half hit rate', stat: r, df: null, p: corrP(r, xs.length),
    note: `r=${r.toFixed(4)}, platforms=${xs.length}`,
  });
}

// C3 全局：预测类型 命中率 vs 理论基线
{
  const baselines = { '9肖': 9 / 12 * 1.0, '8肖': 8 / 12, '7肖': 7 / 12, '6肖': 6 / 12, '4肖': 4 / 12, '2肖': 10 / 12 };
  // 注：生肖概率非完全等概率（当年生肖 5 码），这里用近似基线；精确基线下方单独算
  const byType = new Map();
  for (const r of preds) {
    if (!byType.has(r.predict_type)) byType.set(r.predict_type, { hit: 0, n: 0 });
    const g = byType.get(r.predict_type);
    g.n++; if (r.hit_result === '命中') g.hit++;
  }
  for (const [t, g] of byType) {
    const p = baselines[t];
    const z = (g.hit / g.n - p) / Math.sqrt(p * (1 - p) / g.n);
    tests.push({ name: `C3 ${t} hit rate vs nominal baseline`, stat: z, df: null, p: 2 * (1 - normCdf(Math.abs(z))), note: `obs=${(g.hit / g.n * 100).toFixed(1)}% baseline=${(p * 100).toFixed(1)}% n=${g.n}` });
  }
}

// ================= 汇总 + FDR =================
const finite = tests.filter(t => Number.isFinite(t.p));
const fdr = bh(finite.map(t => t.p), 0.05);
const report = {
  generated_at: new Date().toISOString(),
  data: { draws: draws.length, range: [draws[0].draw_date, draws.at(-1).draw_date], settledPreds: preds.length },
  totals: { tests: tests.length, finiteTests: finite.length, fdrPass: fdr.pass, minP: fdr.minP, bonferroniAlpha: fdr.bonferroni },
  tests: tests.map(t => ({ ...t, p: Number.isFinite(t.p) ? Number(t.p.toFixed(6)) : null, stat: Number.isFinite(t.stat) ? Number(t.stat.toFixed(4)) : null })),
};
fs.writeFileSync('backups/randomness-audit-2026-12-11.json', JSON.stringify(report, null, 2));

// 控制台：ASCII 摘要
console.log(`draws=${draws.length} settledPreds=${preds.length} tests=${tests.length} fdrPass=${fdr.pass}`);
console.log(`minP=${fdr.minP?.toExponential(2)} bonferroniAlpha=${fdr.bonferroni.toExponential(2)}`);
console.log('--- top 10 smallest p ---');
for (const t of [...finite].sort((a, b) => a.p - b.p).slice(0, 10)) {
  console.log(`${t.p.toExponential(2)}  ${t.name}  [${t.note}]`);
}
console.log('--- FDR-rejected tests ---');
for (const t of finite.filter(tt => fdr.rejected.includes(finite.indexOf(tt)))) {
  console.log(`REJECTED: ${t.name} p=${t.p.toExponential(2)}`);
}
console.log(`(report written to backups/randomness-audit-2026-12-11.json)`);
await conn.end();
