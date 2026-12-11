// 随机性审计 v4（最终判定）：检验「平台超额延续」是否来自数据泄漏/口径偏差。
// 待验证假设：
//   H1 前视偏差：高超额平台的预测记录 created_at 晚于开奖日（相当于"开奖后补录"）；
//   H2 口径偏差：高超额平台实际是 kill 口径，但被按 follow 口径计算期望；
//   H3 同质化：高超额平台每天发同样的生肖集合（低方差 → 账面超额虚高）。
// 另外修正 v3 两个无效检验：
//   - killModeExcess ≡ -excess（数学恒等，无信息）；改为比较 |obs-exp_follow| 与 |obs-exp_kill|；
//   - bootstrap 重采样期超额与总超额同均值（p≈0.5 恒成立）；改为**同期配对**比较选中/未选中平台。
// 用法：node scripts/analyze_randomness4.mjs
import mysql from 'mysql2/promise';
import fs from 'fs';

const conn = await mysql.createConnection({
  host: '127.0.0.1', port: 3306, user: 'root', password: 'Ab123456',
  database: 'lottery', dateStrings: true,
});
const q = async (sql, args) => (await conn.query(sql, args))[0];
const ZODIAC = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];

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
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
const twoSidedP = z => 2 * (1 - normCdf(Math.abs(z)));
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
function sd(a) { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : NaN; }
const tP = (t, df) => twoSidedP(t); // 大样本近似

const draws = await q(
  `SELECT draw_date, draw_year, issue_number, lunar_year, special_zodiac, special_number
     FROM draw_history WHERE status = 1 ORDER BY draw_date, id`);
const numMap = await q(`SELECT lunar_year, num, zodiac FROM conf_number_map`);
const yearZ = new Map();
for (const r of numMap) {
  if (!yearZ.has(r.lunar_year)) yearZ.set(r.lunar_year, new Map());
  yearZ.get(r.lunar_year).set(r.zodiac, (yearZ.get(r.lunar_year).get(r.zodiac) ?? 0) + 1);
}
const preds = await q(
  `SELECT p.id, p.draw_date, p.draw_year, p.issue_number, d.lunar_year, p.platform_id, p.platform_name,
          p.channel_name, p.predict_type, p.prediction_content, p.hit_result,
          p.created_at, p.source_file, p.import_batch
     FROM prediction_record p
     JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
    WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中')
      AND p.prediction_content NOT IN ('不确定','不明确')
      AND p.predict_type IN ('9肖','8肖','7肖','6肖','4肖','2肖')`);

const expOf = (content, ly) => {
  const m = yearZ.get(ly); if (!m) return null;
  const zs = [...new Set([...String(content)].filter(ch => ZODIAC.includes(ch)))];
  if (!zs.length) return null;
  return zs.reduce((s, z) => s + (m.get(z) ?? 0) / 49, 0);
};
const rows = [];
for (const p of preds) {
  const pf = expOf(p.prediction_content, p.lunar_year);
  if (pf == null) continue;
  rows.push({ ...p, pFollow: pf, pKill: 1 - pf, hit: p.hit_result === '命中' ? 1 : 0 });
}

// ---------- H1 前视偏差 ----------
// created_at（预测入库时间）晚于开奖日 + 1 天 → 可能是开奖后补录
const late = rows.filter(r => r.created_at && String(r.created_at).slice(0, 10) > r.draw_date);
console.log(`=== H1 前视偏差 ===`);
console.log(`全库已结算记录 ${rows.length}，created_at 晚于开奖日 ${late.length} 条（${(late.length / rows.length * 100).toFixed(1)}%）`);
// 按平台算超额 + 补录比例，看两者是否相关
const byPlat = new Map();
for (const r of rows) {
  if (!byPlat.has(r.platform_id)) byPlat.set(r.platform_id, []);
  byPlat.get(r.platform_id).push(r);
}
const platRows = [];
for (const [pid, arr] of byPlat) {
  if (arr.length < 150) continue;
  const obs = arr.reduce((s, r) => s + r.hit, 0);
  const expF = arr.reduce((s, r) => s + r.pFollow, 0);
  const expK = arr.reduce((s, r) => s + r.pKill, 0);
  const lateN = arr.filter(r => r.created_at && String(r.created_at).slice(0, 10) > r.draw_date).length;
  platRows.push({
    pid, name: arr[0].platform_name, channel: arr[0].channel_name, n: arr.length,
    excessF: obs - expF, excessK: obs - expK,
    lateShare: lateN / arr.length,
  });
}
// 相关系数：超额 vs 补录比例
function pearson(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}
const corrLate = pearson(platRows.map(p => p.excessF), platRows.map(p => p.lateShare));
console.log(`平台超额 vs 补录比例 相关 r=${Number.isFinite(corrLate) ? corrLate.toFixed(3) : 'n/a'}（强正相关=泄漏解释）`);
console.log(`补录比例分布: min=${(Math.min(...platRows.map(p => p.lateShare)) * 100).toFixed(0)}% max=${(Math.max(...platRows.map(p => p.lateShare)) * 100).toFixed(0)}%`);
const highLate = platRows.filter(p => p.lateShare > 0.5);
const lowLate = platRows.filter(p => p.lateShare <= 0.5);
console.log(`补录>50% 的平台 ${highLate.length} 个，平均超额 ${(mean(highLate.map(p => p.excessF / p.n)) * 100).toFixed(2)} 个百分点/记录`);
console.log(`补录≤50% 的平台 ${lowLate.length} 个，平均超额 ${(mean(lowLate.map(p => p.excessF / p.n)) * 100).toFixed(2)} 个百分点/记录`);

// ---------- H2 口径偏差（有效版） ----------
// 若平台是 kill 口径，obs 应更接近 expKill；判断 |obs-expF| vs |obs-expK|
let followLike = 0, killLike = 0;
for (const p of platRows) {
  if (Math.abs(p.excessF) < Math.abs(p.excessK)) followLike++; else killLike++;
}
console.log(`\n=== H2 口径判定 ===`);
console.log(`更像 follow 口径 ${followLike} 个 / 更像 kill 口径 ${killLike} 个（共 ${platRows.length}）`);
const mislabeled = platRows.filter(p => Math.abs(p.excessK) < Math.abs(p.excessF) && p.excessF > 0);
console.log(`「账面正超额但实为 kill 口径」的平台: ${mislabeled.length} 个`);
for (const p of mislabeled.slice(0, 10)) {
  console.log(`  ${p.name}/${p.channel} n=${p.n} excessFollow=${p.excessF.toFixed(1)} excessKill=${p.excessK.toFixed(1)}`);
}

// ---------- H3 同质化：内容集合的重复度 ----------
console.log(`\n=== H3 内容同质化 ===`);
const topExcess = [...platRows].sort((a, b) => b.excessF - a.excessF).slice(0, 8);
for (const p of topExcess) {
  const arr = byPlat.get(p.pid);
  const distinct = new Set(arr.map(r => String(r.prediction_content))).size;
  console.log(`  ${p.name}/${p.channel} n=${p.n} 不同内容=${distinct}（${(distinct / p.n * 100).toFixed(0)}%）`);
}

// ---------- 修正版 walk-forward：同期配对 ----------
console.log(`\n=== Walk-forward（同期配对：选中 vs 同期其它平台）===`);
const drawKeys = [...new Set(rows.map(r => `${r.draw_date}|${r.issue_number}`))].sort();
const rowsByDraw = new Map();
for (const r of rows) {
  const k = `${r.draw_date}|${r.issue_number}`;
  if (!rowsByDraw.has(k)) rowsByDraw.set(k, []);
  rowsByDraw.get(k).push(r);
}
for (const N of [5, 10, 20]) {
  const hist = new Map();
  const diffs = []; // 每期: 选中平台的超额率 - 未选中平台的超额率
  let selObs = 0, selExp = 0, othObs = 0, othExp = 0;
  for (const k of drawKeys) {
    const cur = rowsByDraw.get(k) ?? [];
    const cand = [...hist.entries()].filter(([, v]) => v.n >= 100)
      .map(([pid, v]) => ({ pid, excess: (v.obs - v.exp) / Math.max(1, v.exp) }))
      .sort((a, b) => b.excess - a.excess).slice(0, N);
    const sel = new Set(cand.map(c => c.pid));
    let so = 0, se = 0, sn = 0, oo = 0, oe = 0, on = 0;
    for (const r of cur) {
      if (sel.has(r.platform_id)) { so += r.hit; se += r.pFollow; sn++; }
      else { oo += r.hit; oe += r.pFollow; on++; }
    }
    if (sn >= 3 && on >= 3) {
      diffs.push((so / sn - se / sn) - (oo / on - oe / on));
      selObs += so; selExp += se; othObs += oo; othExp += oe;
    }
    for (const r of cur) {
      if (!hist.has(r.platform_id)) hist.set(r.platform_id, { n: 0, obs: 0, exp: 0 });
      const h = hist.get(r.platform_id);
      h.n++; h.obs += r.hit; h.exp += r.pFollow;
    }
  }
  const m = mean(diffs), s = sd(diffs), n = diffs.length;
  const t = s ? m / (s / Math.sqrt(n)) : NaN;
  console.log(`topN=${String(N).padStart(2)}: 期数=${n} 平均差=${(m * 100).toFixed(3)}pp t=${Number.isFinite(t) ? t.toFixed(2) : 'n/a'} p=${Number.isFinite(t) ? tP(t, n - 1).toFixed(4) : 'n/a'} | 累计 sel=${(selObs / selExp * 100 - 100).toFixed(2)}% vs oth=${(othObs / othExp * 100 - 100).toFixed(2)}%`);
}

// ---------- 同期置换检验（金标准）----------
console.log(`\n=== 同期置换检验（每期内随机分配"选中"标签，5000 次）===`);
for (const N of [5, 10, 20]) {
  const hist = new Map();
  const periodPicks = []; // 每期 {cur, sel}
  for (const k of drawKeys) {
    const cur = rowsByDraw.get(k) ?? [];
    const cand = [...hist.entries()].filter(([, v]) => v.n >= 100)
      .map(([pid, v]) => ({ pid, excess: (v.obs - v.exp) / Math.max(1, v.exp) }))
      .sort((a, b) => b.excess - a.excess).slice(0, N);
    if (cand.length >= 3) periodPicks.push({ cur, sel: new Set(cand.map(c => c.pid)), n: N });
    for (const r of cur) {
      if (!hist.has(r.platform_id)) hist.set(r.platform_id, { n: 0, obs: 0, exp: 0 });
      const h = hist.get(r.platform_id);
      h.n++; h.obs += r.hit; h.exp += r.pFollow;
    }
  }
  const statOf = (picks, useRealSel) => {
    let so = 0, se = 0;
    for (const p of picks) {
      const pool = [...new Set(p.cur.map(r => r.platform_id))];
      const sel = useRealSel ? p.sel : new Set([...pool].sort(() => Math.random() - 0.5).slice(0, p.n));
      for (const r of p.cur) if (sel.has(r.platform_id)) { so += r.hit; se += r.pFollow; }
    }
    return so - se;
  };
  const real = statOf(periodPicks, true);
  const B = 2000; let ge = 0;
  for (let b = 0; b < B; b++) if (statOf(periodPicks, false) >= real) ge++;
  console.log(`topN=${String(N).padStart(2)}: 真实超额=${real.toFixed(0)} p_perm=${((ge + 1) / (B + 1)).toFixed(4)} 期数=${periodPicks.length}`);
}

await conn.end();
