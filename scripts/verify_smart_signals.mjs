// 数据雷达二期 · 真实数据验证脚本：加载 9肖预测 + 开奖，跑 5 个智能模块并输出摘要
// 用法：先编译 lib 到 %TEMP%\insights-verify（tsc --ignoreConfig），再
//   node -r dotenv? 无需 env —— 直连本地 MySQL（密码见 DB_PASSWORD / 默认 Ab123456）
//   node scripts/verify_smart_signals.mjs
import { createRequire } from 'node:module';
import mysql from 'mysql2/promise';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
const outDir = join(tmpdir(), 'insights-verify');
const { DEFAULT_INSIGHT_RULES } = require(join(outDir, 'insights.js'));
const { buildConsensus } = require(join(outDir, 'insights', 'consensus.js'));
const { buildTurning } = require(join(outDir, 'insights', 'turning.js'));
const { buildCompound } = require(join(outDir, 'insights', 'compound.js'));
const { buildCalendar } = require(join(outDir, 'insights', 'calendar.js'));
const { buildBacktest } = require(join(outDir, 'insights', 'backtest.js'));

const sensitivity = process.env.INSIGHT_SENSITIVITY || 'standard';
const rules = DEFAULT_INSIGHT_RULES; // 与迁移后 DB 规则一致（88/60/45/20/30/15/20）

const conn = await mysql.createConnection({
  host: '127.0.0.1', user: 'root', password: process.env.DB_PASSWORD || 'Ab123456',
  database: 'lottery', charset: 'utf8mb4', dateStrings: true,
});

const [predRows] = await conn.query(
  `SELECT platform_id pid, platform_name, channel_name, DATE_FORMAT(draw_date,'%Y-%m-%d') d,
          prediction_content content, killed_content killed, hit_result h
     FROM prediction_record
    WHERE deleted_at IS NULL AND predict_type='9肖' AND platform_id IS NOT NULL
    ORDER BY draw_date, id`,
);
const [drawRows] = await conn.query(
  `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i, special_number n,
          special_zodiac z, special_color c, lunar_year ly,
          numbers nums, zodiacs zods, colors cols
     FROM draw_history WHERE status=1 ORDER BY draw_date, id`,
);
const [mapRows] = await conn.query(
  `SELECT num, zodiac, color FROM conf_number_map WHERE lunar_year = (SELECT lunar_year FROM draw_history WHERE status=1 ORDER BY draw_date DESC, id DESC LIMIT 1)`,
);
await conn.end();

const preds = predRows.map((r) => ({
  date: r.d, pid: Number(r.pid), platform: r.platform_name, channel: r.channel_name ?? '',
  content: r.content, killed: r.killed, hit: r.h === '命中' ? true : r.h === '未命中' ? false : null,
}));
const draws = drawRows.map((r) => ({
  date: r.d, issue: r.i, num: Number(r.n), zodiac: r.z ?? '', color: r.c ?? '', lunarYear: Number(r.ly ?? 0),
}));
const numberMap = mapRows.map((r) => ({ number: Number(r.num), label: String(r.num).padStart(2, '0'), color: r.color, zodiac: r.zodiac }));
const zodiacOfDate = Object.fromEntries(draws.filter((d) => d.zodiac).map((d) => [d.date, d.zodiac]));

const f2 = (x) => (x * 100).toFixed(2);

// ── 群体智能 ──
const cons = buildConsensus(preds, zodiacOfDate, rules, sensitivity);
console.log('== 群体智能 ==');
console.log(`预测日 ${cons.date} · 渠道 ${cons.total} · 最热 ${cons.hotTop.join('')} · 最冷 ${cons.coldTop.join('')}`);
console.log(`回测样本 ${(cons.buckets.reduce((a, b) => a + b.samples, 0))} · 整体基线 ${f2(cons.overallRate)}%`);
for (const b of cons.buckets) console.log(`  ${b.label}: 样本 ${b.samples} 开出率 ${b.samples ? f2(b.rate) : '—'}%`);
console.log(`极热(≥88%): ${cons.hotBacktest.samples} 样本 开出率 ${f2(cons.hotBacktest.rate)}%`);
console.log(`极冷(≤60%): ${cons.coldBacktest.samples} 样本 开出率 ${f2(cons.coldBacktest.rate)}%`);
console.log(`派系: ${cons.factions ? `高派${cons.factions.topCount}(胜率${f2(cons.factions.topWinRate)}%) 低派${cons.factions.bottomCount}(胜率${f2(cons.factions.bottomWinRate)}%)` : '不足'}`);
const divSig = cons.divergences.filter((d) => d.level !== 'none');
const divText = divSig.map((d) => `${d.zodiac}${d.diff > 0 ? '+' : ''}${Math.round(d.diff * 10000) / 100}pp`).join(' ');
console.log(`分歧信号 ${divSig.length} 个${divSig.length ? '：' + divText : ''}`);

// ── 平台拐点 ──
const turning = buildTurning(preds.filter((p) => p.hit != null), rules, sensitivity);
console.log('\n== 平台拐点 ==');
console.log(`可评估渠道 ${turning.length} 个（样本≥30）`);
for (const t of turning.filter((r) => r.level !== 'none').slice(0, 8)) {
  console.log(`  ${t.platform} · ${t.channel}: 长期${f2(t.longRate)}% 近10期${f2(t.rate10)}% 偏离${t.deviation.toFixed(1)}pp ${t.trend} [${t.level}]`);
}

// ── 复合遗漏 ──
const month = draws.length ? draws[draws.length - 1].date.slice(0, 7) : '';
const compound = buildCompound(draws, month, rules, sensitivity, numberMap);
console.log('\n== 复合遗漏（年内口径 + 结构可能组合）==');
console.log(`组合 ${compound.length} 个 · 达阈值 ${compound.filter((r) => r.status === 'hit').length} · 年内样本 ${compound[0]?.sample ?? 0} 期`);
for (const c of compound.filter((r) => r.level !== 'none').slice(0, 8)) {
  console.log(`  ${c.value} (${c.comboLabel}, ${c.numberCount}个号): 遗漏${c.current} 平均${c.average ?? '—'} 最大${c.max} 分位${c.percentile}% [${c.level}]`);
}

// ── 日历效应 ──
const calDraws = drawRows.map((r) => {
  // mysql2 已自动解析 JSON 列为数组，仅字符串时再 parse
  const parseArr = (v) => Array.isArray(v) ? v : (typeof v === 'string' ? JSON.parse(v) : []);
  let nums = [], zods = [], cols = [];
  try { nums = parseArr(r.nums); zods = parseArr(r.zods); cols = parseArr(r.cols); } catch { /* skip */ }
  const positionAttrs = [];
  for (let p = 0; p < 6; p++) {
    if (nums[p] == null || !zods[p] || !cols[p]) continue;
    positionAttrs.push({ '波色': cols[p], '生肖': zods[p], '大小': nums[p] >= 25 ? '大' : '小', '单双': nums[p] % 2 ? '单' : '双' });
  }
  return { date: r.d, specialZodiac: r.z, specialColor: r.c, positionAttrs };
});
const cal = buildCalendar(calDraws, rules, sensitivity);
console.log('\n== 日历效应 ==');
console.log(`月末样本 ${cal.monthEndDraws} 期`);
for (const m of cal.monthEnd.slice(0, 5)) console.log(`  ${m.kind === 'zodiac' ? '肖' : '波'}${m.value}: 月末${f2(m.rate)}% 基准${f2(m.baseRate)}% lift ${m.lift}x (${m.monthEndCount}次)`);
console.log(`位置遗漏信号 ${cal.positions.filter((p) => p.level !== 'none').length} 个`);
for (const p of cal.positions.filter((x) => x.level !== 'none').slice(0, 8)) {
  console.log(`  ${p.position} ${p.attr}${p.value}: 遗漏${p.current} 平均${p.average ?? '—'} 最大${p.max} [${p.level}]`);
}

// ── 策略回测 ──
const bt = buildBacktest(
  preds.filter((p) => p.hit != null && p.killed != null).map((p) => ({ ...p, hit: p.hit })),
  draws, rules, sensitivity,
);
console.log('\n== 策略回测 ==');
for (const r of bt) {
  console.log(`  ${r.label}: 触发${r.triggers} 命中${r.hits} 率${r.rate}% 基线${r.baseline}% edge${r.edge > 0 ? '+' : ''}${r.edge}pp EV${r.ev == null ? '—' : r.ev > 0 ? '+' + r.ev : r.ev}`);
}

console.log('\nOK: 5 个模块全部跑通');
