// 信号总表：把各维度的信号统一拍平成一种行（号码口径）
// 每行携带覆盖号码（任何玩法最终落到号码）；成本 = 覆盖注数 × 单注金额（前端由回本测算联动）。
import type { OmissionSignal, StreakSignal } from '../insights';
import type { NumberMeta } from '../lotteryMap';
import { ZODIAC_ORDER } from '../lotteryMap';
import { smartScore, type SmartLevel, type SmartStatus } from './signal';
import type { ZodiacConsensus } from './consensus';
import type { TurningRow } from './turning';
import type { CompoundRow } from './compound';
import type { PositionRow } from './calendar';
import type { ContrarianRow } from './contrarian';

export type SignalRow = {
  key: string;
  level: SmartLevel;
  status: SmartStatus;
  score: number;
  dimension: string;        // omission/streak/consensus/turning/compound/calendar
  dimensionLabel: string;  // 遗漏/连势/共识/拐点/复合/位置
  objectLabel: string;     // 对象展示名
  objectTypeLabel?: string; // 平台类信号（连势/拐点/明灯）的预测类型，如 9肖/8肖
  objectType: string;      // 号码映射键类型（见 numsOf）
  objectValue: string;     // 号码映射键值
  valueText: string;       // 当前值（带单位）
  thresholdText: string;   // 阈值（带单位）
  valueNum?: number | null;     // 数值口径（用于进度条；明灯=命中率%）
  thresholdNum?: number | null; // 数值阈值（用于进度条；明灯=基线%）
  inverse?: boolean;       // true = 值越低越强（明灯）
  ratio: number | null;    // 达阈比例 %
  advice: string;          // 建议动作
  evidence: string;        // 关键佐证
  lastDate: string | null; // 最近出现时间（开出/触发该对象的最近日期）
  maxOmission: number | null; // 最大遗漏（历史最长未出期数；连势维度改存最高连中/连断）
  // 连势维度：当前是连中还是连断 + 历史最高连中/连断次数（「最大遗漏」列展示用）
  currentHit?: boolean | null;
  maxHit?: number | null;
  maxMiss?: number | null;
  numbers: string[];       // 覆盖号码（label，波色着色由前端完成；成本/盈利按此计数）
  zodiacs?: string[];      // 连势维度：展示预测生肖（连中=杀的3肖、连断=推荐9肖），不展开号码
  monthHits?: number;      // 月维度：本月特码落入该对象覆盖号码的次数（0=本月未开）
  platformUrl?: string | null; // 对象是平台栏目时的平台地址
  platformId?: number;         // 对象是平台栏目时的 platform_info.id（历史预测弹窗用）
  platformName?: string;
  channelName?: string;
};

// 对象 → 覆盖号码（生肖→4-5个号、波色→16-17个号、五行/头尾/大小单双同理）
export function numsOf(map: NumberMeta[], objectType: string, objectValue: string): string[] {
  const f = (m: NumberMeta): boolean => {
    switch (objectType) {
      case 'number': return m.label === objectValue;
      case 'zodiac': return m.zodiac === objectValue;
      case 'color': return m.color === objectValue;
      case 'wuxing': return m.wuxing === objectValue;
      case 'head': return String(Math.floor(m.number / 10)) === objectValue;
      case 'tail': return String(m.number % 10) === objectValue;
      case 'size': return (m.number <= 24 ? '小' : '大') === objectValue;
      case 'parity': return (m.number % 2 ? '单' : '双') === objectValue;
      case 'zodiacs': return objectValue.includes(m.zodiac);         // 多生肖（打反杀3肖）
      case 'combo': return m.zodiac === objectValue.slice(0, 1) && m.color === objectValue.slice(1); // '虎蓝'
      default: return false;
    }
  };
  return map.filter(f).map((m) => m.label);
}

const r1 = (x: number | null | undefined) => (x == null ? '—' : `${Math.round(x * 10) / 10}`);

export function buildSignalTable(args: {
  omissions: OmissionSignal[];
  streaks: StreakSignal[];
  consensus: ZodiacConsensus[];
  turnings: TurningRow[];
  compounds: CompoundRow[];
  positions: PositionRow[];
  contrarians?: ContrarianRow[];
  // streak/turning 的覆盖号码取该渠道最新一期预测：hit=true（连中）→ 杀3肖（打反）；hit=false（连断）→ 推荐9肖（跟随）
  latestByPid: Map<number, { content: string; killed: string | null }>;
  numberMap: NumberMeta[];
  monthDraws?: { num: string; zodiac: string }[];  // 本月特码（月维度统计用）
  repeatSummaries?: import('./pattern').RepeatSummaryRow[];              // 重肖/重号 汇总（特码/特肖连续两期相同）
  patternThresholds?: {
    summaryZodiac: number; summaryNumber: number; summaryColor?: number; summaryWuxing?: number;
    summaryParity?: number; summarySize?: number; summaryJiaYe?: number; summaryHead?: number; summaryTail?: number;
  }; // 汇总提醒门槛（0=停用）
  contrarianSignalsOnly?: boolean; // 信号总表只收真明灯（默认 true；关闭后偏暗关注也进入）
  platformUrlByPid?: Map<number, string | null>;
}): SignalRow[] {
  const { omissions, streaks, consensus, turnings, compounds, positions, contrarians = [], latestByPid, numberMap, monthDraws = [], repeatSummaries = [], patternThresholds, contrarianSignalsOnly = true, platformUrlByPid } = args;
  const out: SignalRow[] = [];

  // ── 遗漏（一期）──
  const omType: Record<string, string> = { number: 'number', zodiac: 'zodiac', color: 'color', head: 'head', tail: 'tail', wuxing: 'wuxing', size: 'size', parity: 'parity' };
  for (const o of omissions) {
    if (o.status === 'none') continue;
    const objectType = omType[o.category] ?? o.category;
    out.push({
      key: o.key, level: o.level, status: o.status, score: o.score,
      dimension: 'omission', dimensionLabel: '遗漏',
      objectLabel: o.displayValue, objectType, objectValue: o.value,
      valueText: `${o.current} 期`, thresholdText: `${o.threshold} 期`,
      ratio: Math.round((o.current / o.threshold) * 1000) / 10,
      advice: '追击关注',
      evidence: `平均 ${r1(o.average)} · 分位 ${o.percentile}%`,
      lastDate: o.lastDate,
      maxOmission: o.max,
      numbers: numsOf(numberMap, objectType, o.value),
      zodiacs: o.category === 'zodiac' ? [o.value] : undefined,
    });
  }

  // ── 平台连势 ──
  for (const s of streaks) {
    if (s.status === 'none') continue;
    const latest = latestByPid.get(s.id);
    const isHit = s.currentHit === true;
    // 覆盖生肖/号码 = 它本期预测（推荐）的生肖及展开号码；连中打反/连断跟随只是建议打法
    const objectValue = latest ? latest.content : '';
    const nums = objectValue ? numsOf(numberMap, 'zodiacs', objectValue) : [];
    out.push({
      key: `streak:${s.id}`, level: s.level, status: s.status, score: s.score,
      dimension: 'streak', dimensionLabel: '连势',
      objectLabel: `${s.platform} · ${s.channel}`,
      objectTypeLabel: s.type,
      objectType: 'zodiacs', objectValue,
      valueText: isHit ? `连中 ${s.current}` : `连断 ${s.current}`,
      thresholdText: `连中 ${s.thresholdHit} / 连断 ${s.thresholdMiss}`,
      ratio: Math.round((s.current / (isHit ? s.thresholdHit : s.thresholdMiss)) * 1000) / 10,
      advice: isHit ? '打反（连中过高，慎跟它推荐的肖）' : '跟随（买它推荐的肖）',
      evidence: `历史 ${s.maxHit}连中/${s.maxMiss}连断 · 命中率 ${(s.hitRate * 100).toFixed(1)}%`,
      lastDate: s.lastDate,
      maxOmission: null,
      currentHit: isHit,
      maxHit: s.maxHit,
      maxMiss: s.maxMiss,
      numbers: nums,
      zodiacs: objectValue ? ZODIAC_ORDER.filter((z) => objectValue.includes(z)) : [],
      platformUrl: platformUrlByPid?.get(s.id) ?? null,
      platformId: s.id,
      platformName: s.platform,
      channelName: s.channel,
    });
  }

  // ── 共识（极热/极冷）──
  for (const c of consensus) {
    if (c.status === 'none') continue;
    out.push({
      key: `consensus:${c.zodiac}`, level: c.level, status: c.status, score: c.score,
      dimension: 'consensus', dimensionLabel: '共识',
      objectLabel: c.zodiac, objectType: 'zodiac', objectValue: c.zodiac,
      valueText: `被荐 ${(c.ratio * 100).toFixed(1)}%`,
      thresholdText: c.kind === 'hot' ? `≥ ${c.threshold}%` : `≤ ${c.threshold}%`,
      ratio: c.kind === 'hot' ? Math.round((c.ratio * 100 / c.threshold) * 1000) / 10 : null,
      advice: c.kind === 'hot' ? '🔥 极热共识 · 大热验证' : '❄ 极冷共识 · 盲点爆冷',
      evidence: `被荐 ${c.recommend}/${c.total} 渠道`,
      lastDate: null,
      maxOmission: null,
      numbers: numsOf(numberMap, 'zodiac', c.zodiac),
      zodiacs: [c.zodiac],
    });
  }

  // ── 平台拐点 ──
  for (const t of turnings) {
    if (t.status === 'none') continue;
    const latest = latestByPid.get(t.pid);
    const nums = latest ? numsOf(numberMap, 'zodiacs', latest.content) : [];
    const isCliff = t.trend === 'cliff';
    out.push({
      key: `turning:${t.pid}`, level: t.level, status: t.status, score: t.score,
      dimension: 'turning', dimensionLabel: '拐点',
      objectLabel: `${t.platform} · ${t.channel}`,
      objectTypeLabel: t.type,
      objectType: 'zodiacs', objectValue: latest?.content ?? '',
      valueText: `${t.deviation > 0 ? '+' : ''}${Math.round(t.deviation * 10) / 10} %`,
      thresholdText: `${t.threshold} %`,
      ratio: Math.round((Math.abs(t.deviation) / t.threshold) * 1000) / 10,
      advice: isCliff ? '断崖：谨慎跟随 / 可打反' : '火热：跟随',
      evidence: `长期 ${(t.longRate * 100).toFixed(1)}% → 近10期 ${(t.rate10 * 100).toFixed(0)}%`,
      lastDate: t.lastDate,
      maxOmission: null,
      numbers: nums,
      zodiacs: (latest?.content ?? '').split('').filter((z) => ZODIAC_ORDER.includes(z)),
      platformUrl: platformUrlByPid?.get(t.pid) ?? null,
      platformId: t.pid,
      platformName: t.platform,
      channelName: t.channel,
    });
  }

  // ── 复合遗漏 ──
  for (const c of compounds) {
    if (c.status === 'none') continue;
    const comboValue = c.value.replace(' · ', '');
    out.push({
      key: c.key, level: c.level, status: c.status, score: c.score,
      dimension: 'compound', dimensionLabel: '复合',
      objectLabel: c.value, objectType: 'combo', objectValue: comboValue,
      valueText: `${c.current} 期`, thresholdText: `${c.threshold} 期`,
      ratio: Math.round((c.current / c.threshold) * 1000) / 10,
      advice: `追击组合（${c.numberCount} 码）`,
      evidence: `平均 ${r1(c.average)} · 分位 ${c.percentile}%`,
      lastDate: c.lastDate,
      maxOmission: c.max,
      numbers: c.numbers,
    });
  }

  // ── 位置遗漏 ──
  const posType: Record<string, string> = { '波色': 'color', '生肖': 'zodiac', '大小': 'size', '单双': 'parity' };
  for (const p of positions) {
    if (p.status === 'none') continue;
    out.push({
      key: p.key, level: p.level, status: p.status, score: p.score,
      dimension: 'calendar', dimensionLabel: '位置',
      objectLabel: `${p.position} · ${p.value}`,
      objectType: posType[p.attr] ?? p.attr, objectValue: p.value,
      valueText: `${p.current} 期`, thresholdText: `${p.threshold} 期`,
      ratio: Math.round((p.current / p.threshold) * 1000) / 10,
      advice: '位置关注',
      evidence: `平均 ${r1(p.average)}`,
      lastDate: p.lastDate,
      maxOmission: p.max,
      numbers: numsOf(numberMap, posType[p.attr] ?? p.attr, p.value),
      zodiacs: p.attr === '生肖' ? [p.value] : undefined,
    });
  }

  // ── 反向明灯（预测侧：命中率显著低于本类型基线的渠道，打反买它杀的肖）──
  for (const c of contrarians) {
    if (c.level === 'none') continue;
    // 信号总表只收「真正明灯」（n≥门槛且 Wilson 上界低于基线）；
    // 偏暗关注只留在「平台评测 → 反向明灯」里看。
    if (contrarianSignalsOnly && !c.lamp) continue;
    const latest = latestByPid.get(c.pid);
    const killed = latest?.killed ?? '';
    const nums = killed ? numsOf(numberMap, 'zodiacs', killed) : [];
    out.push({
      key: `contrarian:${c.pid}`, level: c.level, status: 'hit',
      score: smartScore(c.level, Math.abs(c.deviation), 10),
      dimension: 'contrarian', dimensionLabel: '明灯',
      objectLabel: `${c.platform} · ${c.channel}`,
      objectTypeLabel: c.type,
      objectType: 'zodiacs', objectValue: killed,
      valueText: `命中 ${(c.rate * 100).toFixed(1)}%`,
      thresholdText: `基线 ${(c.baseline * 100).toFixed(1)}%`,
      valueNum: Math.round(c.rate * 1000) / 10,
      thresholdNum: Math.round(c.baseline * 1000) / 10,
      inverse: true,
      ratio: c.baseline > 0 ? Math.round((c.rate / c.baseline) * 1000) / 10 : null,
      advice: '打反（明灯，买它杀的肖）',
      evidence: `偏离 ${c.deviation}pp · 样本 ${c.n}`,
      lastDate: null,
      maxOmission: null,
      numbers: nums,
      zodiacs: killed ? ZODIAC_ORDER.filter((z) => killed.includes(z)) : [],
      platformUrl: platformUrlByPid?.get(c.pid) ?? null,
      platformId: c.pid,
      platformName: c.platform,
      channelName: c.channel,
    });
  }

  // ── 月维度：本月特码未开出的肖（整行信号，覆盖号码=未开肖对应号码）──
  if (monthDraws.length) {
    const Z12 = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];
    const opened = new Set(monthDraws.map((d) => d.zodiac));
    const unopened = Z12.filter((z) => !opened.has(z));
    if (unopened.length) {
      const nums = [...new Set(unopened.flatMap((z) => numsOf(numberMap, 'zodiac', z)))];
      out.push({
        key: 'month:unopened', level: 'medium', status: 'watch', score: 55,
        dimension: 'month', dimensionLabel: '本月未开',
        objectLabel: `本月未开肖 ${unopened.length} 个`, objectType: 'zodiacs', objectValue: unopened.join(''),
        valueText: `${unopened.length} 个肖未开`, thresholdText: '—', ratio: null,
        advice: '本月特码尚未开出，关注回补',
        evidence: `本月已开 ${monthDraws.length} 期；未开：${unopened.join('、')}`,
        lastDate: null, maxOmission: null,
        numbers: nums, zodiacs: unopened,
      });
    }
  }
  // ── 重肖/重号 汇总（特码/特肖连续两期相同）：两条始终展示，级别随门槛（提醒/关注/未达）──
  for (const sm of repeatSummaries) {
    if (!sm.lastDate) continue;
    const th = sm.kind === '重肖' ? (patternThresholds?.summaryZodiac ?? 0)
      : sm.kind === '重号' ? (patternThresholds?.summaryNumber ?? 0)
      : sm.kind === '重波' ? (patternThresholds?.summaryColor ?? 0)
      : sm.kind === '重行' ? (patternThresholds?.summaryWuxing ?? 0)
      : sm.kind === '重单双' ? (patternThresholds?.summaryParity ?? 0)
      : sm.kind === '重大小' ? (patternThresholds?.summarySize ?? 0)
      : sm.kind === '重家野' ? (patternThresholds?.summaryJiaYe ?? 0)
      : sm.kind === '重号头' ? (patternThresholds?.summaryHead ?? 0)
      : (patternThresholds?.summaryTail ?? 0);
    const objName = sm.kind === '重肖' ? '汇总重肖（任意特肖）' : sm.kind === '重号' ? '汇总重号（任意特码）'
      : sm.kind === '重波' ? '汇总重波（任意特波色）' : sm.kind === '重行' ? '汇总重行（任意五行）'
      : sm.kind === '重单双' ? '汇总重单双（特码单双）' : sm.kind === '重大小' ? '汇总重大小（特码大小）'
      : sm.kind === '重家野' ? '汇总重家野（特肖家野）' : sm.kind === '重号头' ? '汇总重号头（特码头数）'
      : '汇总重号尾（特码尾数）';
    const hit = !!th && th > 0 && sm.gapNow >= th;
    const watch = !hit && !!th && th > 0 && sm.gapNow >= th * 0.8;
    out.push({
      key: `pattern:${sm.kind}`, level: hit ? 'high' : watch ? 'watch' : 'none', status: hit ? 'hit' : watch ? 'watch' : 'none', score: hit ? 70 : watch ? 45 : 20,
      dimension: 'pattern', dimensionLabel: `${sm.kind}汇总`,
      objectLabel: objName, objectType: 'text', objectValue: sm.kind,
      valueText: `距今未重 ${sm.gapNow} 期`, thresholdText: th > 0 ? `${th} 期` : '停用',
      ratio: th > 0 ? Math.round((sm.gapNow / th) * 100) : null,
      advice: hit ? `已达提醒门槛，关注近期出现${sm.kind}` : watch ? '接近门槛，留意' : '未达门槛，仅观察',
      evidence: `最近重 ${sm.lastVal}（${sm.lastDate}）· 上次重 ${sm.prevVal ?? '—'}（${sm.prevDate ?? '—'}）· 距今未重 ${sm.interval ?? '—'} 期 · 历史最大间隔 ${sm.maxGap ?? '—'} 期`,
      lastDate: sm.lastDate, maxOmission: sm.maxGap,
      numbers: [],
    });
  }
  // 月维度：本月特码落入覆盖号码的次数（生肖/波色/大小等对象统一按覆盖号码判定）
  for (const r of out) {
    r.monthHits = monthDraws.filter((d) => r.numbers.includes(d.num)).length;
  }
  return out.sort((a, b) => b.score - a.score || (b.ratio ?? 0) - (a.ratio ?? 0) || a.key.localeCompare(b.key));
}
