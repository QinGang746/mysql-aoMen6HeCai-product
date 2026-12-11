// 随机性审计 v5（结论判定）：剔除「实为杀肖口径但按跟随口径计入期望」的平台后，
// 平台超额信号是否还存在？若消失 → 历史超额 = 标注口径 artifact，无可交易信号。
// 用法：node scripts/analyze_randomness5.mjs
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection({
  host: '127.0.0.1', port: 3306, user: 'root', password: 'Ab123456',
  database: 'lottery', dateStrings: true,
});
const q = async (sql, args) => (await conn.query(sql, args))[0];
const ZODIAC = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
function sd(a) { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : NaN; }
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
const twoSidedP = z => 2 * (1 - normCdf(Math.abs(z)));

const numMap = await q(`SELECT lunar_year, num, zodiac FROM conf_number_map`);
const yearZ = new Map();
for (const r of numMap) {
  if (!yearZ.has(r.lunar_year)) yearZ.set(r.lunar_year, new Map());
  yearZ.get(r.lunar_year).set(r.zodiac, (yearZ.get(r.lunar_year).get(r.zodiac) ?? 0) + 1);
}
const preds = await q(
  `SELECT p.platform_id, p.platform_name, p.channel_name, p.predict_type, p.prediction_content,
          p.hit_result, p.draw_date, p.issue_number, d.lunar_year
     FROM prediction_record p
     JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
    WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中')
      AND p.prediction_content NOT IN ('不确定','不明确')
      AND p.predict_type IN ('9肖','8肖','7肖','6肖','4肖','2肖')`);

const expOf = (content, ly) => {
  const m = yearZ.get(ly); if (!m) return null;
  const zs = [...new Set([...String(content)].filter(ch => ZODIAC.includes(ch)))];
  return zs.length ? zs.reduce((s, z) => s + (m.get(z) ?? 0) / 49, 0) : null;
};
const rows = [];
for (const p of preds) {
  const pf = expOf(p.prediction_content, p.lunar_year);
  if (pf == null) continue;
  rows.push({ ...p, pf, pk: 1 - pf, hit: p.hit_result === '命中' ? 1 : 0 });
}

// 按平台判定口径：|obs-expF| vs |obs-expK|，差距 3 倍以上者判定为杀肖口径
const byPlat = new Map();
for (const r of rows) {
  if (!byPlat.has(r.platform_id)) byPlat.set(r.platform_id, []);
  byPlat.get(r.platform_id).push(r);
}
const verdict = new Map(); // pid -> 'follow' | 'kill'
const diag = [];
for (const [pid, arr] of byPlat) {
  if (arr.length < 150) { verdict.set(pid, 'follow'); continue; }
  const obs = arr.reduce((s, r) => s + r.hit, 0);
  const eF = arr.reduce((s, r) => s + r.pf, 0), eK = arr.reduce((s, r) => s + r.pk, 0);
  const dF = Math.abs(obs - eF), dK = Math.abs(obs - eK);
  const isKill = dK * 3 < dF;   // 杀肖解释力显著更强
  verdict.set(pid, isKill ? 'kill' : 'follow');
  if (isKill) diag.push({ pid, name: arr[0].platform_name, channel: arr[0].channel_name, n: arr.length, obs, eF, eK });
}
console.log(`=== 口径判定（n≥150）===`);
console.log(`判为杀肖口径的平台数: ${[...verdict.values()].filter(v => v === 'kill').length} / ${byPlat.size}`);
for (const d of diag) {
  console.log(`  ${d.name}/${d.channel} n=${d.n} 实际命中=${d.obs} 跟随期望=${d.eF.toFixed(0)} 杀肖期望=${d.eK.toFixed(0)}`);
}

// 用正确口径重算每条记录的期望
for (const r of rows) r.pExp = verdict.get(r.platform_id) === 'kill' ? r.pk : r.pf;

// A) 全局：observed vs expected（用正确口径）
const obsAll = rows.reduce((s, r) => s + r.hit, 0);
const expAll = rows.reduce((s, r) => s + r.pExp, 0);
const seAll = Math.sqrt(rows.reduce((s, r) => s + r.pExp * (1 - r.pExp), 0));
const zAll = (obsAll - expAll) / seAll;
console.log(`\n=== A) 全局（口径校正后）===`);
console.log(`记录=${rows.length} 实际命中=${obsAll} 期望=${expAll.toFixed(1)} 超额=${(obsAll - expAll).toFixed(1)} z=${zAll.toFixed(2)} p=${twoSidedP(zAll).toFixed(4)}`);

// B) 平台超额分布（口径校正后）
const platEx = [];
for (const [pid, arr] of byPlat) {
  if (arr.length < 150) continue;
  const o = arr.reduce((s, r) => s + r.hit, 0);
  const e = arr.reduce((s, r) => s + r.pExp, 0);
  platEx.push({ pid, name: arr[0].platform_name, channel: arr[0].channel_name, n: arr.length, excess: o - e, relExcess: (o - e) / Math.max(1, e) });
}
platEx.sort((a, b) => b.relExcess - a.relExcess);
console.log(`\n=== B) 平台超额分布（口径校正后，n≥150，共 ${platEx.length} 个）===`);
console.log(`相对超额: mean=${(mean(platEx.map(p => p.relExcess)) * 100).toFixed(2)}% sd=${(sd(platEx.map(p => p.relExcess)) * 100).toFixed(2)}%`);
console.log(`>+10% 的平台: ${platEx.filter(p => p.relExcess > 0.1).length} 个；<-10%: ${platEx.filter(p => p.relExcess < -0.1).length} 个`);
console.log('Top 5:', platEx.slice(0, 5).map(p => `${p.name}/${p.channel}:${(p.relExcess * 100).toFixed(1)}%`).join(' '));
console.log('Bottom 5:', platEx.slice(-5).map(p => `${p.name}/${p.channel}:${(p.relExcess * 100).toFixed(1)}%`).join(' '));

// C) 前后半超额相关性（校正后）
function pearson(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}
const xs = [], ys = [];
for (const [pid, arr] of byPlat) {
  if (arr.length < 200) continue;
  arr.sort((a, b) => (a.draw_date < b.draw_date ? -1 : 1));
  const mid = Math.floor(arr.length / 2);
  const h1 = arr.slice(0, mid), h2 = arr.slice(mid);
  xs.push(h1.reduce((s, r) => s + r.hit - r.pExp, 0) / h1.length);
  ys.push(h2.reduce((s, r) => s + r.hit - r.pExp, 0) / h2.length);
}
const r = pearson(xs, ys);
console.log(`\n=== C) 前后半超额相关（校正后）===`);
console.log(`r=${r.toFixed(3)} n=${xs.length} p=${twoSidedP(0.5 * Math.log((1 + r) / (1 - r)) * Math.sqrt(xs.length - 3)).toFixed(4)}`);

// D) 同期置换 walk-forward（校正后）—— 决定性检验
console.log(`\n=== D) Walk-forward 同期置换（口径校正后）===`);
const drawKeys = [...new Set(rows.map(r => `${r.draw_date}|${r.issue_number}`))].sort();
const byDraw = new Map();
for (const r of rows) {
  const k = `${r.draw_date}|${r.issue_number}`;
  if (!byDraw.has(k)) byDraw.set(k, []);
  byDraw.get(k).push(r);
}
for (const N of [5, 10, 20]) {
  const hist = new Map();
  const picks = [];
  for (const k of drawKeys) {
    const cur = byDraw.get(k) ?? [];
    const cand = [...hist.entries()].filter(([, v]) => v.n >= 100)
      .map(([pid, v]) => ({ pid, rel: (v.obs - v.exp) / Math.max(1, v.exp) }))
      .sort((a, b) => b.rel - a.rel).slice(0, N);
    if (cand.length >= 3) picks.push({ cur, sel: new Set(cand.map(c => c.pid)), n: N });
    for (const x of cur) {
      if (!hist.has(x.platform_id)) hist.set(x.platform_id, { n: 0, obs: 0, exp: 0 });
      const h = hist.get(x.platform_id);
      h.n++; h.obs += x.hit; h.exp += x.pExp;
    }
  }
  const stat = (ps, real) => {
    let s = 0;
    for (const p of ps) {
      const pool = [...new Set(p.cur.map(x => x.platform_id))];
      const sel = real ? p.sel : new Set([...pool].sort(() => Math.random() - 0.5).slice(0, p.n));
      for (const x of p.cur) if (sel.has(x.platform_id)) s += x.hit - x.pExp;
    }
    return s;
  };
  const real = stat(picks, true);
  const B = 2000; let ge = 0;
  for (let b = 0; b < B; b++) if (stat(picks, false) >= real) ge++;
  console.log(`topN=${String(N).padStart(2)}: 净超额=${real.toFixed(1)} p_perm=${((ge + 1) / (B + 1)).toFixed(4)} 期数=${picks.length}`);
}

// E) 简单基准：固定跟"9肖全推荐"的期望 vs 实际
const z9 = rows.filter(r => r.predict_type === '9肖');
const o9 = z9.reduce((s, r) => s + r.hit, 0), e9 = z9.reduce((s, r) => s + r.pExp, 0);
console.log(`\n=== E) 9肖 整体（口径校正后）===`);
console.log(`n=${z9.length} obs=${(o9 / z9.length * 100).toFixed(2)}% exp=${(e9 / z9.length * 100).toFixed(2)}% 超额=${(o9 - e9).toFixed(0)} z=${((o9 - e9) / Math.sqrt(z9.reduce((s, r) => s + r.pExp * (1 - r.pExp), 0))).toFixed(2)}`);

await conn.end();
