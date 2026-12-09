// 临时验证：信号总表映射（真数据）
const { createRequire } = require('node:module');
const req = createRequire(__filename);
const mysql = req('mysql2/promise');
const { join } = req('node:path');
const { tmpdir } = req('node:os');
const { buildSignalTable } = req(join(tmpdir(), 'insights-verify', 'insights', 'signalsTable.js'));
const { DEFAULT_INSIGHT_RULES, buildOmissionSignals, buildStreakSignals } = req(join(tmpdir(), 'insights-verify', 'insights.js'));
const { buildConsensus } = req(join(tmpdir(), 'insights-verify', 'insights', 'consensus.js'));
const { buildTurning } = req(join(tmpdir(), 'insights-verify', 'insights', 'turning.js'));
const { buildCompound } = req(join(tmpdir(), 'insights-verify', 'insights', 'compound.js'));
const { buildCalendar } = req(join(tmpdir(), 'insights-verify', 'insights', 'calendar.js'));
(async () => {
  const c = await mysql.createConnection({ host: '127.0.0.1', user: 'root', password: 'Ab123456', database: 'lottery', charset: 'utf8mb4', dateStrings: true });
  const [preds] = await c.query(`SELECT platform_id pid, platform_name, channel_name, DATE_FORMAT(draw_date,'%Y-%m-%d') d, prediction_content content, killed_content killed, hit_result h FROM prediction_record WHERE deleted_at IS NULL AND predict_type='9肖' AND platform_id IS NOT NULL ORDER BY draw_date, id`);
  const [drawRows] = await c.query(`SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i, lunar_year ly, special_number n, special_zodiac z, special_color c, special_wuxing sw, numbers nums, zodiacs zods, colors cols FROM draw_history WHERE status=1 ORDER BY draw_date, id`);
  const [mapRows] = await c.query(`SELECT num, zodiac, color, wuxing FROM conf_number_map WHERE lunar_year = (SELECT lunar_year FROM draw_history WHERE status=1 ORDER BY draw_date DESC, id DESC LIMIT 1)`);
  const [allPreds] = await c.query(`SELECT platform_id pid, predict_type t, platform_name p, channel_name c2, DATE_FORMAT(draw_date,'%Y-%m-%d') d, hit_result h FROM prediction_record WHERE deleted_at IS NULL AND platform_id IS NOT NULL AND hit_result IN ('命中','未命中') ORDER BY platform_id, draw_date, id`);
  await c.end();
  const numberMap = mapRows.map(r => ({ number: Number(r.num), label: String(r.num).padStart(2, '0'), color: r.color, zodiac: r.zodiac, wuxing: r.wuxing ?? undefined }));
  const draws = drawRows.filter(d => d.z && d.c && d.n != null).map(d => ({ date: d.d, issue: d.i, num: Number(d.n), zodiac: d.z, color: d.c, wuxing: d.sw ?? null, lunarYear: Number(d.ly) }));
  const latest = draws[draws.length - 1];
  const month = latest.date.slice(0, 7);
  const zodiacOfDate = Object.fromEntries(drawRows.filter(d => d.z).map(d => [d.d, d.z]));
  const predsS = preds.map(r => ({ date: r.d, pid: Number(r.pid), platform: r.platform_name, channel: r.channel_name ?? '', content: r.content, killed: r.killed, hit: r.h === '命中' ? true : r.h === '未命中' ? false : null }));
  const latestByPid = new Map(); for (const p of predsS) latestByPid.set(p.pid, { content: p.content, killed: p.killed });
  const rules = DEFAULT_INSIGHT_RULES;
  const cons = buildConsensus(predsS, zodiacOfDate, rules, 'standard', undefined);
  const posDraws = drawRows.filter(d => d.z && d.c).map(d => ({ date: d.d, specialZodiac: d.z, specialColor: d.c, positionAttrs: (() => { const nums = Array.isArray(d.nums) ? d.nums : JSON.parse(d.nums || '[]'), zods = Array.isArray(d.zods) ? d.zods : JSON.parse(d.zods || '[]'), cols = Array.isArray(d.cols) ? d.cols : JSON.parse(d.cols || '[]'); const out = []; for (let p = 0; p < 6; p++) { if (nums[p] != null && zods[p] && cols[p]) out.push({ '波色': cols[p], '生肖': zods[p], '大小': nums[p] >= 25 ? '大' : '小', '单双': nums[p] % 2 ? '单' : '双' }); } return out; })() }));
  const rows = buildSignalTable({
    omissions: buildOmissionSignals(draws, month, rules, numberMap, 'standard'),
    streaks: buildStreakSignals(allPreds.map(r => ({ pid: Number(r.pid), type: r.t, platform: r.p, channel: r.c2 ?? '', date: r.d, hit: r.h === '命中' })), latest.date, rules, 'standard'),
    consensus: cons.rows,
    divergences: cons.divergences,
    turnings: buildTurning(predsS.filter(p => p.hit != null), rules, 'standard', undefined),
    compounds: buildCompound(draws, month, rules, 'standard', numberMap),
    positions: buildCalendar(posDraws, rules, 'standard', undefined).positions,
    latestByPid, numberMap,
  });
  const byDim = {}; for (const r of rows) byDim[r.dimension] = (byDim[r.dimension] ?? 0) + 1;
  console.log('信号总数:', rows.length, JSON.stringify(byDim));
  console.log('无号码的行:', rows.filter(r => !r.numbers.length).length);
  for (const r of rows.slice(0, 6)) console.log(` [${r.level}] ${r.dimensionLabel} ${r.objectLabel} ${r.valueText}/${r.thresholdText} ${r.numbers.length}码 ${r.advice}`);
})();
