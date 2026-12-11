// 随机性审计 v2：修正 v1 的检验缺陷，并对 v1 的"显著项"做严谨复核。
// v1 已知缺陷：
//   1) B6c 波色游程用二分类 Wald–Wolfowitz 公式套三分类数据 → 统计量必然虚高（假信号）；
//   2) C3 命中率基线用 4/12 等名义值，忽略"当年生肖 5 码、其余 4 码"的精确概率；
//   3) C2 平台前后半相关性未区分口径（跟随/杀肖），高相关可能只反映固定玩法。
// 本脚本：
//   A) 用 lag-1 转移矩阵卡方检验颜色/大小/单双的序列依赖；
//   B) 对每条预测记录计算**精确期望命中概率**（按当年号码分布），做 observed-vs-expected 检验
//      （含按平台聚类的 bootstrap，避免同一期多条记录导致的伪独立）；
//   C) 共识 Top-K 做严格 walk-forward（只用 t 之前数据），并与"同期置换零假设"对比；
//   D) 检查 4肖 实际内容结构（是否存在 5 肖/杀肖混记）。
// 用法：node scripts/analyze_randomness2.mjs
import mysql from 'mysql2/promise';
import fs from 'fs';

const conn = await mysql.createConnection({
  host: '127.0.0.1', port: 3306, user: 'root', password: 'Ab123456',
  database: 'lottery', dateStrings: true,
});
const q = async (sql, args) => (await conn.query(sql, args))[0];

// ---------- 统计工具 ----------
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
const chi2P = (stat, df) => 1 - gammaincP(df / 2, stat / 2);
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
const twoSidedP = z => 2 * (1 - normCdf(Math.abs(z)));
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
function pearson(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}
const corrP = (r, n) => (Number.isFinite(r) && n > 3 ? twoSidedP(0.5 * Math.log((1 + r) / (1 - r)) * Math.sqrt(n - 3)) : NaN);
function bh(pvals, alpha = 0.05) {
  const items = pvals.map((p, i) => ({ p, i })).filter(x => Number.isFinite(x.p)).sort((a, b) => a.p - b.p);
  const m = items.length; let cutoff = -1;
  for (let k = m; k >= 1; k--) if (items[k - 1].p <= (k / m) * alpha) { cutoff = k; break; }
  return { m, pass: Math.max(0, cutoff), bonferroni: alpha / m };
}

// ---------- 数据 ----------
const draws = await q(
  `SELECT draw_date, draw_year, issue_number, lunar_year, numbers, special_number,
          special_zodiac, special_color, special_wuxing, week_day
     FROM draw_history WHERE status = 1 ORDER BY draw_date, id`);
const ZODIAC = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];
const numMap = await q(`SELECT lunar_year, num, zodiac, color, wuxing FROM conf_number_map`);
// 每年：生肖 → 号码数；并算"当年生肖"（5 码那个）
const yearZodiacCount = new Map(); // year → Map(z→count)
const yearBigZodiac = new Map();   // year → 5 码生肖（理论上只有一个）
for (const r of numMap) {
  if (!yearZodiacCount.has(r.lunar_year)) yearZodiacCount.set(r.lunar_year, new Map());
  const m = yearZodiacCount.get(r.lunar_year);
  m.set(r.zodiac, (m.get(r.zodiac) ?? 0) + 1);
}
for (const [y, m] of yearZodiacCount) {
  for (const [z, c] of m) if (c === 5) yearBigZodiac.set(y, z);
}
// 每年生肖分布是否合法（12 个生肖、合计 49、恰一个 5 码）
const mapSanity = [];
for (const [y, m] of yearZodiacCount) {
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  mapSanity.push({ year: y, zodiacs: m.size, total, fiveCode: [...m.entries()].filter(([, c]) => c === 5).map(([z]) => z) });
}

const tests = [];
const add = (name, stat, df, p, note) => tests.push({ name, stat, df, p, note });

// ================= A. 序列依赖（正确版） =================
// lag-1 转移矩阵卡方：若序列独立，转移分布应等于边际分布
function transitionChi(seq, keys) {
  const idx = new Map(keys.map((k, i) => [k, i]));
  const cnt = keys.map(() => keys.map(() => 0));
  for (let i = 1; i < seq.length; i++) {
    const a = idx.get(seq[i - 1]), b = idx.get(seq[i]);
    if (a != null && b != null) cnt[a][b]++;
  }
  const rowTot = cnt.map(r => r.reduce((a, b) => a + b, 0));
  const colTot = keys.map((_, j) => cnt.reduce((s, r) => s + r[j], 0));
  const total = rowTot.reduce((a, b) => a + b, 0);
  let chi = 0;
  for (let i = 0; i < keys.length; i++) for (let j = 0; j < keys.length; j++) {
    const e = rowTot[i] * colTot[j] / total;
    if (e > 0) chi += (cnt[i][j] - e) ** 2 / e;
  }
  return { chi, df: (keys.length - 1) ** 2 };
}
{
  const t = transitionChi(draws.map(d => d.special_color), ['红', '蓝', '绿']);
  add('A1 color lag-1 transition independence', t.chi, t.df, chi2P(t.chi, t.df), '3x3 transition matrix');
}
{
  const t = transitionChi(draws.map(d => Number(d.special_number) > 24 ? '大' : '小'), ['大', '小']);
  add('A2 size lag-1 transition independence', t.chi, t.df, chi2P(t.chi, t.df), '2x2 transition matrix');
}
{
  const t = transitionChi(draws.map(d => Number(d.special_number) % 2 ? '单' : '双'), ['单', '双']);
  add('A3 parity lag-1 transition independence', t.chi, t.df, chi2P(t.chi, t.df), '2x2 transition matrix');
}
{
  const t = transitionChi(draws.map(d => d.special_zodiac), ZODIAC);
  add('A4 zodiac lag-1 transition independence', t.chi, t.df, chi2P(t.chi, t.df), '12x12 transition matrix (df=121)');
}

// ================= B. 预测记录精确基线检验 =================
// 对每条记录：P(hit) 精确值 = Σ_{z∈content} (号码数(year,z)/49)（生肖跟随）
// 杀肖类（2肖）：P(hit) = 1 - Σ_{z∈content} 号码数/49
const preds = await q(
  `SELECT p.draw_date, p.draw_year, p.issue_number, d.lunar_year, p.platform_id, p.platform_name,
          p.channel_name, p.predict_type, p.prediction_content, p.hit_result
     FROM prediction_record p
     JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
    WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中')
      AND p.prediction_content NOT IN ('不确定','不明确')`);

// 4肖 内容结构检查
const contentStats = {};
for (const t of ['4肖', '6肖', '9肖', '2肖']) {
  const rows = preds.filter(p => p.predict_type === t);
  const lens = {};
  let withJunk = 0;
  for (const r of rows) {
    const zs = [...String(r.prediction_content)].filter(ch => ZODIAC.includes(ch));
    const uniq = new Set(zs).size;
    lens[uniq] = (lens[uniq] ?? 0) + 1;
    if (String(r.prediction_content).replace(/[一-龥]/g, '').trim()) withJunk++;
  }
  contentStats[t] = { rows: rows.length, distinctZodiacCounts: lens };
}

// 计算每条记录精确期望
function expectedProb(r) {
  const y = r.lunar_year;
  const m = yearZodiacCount.get(y);
  if (!m) return null;
  const zs = [...new Set([...String(r.prediction_content)].filter(ch => ZODIAC.includes(ch)))];
  if (!zs.length) return null;
  const sumP = zs.reduce((s, z) => s + (m.get(z) ?? 0) / 49, 0);
  const type = String(r.predict_type);
  if (type === '2肖' || type === '杀2肖' || type === '杀4肖') return 1 - sumP;
  return sumP;
}

// B1 按类型：observed vs expected，用**按平台聚类的 bootstrap** 给 p 值
function clusterBootstrapP(rows) {
  // 聚类：平台；统计量 = 总命中 - 总期望
  const byPlat = new Map();
  for (const r of rows) {
    const k = String(r.platform_id);
    if (!byPlat.has(k)) byPlat.set(k, []);
    byPlat.get(k).push(r);
  }
  const clusters = [...byPlat.values()];
  const stat = (set) => {
    let obs = 0, exp = 0;
    for (const arr of set) for (const r of arr) {
      obs += r.hit_result === '命中' ? 1 : 0;
      exp += r._p;
    }
    return { obs, exp, diff: obs - exp, n: set.reduce((s, a) => s + a.length, 0) };
  };
  const base = stat(clusters);
  // bootstrap：重采样平台（保留同一平台内相关性）
  const B = 4000;
  let ge = 0;
  const diffs = [];
  for (let b = 0; b < B; b++) {
    const sample = [];
    for (let i = 0; i < clusters.length; i++) sample.push(clusters[Math.floor(Math.random() * clusters.length)]);
    const s = stat(sample);
    // 归一化到同一期望（把 diff 按期望缩放，避免重采样样本量波动）
    const scaled = (s.diff / Math.max(1e-9, s.exp)) * base.exp;
    diffs.push(scaled);
    if (scaled >= base.diff) ge++;
  }
  return { diff: base.diff, obs: base.obs, exp: base.exp, n: base.n, p: (ge + 1) / (B + 1), clusters: clusters.length };
}

const typeResults = {};
for (const type of ['4肖', '6肖', '7肖', '8肖', '9肖', '2肖', '波色', '大小', '单双', '家野']) {
  const rows = preds.filter(p => p.predict_type === type);
  const usable = [];
  for (const r of rows) {
    const p = expectedProb(r);
    if (p != null && Number.isFinite(p)) usable.push({ ...r, _p: p });
  }
  if (!usable.length) continue;
  const res = clusterBootstrapP(usable);
  typeResults[type] = {
    n: res.n, clusters: res.clusters,
    observedRate: res.obs / res.n, expectedRate: res.exp / res.n,
    diff: res.diff, p: res.p,
  };
  add(`B1 ${type} observed vs exact expected (cluster bootstrap)`,
    res.diff, null, res.p,
    `obs=${(res.obs / res.n * 100).toFixed(2)}% exp=${(res.exp / res.n * 100).toFixed(2)}% n=${res.n} clusterP=${res.clusters}`);
}

// B2 平台层面：是否存在跨时间稳定的超额
{
  const rows = preds.filter(p => ['4肖', '6肖', '7肖', '8肖', '9肖'].includes(p.predict_type));
  const byPlat = new Map();
  for (const r of rows) {
    const p = expectedProb(r);
    if (p == null) continue;
    const k = String(r.platform_id);
    if (!byPlat.has(k)) byPlat.set(k, []);
    byPlat.get(k).push({ ...r, _p: p });
  }
  const recs = [];
  for (const [k, arr] of byPlat) {
    if (arr.length < 150) continue;
    arr.sort((a, b) => a.draw_date < b.draw_date ? -1 : 1);
    const mid = Math.floor(arr.length / 2);
    const h1 = arr.slice(0, mid), h2 = arr.slice(mid);
    const ex1 = h1.reduce((s, r) => s + r._p, 0), ob1 = h1.filter(r => r.hit_result === '命中').length;
    const ex2 = h2.reduce((s, r) => s + r._p, 0), ob2 = h2.filter(r => r.hit_result === '命中').length;
    recs.push({ k, x: ob1 - ex1, y: ob2 - ex2, n1: h1.length, n2: h2.length });
  }
  const r = pearson(recs.map(x => x.x), recs.map(x => x.y));
  add('B2 platform excess(first half) vs excess(second half)', r, null, corrP(r, recs.length),
    `r=${r.toFixed(4)}, platforms=${recs.length}（正相关=平台超额可延续）`);
  // 超额是否集中在少数平台（30% 平台贡献 80% 超额？）
  const total = recs.reduce((s, x) => s + x.x, 0);
  const sorted = [...recs].sort((a, b) => b.x - a.x);
  const top10 = sorted.slice(0, Math.ceil(recs.length * 0.1)).reduce((s, x) => s + x.x, 0);
  add('B2b top10% platforms share of first-half excess', total ? top10 / total : NaN, null, null,
    `top10%=${top10.toFixed(1)} of total=${total.toFixed(1)}（若≈10%说明无集中）`);
}

// ================= C. 共识 Top-K walk-forward =================
{
  const zRows = preds.filter(p => p.predict_type === '9肖');
  const drawMap = new Map(draws.map(d => [`${d.draw_date}|${String(d.issue_number).padStart(3, '0')}`, d]));
  const byDraw = new Map();
  for (const r of zRows) {
    const k = `${r.draw_date}|${String(r.issue_number).padStart(3, '0')}`;
    const d = drawMap.get(k);
    if (!d) continue;
    if (!byDraw.has(k)) byDraw.set(k, { d, counts: new Map(), nCh: 0 });
    const g = byDraw.get(k);
    g.nCh++;
    for (const ch of String(r.prediction_content)) if (ZODIAC.includes(ch)) g.counts.set(ch, (g.counts.get(ch) ?? 0) + 1);
  }
  const keys = [...byDraw.keys()].sort(); // draw_date|issue 字典序=时间序
  const cases = keys.map(k => byDraw.get(k));

  // 精确期望（按当年分布）
  const expectedHitRate = (picked, d) => {
    const m = yearZodiacCount.get(d.lunar_year);
    if (!m) return null;
    return picked.reduce((s, z) => s + (m.get(z) ?? 0) / 49, 0);
  };

  for (const K of [1, 2, 3]) {
    let obs = 0, exp = 0, n = 0;
    for (const c of cases) {
      const ranked = [...c.counts.entries()].sort((a, b) => b[1] - a[1]);
      const picked = ranked.slice(0, K).map(x => x[0]);
      const e = expectedHitRate(picked, c.d);
      if (e == null) continue;
      n++;
      exp += e;
      if (picked.includes(c.d.special_zodiac)) obs++;
    }
    // 置换零假设：每期把 counts 在生肖间随机重排（保留分布形状，破坏"共识→开奖"的关联）
    const B = 5000; let ge = 0;
    for (let b = 0; b < B; b++) {
      let o2 = 0, e2 = 0;
      for (const c of cases) {
        const vals = [...c.counts.values()];
        for (let i = vals.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [vals[i], vals[j]] = [vals[j], vals[i]]; }
        const ks = [...c.counts.keys()];
        const cm = new Map(ks.map((k, i) => [k, vals[i]]));
        const ranked = [...cm.entries()].sort((a, bb) => bb[1] - a[1]);
        const picked = ranked.slice(0, K).map(x => x[0]);
        const e = expectedHitRate(picked, c.d);
        if (e == null) continue;
        e2 += e;
        if (picked.includes(c.d.special_zodiac)) o2++;
      }
      if (o2 >= obs) ge++;
    }
    add(`C1 consensus Top-${K} observed vs exact expected (permutation)`,
      obs - exp, null, (ge + 1) / (B + 1),
      `obs=${(obs / n * 100).toFixed(2)}% exp=${(exp / n * 100).toFixed(2)}% n=${n}`);

    // 时间稳定性：前 60% vs 后 40%
    const cut = Math.floor(cases.length * 0.6);
    const slice = (arr) => {
      let o = 0, e = 0, nn = 0;
      for (const c of arr) {
        const ranked = [...c.counts.entries()].sort((a, b) => b[1] - a[1]);
        const picked = ranked.slice(0, K).map(x => x[0]);
        const ee = expectedHitRate(picked, c.d);
        if (ee == null) continue;
        nn++; e += ee; if (picked.includes(c.d.special_zodiac)) o++;
      }
      return { o, e, n: nn, excess: o - e };
    };
    const first = slice(cases.slice(0, cut)), second = slice(cases.slice(cut));
    add(`C2 consensus Top-${K} time stability`, second.excess - first.excess, null, null,
      `earlyExcess=${first.excess.toFixed(1)} (n=${first.n}) lateExcess=${second.excess.toFixed(1)} (n=${second.n})`);
  }
}

// ================= D. 平台"杀肖"口径检查 =================
{
  const rows = preds.filter(p => p.predict_type === '2肖');
  const byPlat = new Map();
  for (const r of rows) {
    const k = r.platform_name;
    if (!byPlat.has(k)) byPlat.set(k, { hit: 0, n: 0 });
    const g = byPlat.get(k); g.n++; if (r.hit_result === '命中') g.hit++;
  }
  const summary = [...byPlat.entries()].filter(([, g]) => g.n >= 20)
    .map(([k, g]) => `${k}:${(g.hit / g.n * 100).toFixed(0)}%(n=${g.n})`).slice(0, 12);
  add('D1 2肖 per-platform hit rate (kill≈83%, follow≈17%)', NaN, null, null, summary.join(' '));
}

// ================= 汇总 =================
const finite = tests.filter(t => Number.isFinite(t.p));
const fdr = bh(finite.map(t => t.p), 0.05);
const out = {
  generated_at: new Date().toISOString(),
  data: { draws: draws.length, settledPreds: preds.length, range: [draws[0].draw_date, draws.at(-1).draw_date] },
  mapSanity,
  contentStats,
  typeResults,
  tests: tests.map(t => ({ ...t, p: Number.isFinite(t.p) ? Number(t.p.toFixed(8)) : null, stat: Number.isFinite(t.stat) ? Number(t.stat.toFixed(4)) : null })),
  fdr: { tested: fdr.m, pass: fdr.pass, bonferroni: fdr.bonferroni },
};
fs.writeFileSync('backups/randomness-audit-v2-2026-12-11.json', JSON.stringify(out, null, 2));

console.log(`draws=${draws.length} preds=${preds.length} mapYears=${mapSanity.length} fdrTested=${fdr.m} fdrPass=${fdr.pass}`);
console.log('mapSanity:', JSON.stringify(mapSanity.slice(0, 2)));
console.log('contentStats:', JSON.stringify(contentStats));
console.log('\n--- typeResults (observed vs exact expected) ---');
for (const [k, v] of Object.entries(typeResults)) {
  console.log(`${k.padEnd(4)} n=${String(v.n).padStart(6)} obs=${(v.observedRate * 100).toFixed(2)}% exp=${(v.expectedRate * 100).toFixed(2)}% diff=${v.diff.toFixed(1)} p=${v.p.toFixed(4)}`);
}
console.log('\n--- all tests sorted by p ---');
for (const t of [...tests].sort((a, b) => (a.p ?? 9) - (b.p ?? 9))) {
  console.log(`${(t.p ?? NaN).toExponential(2).padStart(10)}  ${t.name}  [${t.note}]`);
}
await conn.end();
