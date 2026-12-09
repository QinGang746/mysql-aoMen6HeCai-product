'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, InputAdornment, LinearProgress, MenuItem, Popover, Select, Switch, Tab, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import TuneOutlined from '@mui/icons-material/TuneOutlined';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import DayNav from '@/components/DayNav';
import { localToday } from '@/lib/dates';
import { useAuth } from '@/components/AuthProvider';
import { zodClass } from '@/components/Dash';
import { DEFAULT_GRADE_BOUNDS, type GradeBounds } from '@/lib/insights/signal';
import type { SignalRow } from '@/lib/insights/signalsTable';
import { PICKER_SX, RateCI, SampleBadge } from '@/components/insights/SmartBits';
import GaugeBar from '@/components/insights/GaugeBar';
import PlatformUrlLink from '@/components/PlatformUrlLink';
import ConsensusPanel from '@/components/insights/ConsensusPanel';
import TurningPanel from '@/components/insights/TurningPanel';
import CompoundPanel from '@/components/insights/CompoundPanel';
import BacktestPanel from '@/components/insights/BacktestPanel';
import CalendarPanel from '@/components/insights/CalendarPanel';
import SignalTablePanel from '@/components/insights/SignalTablePanel';
import PredictionHistoryDialog from '@/components/PredictionHistoryDialog';
import ShapePanel from '@/components/decision/ShapePanel';
import PatternPanel from '@/components/decision/PatternPanel';
import EvalPanel from '@/components/decision/EvalPanel';
import DailyPanel from '@/components/decision/DailyPanel';
import FavoritePanel from '@/components/decision/FavoritePanel';
import HealthPanel from '@/components/decision/HealthPanel';
import SpecialStatsPanel from '@/components/focus/SpecialStatsPanel';
import { COLOR_HEX, SOFT_HEX } from '@/lib/util';
import { ZODIAC_ORDER, colorOf } from '@/lib/lotteryMap';

type Level = 'high' | 'medium' | 'watch' | 'none';
type Status = 'hit' | 'watch' | 'none';
type NumberMeta = { number: number; label: string; color: string; zodiac: string; wuxing?: string };

type Omission = {
  key: string; category: string; categoryLabel: string; value: string; displayValue: string;
  current: number; average: number | null; max: number; ratio: number | null; percentile: number;
  sample: number; monthCount: number; lastDate: string | null; lastIssue: string | null;
  never: boolean; threshold: number; status: Status; level: Level; score: number;
  zodiac: string | null; color: string | null; relatedNumbers: string[]; numberCount: number; relation: string;
};
type Streak = {
  id: number; type: string; platform: string; channel: string; current: number;
  currentHit: boolean | null; averageHit: number | null; averageMiss: number | null;
  maxHit: number; maxMiss: number; maxHitDate: string | null; maxMissDate: string | null;
  hitRate: number; sample: number; lastDate: string; url?: string | null; active: boolean;
  thresholdHit: number; thresholdMiss: number; status: Status; level: Level; score: number;
};
type Rule = { key: string; group: 'omission' | 'streak' | 'consensus' | 'turning' | 'compound' | 'backtest' | 'contrarian' | 'pattern'; category: string | null; label: string; threshold: number; enabled: boolean; sortOrder: number };
type Defaults = { rules: { key: string; threshold: number; enabled: boolean }[]; sensitivity: string; gradeBounds: GradeBounds };
// 阈值单位：遗漏/连势/复合/位置按期，共识按占比，拐点按百分点，熔断按本金占比，明灯按样本条数，重肖重号按期
const ruleUnit = (r: Rule): string => {
  if (r.group === 'consensus') return '%';
  if (r.group === 'turning') return '百分点';
  if (r.group === 'backtest') return '%';
  if (r.group === 'contrarian') return r.key === 'contrarian.signalsOnly' ? '开/关' : '条';
  if (r.group === 'pattern') return '期';
  return '期';
};

// 规则标题过长时：截取括号前的短标题，括号内的说明放到 hover icon；单位型括号（%、期、条等）保留原文
function splitRuleLabel(label: string): { title: string; desc: string } {
  const m = label.match(/^(.+?)[（(]([^）)]{6,})[）)]\s*$/);
  if (!m) return { title: label, desc: '' };
  return { title: m[1].trim(), desc: m[2].trim() };
}
type Data = {
  latest: string | null; issue: string | null; month: string; drawCount: number;
  days: { date: string; count: number; issue: string }[]; minDate: string | null;
  issueMap: Record<string, string>; until: string;
  lunarYear: number | null; mapZodiac: string | null; numberMap: NumberMeta[];
  monthDraws: { date: string; issue: string; num: number; zodiac: string; color: string }[];
  rules: Rule[]; sensitivity: string; omissions: Omission[]; streaks: Streak[];
  summary: { high: number; medium: number; watch: number; omissionHit: number; streakHit: number; totalSignals: number };
  bestHit: Streak | null; bestMiss: Streak | null; generatedAt: string;
};

const SENSITIVITY_OPTIONS = [
  { key: 'low', label: '严格' },
  { key: 'standard', label: '标准' },
  { key: 'high', label: '敏锐' },
] as const;

// 规则按所属 Tab 分组展示：每条规则只影响自己 Tab 的触发
const RULE_GROUP_ORDER: Rule['group'][] = ['omission', 'streak', 'consensus', 'turning', 'compound', 'contrarian', 'pattern', 'backtest'];
const RULE_GROUP_META: Record<Rule['group'], { title: string; hint: string }> = {
  omission: { title: '遗漏信号', hint: '「遗漏信号」Tab' },
  streak: { title: '平台连势', hint: '「平台连势」Tab' },
  consensus: { title: '生肖共识', hint: '「生肖共识」Tab 极热/极冷判定' },
  turning: { title: '平台拐点', hint: '「平台拐点」Tab' },
  compound: { title: '复合遗漏', hint: '「复合遗漏」Tab + 回测追击基线' },
  contrarian: { title: '反向明灯', hint: '「平台评测」Tab 明灯判定样本门槛' },
  pattern: { title: '重肖重号', hint: '「重肖重号」Tab 重肖/重号 距今未重提醒门槛' },
  backtest: { title: '策略回测', hint: '「策略回测」Tab 倍投熔断红线' },
};

const RULE_HINTS: Record<string, string> = {
  'streak.hit': '全局兜底：某类型没有单独配置「连中」阈值、或该类型规则被停用时，才使用这条。优先级低于各类型规则。',
  'streak.miss': '全局兜底：某类型没有单独配置「连断」阈值、或该类型规则被停用时，才使用这条。优先级低于各类型规则。',
};

// 视图分类：顶部一级 = 信号总表 + 4 大类（开奖侧/预测侧/信号侧/工具侧），类内二级 Tab。
// 预测决策已并入本页；分类仅前端视觉分组，每个视图仍按各自权限码单独授权。
type CatKey = 'signals' | 'draw' | 'predict' | 'signal' | 'tool';
const CATEGORIES: { key: CatKey; label: string }[] = [
  { key: 'signals', label: '信号总表' },
  { key: 'draw', label: '开奖侧' },
  { key: 'predict', label: '预测侧' },
  { key: 'signal', label: '信号侧' },
  { key: 'tool', label: '工具侧' },
];

type ViewKey =
  | 'signals' | 'omission' | 'compound' | 'repeat' | 'calendar' | 'shape' | 'special'
  | 'streak' | 'consensus' | 'turning' | 'eval'
  | 'daily' | 'backtest' | 'favorite' | 'health';

// perms 为「任一满足即可见」；平台评测仍为合并视图，号码形态已拆为「重肖重号」+「号码对」
const VIEWS: { key: ViewKey; label: string; cat: CatKey; perms: string[] }[] = [
  { key: 'signals', label: '信号总表', cat: 'signals', perms: ['system.insights.signals'] },
  { key: 'omission', label: '遗漏信号', cat: 'draw', perms: ['system.insights.omission'] },
  { key: 'compound', label: '复合遗漏', cat: 'draw', perms: ['system.insights.compound'] },
  { key: 'repeat', label: '重肖重号', cat: 'draw', perms: ['system.decision.pattern'] },
  { key: 'calendar', label: '日历效应', cat: 'draw', perms: ['system.insights.calendar'] },
  { key: 'special', label: '特码统计', cat: 'draw', perms: ['system.insights.calendar'] },
  { key: 'shape', label: '号码对', cat: 'draw', perms: ['system.decision.cooccur'] },
  { key: 'streak', label: '平台连势', cat: 'predict', perms: ['system.insights.streak'] },
  { key: 'consensus', label: '生肖共识', cat: 'predict', perms: ['system.insights.consensus'] },
  { key: 'turning', label: '平台拐点', cat: 'predict', perms: ['system.insights.turning'] },
  { key: 'eval', label: '平台评测', cat: 'predict', perms: ['system.decision.contrarian', 'system.decision.kill'] },
  { key: 'daily', label: '信号日报', cat: 'signal', perms: ['system.decision.daily'] },
  { key: 'backtest', label: '策略回测', cat: 'signal', perms: ['system.insights.backtest'] },
  { key: 'favorite', label: '自选收藏', cat: 'tool', perms: ['system.decision.favorite'] },
  { key: 'health', label: '数据健康', cat: 'tool', perms: ['system.decision.health'] },
];
const VIEW_BY_KEY = Object.fromEntries(VIEWS.map((v) => [v.key, v])) as Record<ViewKey, (typeof VIEWS)[number]>;
const SETTINGS_PERM = 'system.insights.settings';

const LEVEL: Record<Level, { label: string; color: string; bg: string }> = {
  high: { label: '强提醒', color: '#a1262b', bg: '#fde0e0' },
  medium: { label: '提醒', color: '#9a6200', bg: '#fdf0cf' },
  watch: { label: '关注中', color: '#2f5f9f', bg: '#e4edf8' },
  none: { label: '正常', color: '#6b7788', bg: '#eef1f5' },
};

function LevelTag({ level }: { level: Level }) {
  const m = LEVEL[level];
  return <span className="ins-tag" style={{ color: m.color, background: m.bg }}>{m.label}</span>;
}

function StreakStatusTag({ item }: { item: Streak }) {
  if (item.status === 'none' && item.maxHit >= item.thresholdHit) {
    return <span className="ins-tag" style={{ color: '#6b4fa0', background: '#f1eafb' }}>历史极值</span>;
  }
  return <LevelTag level={item.level} />;
}

function NumberChip({ label }: { label: string }) {
  // 全站统一波色浅色系（与信号总表覆盖号码列一致）
  const s = SOFT_HEX[colorOf(Number(label))];
  return <span className="ins-num-chip" style={{ background: s?.bg ?? '#dfe3e8', color: s?.fg ?? '#3b4656' }}>{label}</span>;
}

function RelatedCell({ item }: { item: Omission }) {
  if (item.category === 'number') {
    // 波色字按红蓝绿着色（如 “虎 · 蓝波” 的“蓝波”）
    return <span className="ins-rel">{item.zodiac ?? '—'} · <span style={{ color: SOFT_HEX[item.color ?? '']?.fg ?? '#5f6b7a' }}>{item.color ?? '—'}波</span></span>;
  }
  if (!item.relatedNumbers.length) return <span className="ins-muted">—</span>;
  if (item.relatedNumbers.length <= 10) {
    return <span className="ins-num-chips">{item.relatedNumbers.map((n) => <NumberChip key={n} label={n} />)}</span>;
  }
  return (
    <Tooltip title={item.relatedNumbers.join('、')}>
      <span className="ins-rel">{item.numberCount} 个号码</span>
    </Tooltip>
  );
}

function NumberMapDialog({ open, onClose, data }: { open: boolean; onClose: () => void; data: Data }) {
  const numberMap = data.numberMap ?? [];
  const groups = ZODIAC_ORDER.map((z) => ({ zodiac: z, items: numberMap.filter((x) => x.zodiac === z) }));
  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>
        号码 · 波色 · 生肖对照
        <span className="ins-dialog-sub">农历 {data.lunarYear ?? '—'} · {data.mapZodiac ?? '—'}年</span>
      </DialogTitle>
      <DialogContent dividers>
        <Alert severity="info" sx={{ py: 0.25, mb: 1.5, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
          1、13、25、37、49 属于当年生肖：今年是 <b>{data.mapZodiac ?? '—'}年</b>，所以 <b>{data.mapZodiac ?? '—'}有 5 个号码</b>，其余生肖各 4 个。波色按固定号码表计算；跨春节后生肖会按新的农历年重新对应。
        </Alert>
        <div className="map-legend">
          {(['红', '蓝', '绿'] as const).map((c) => (
            <span key={c}><i style={{ background: COLOR_HEX[c] }} />{c}波</span>
          ))}
          <span className="ins-muted">号码下方小字 = 生肖</span>
        </div>
        <div className="map-grid">
          {numberMap.map((x) => (
            <div key={x.number} className="map-cell" style={{ borderColor: `${COLOR_HEX[x.color]}55` }}>
              <span className="map-cell-num" style={{ background: SOFT_HEX[x.color]?.bg, color: SOFT_HEX[x.color]?.fg }}>{x.label}</span>
              <span className="map-cell-zod">{x.zodiac}</span>
            </div>
          ))}
        </div>
        <h3 className="map-title">按生肖查看</h3>
        <div className="map-zod-grid">
          {groups.map((g) => (
            <div key={g.zodiac} className={`map-zod-row ${g.zodiac === data.mapZodiac ? 'year' : ''}`}>
              <span className={`zbar-lbl ${zodClass(g.zodiac)}`} style={{ width: 30, height: 24, lineHeight: '24px', fontSize: 13 }}>{g.zodiac}</span>
              <span className="map-zod-count">{g.items.length} 码</span>
              <span className="ins-num-chips">
                {g.items.map((x) => <NumberChip key={x.number} label={x.label} />)}
              </span>
            </div>
          ))}
        </div>
      </DialogContent>
      <DialogActions>
        <Button size="small" onClick={onClose}>关闭</Button>
      </DialogActions>
    </Dialog>
  );
}

function ValueBadge({ item }: { item: Omission }) {
  let bg: string | undefined = '#eef1f5';
  let color = '#2f3a4a';
  // 波色/号码：全站统一波色浅色系（浅底深字）
  if (item.category === 'color') { bg = SOFT_HEX[item.value]?.bg; color = SOFT_HEX[item.value]?.fg ?? '#fff'; }
  if (item.category === 'number') { bg = SOFT_HEX[item.color ?? '']?.bg ?? '#eef1f5'; color = SOFT_HEX[item.color ?? '']?.fg ?? '#2f3a4a'; }
  // 生肖：与其他分类同一药丸规格，淡底深字保留家/野语义（旧 zbar-lbl 大方块在表格里过重）
  if (item.category === 'zodiac') {
    return <span className={`ins-value ins-value-zod ${zodClass(item.value)}`}>{item.value}</span>;
  }
  return <span className="ins-value" style={{ background: bg, color }}>{item.displayValue}</span>;
}

function pct(x: number, digits = 1) { return `${(x * 100).toFixed(digits)}%`; }
function ratioText(x: number | null) { return x == null ? '—' : `${x.toFixed(2)} 倍`; }

export default function InsightsPage() {
  const { user, permissions } = useAuth();
  const [reload, setReload] = useState(0);
  // 时间回放：'' = 全部历史；'YYYY-MM-DD' = 截至该日（含）的历史状态
  const [until, setUntil] = useState('');
  // 日期选择在顶部按钮（号码对照前），点击弹出 DayNav 浮层；选择逻辑不变
  const [timeAnchor, setTimeAnchor] = useState<HTMLElement | null>(null);
  const [openYm, setOpenYm] = useState<string | null>(null);
  // 回本测算折叠（默认收起，展开时成本/盈利口径一目了然；收起时金额仍联动信号列表）
  const [calcOpen, setCalcOpen] = useState(false);
  // 信号总表勾选与方案篮测算：授予「信号总表」Tab 即可使用，单独授「方案篮」也放行
  const canBasket = permissions.includes('system.decision.basket') || permissions.includes('system.insights.signals');
  // 方案篮勾选：selKeys 受控主表勾选列；basketSel 由主表上报的选中行（供并集测算）
  const [selKeys, setSelKeys] = useState<Set<string>>(new Set());
  const [basketSel, setBasketSel] = useState<SignalRow[]>([]);
  // 切换时间 / 刷新 / 保存阈值后，信号总表默认取消勾选（数据口径已变化，避免沿用旧勾选）
  useEffect(() => {
    setSelKeys(new Set());
    setBasketSel([]);
  }, [until, reload]);
  const { data, loading, error } = useApi<Data>(`/api/system/insights?r=${reload}&until=${until}`);
  const [tab, setTab] = useState<ViewKey>('signals');
  const [showAll, setShowAll] = useState(false);
  // 平台连势筛选：预测类型多选 + 当前连势（连中 / 连断）
  const [streakTypes, setStreakTypes] = useState<string[]>([]);
  const [streakKind, setStreakKind] = useState<'all' | 'hit' | 'miss'>('all');
  const [cat, setCat] = useState('all');
  const [level, setLevel] = useState<'all' | Level>('all');
  const [q, setQ] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hist, setHist] = useState<{ id: number; platform: string; channel: string } | null>(null);
  // 历史回放（选了截至日期）时默认展示全部渠道，避免只因未达阈而被隐藏
  useEffect(() => { if (until) setShowAll(true); }, [until]);
  const [mapOpen, setMapOpen] = useState(false);
  const [draft, setDraft] = useState<Rule[]>([]);
  const [draftSens, setDraftSens] = useState<string>('standard');
  const [draftBounds, setDraftBounds] = useState<GradeBounds>(DEFAULT_GRADE_BOUNDS);
  // 打开设置时拉到接口返回的「代码内置默认值」，供「恢复默认配置」使用
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [copyTip, setCopyTip] = useState('');

  const isSuper = user?.role === 'super_admin';
  // 权限过滤：视图任一权限满足即可见；分类按可见视图聚合；失权自动切到第一个可用视图
  const allowedViews = useMemo(
    () => VIEWS.filter((v) => v.perms.some((p) => permissions.includes(p))),
    [permissions],
  );
  const currentCat: CatKey = VIEW_BY_KEY[tab]?.cat ?? 'signals';
  const allowedCats = CATEGORIES.filter((c) => allowedViews.some((v) => v.cat === c.key));
  const subViews = allowedViews.filter((v) => v.cat === currentCat && v.key !== 'signals');
  const canSettings = permissions.includes(SETTINGS_PERM);
  useEffect(() => {
    if (allowedViews.length && !allowedViews.some((v) => v.key === tab)) {
      setTab(allowedViews[0].key);
    }
  }, [allowedViews, tab]);
  // 支持 ?tab=xxx 直达指定视图（「导出全部 Tab」按视图逐个渲染时使用）
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab') as ViewKey | null;
    if (t && allowedViews.some((v) => v.key === t)) setTab(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedViews.length]);
  const pickCat = (cat: CatKey) => {
    setQ('');
    if (cat === 'signals') { setTab('signals'); return; }
    const first = allowedViews.find((v) => v.cat === cat);
    if (first) setTab(first.key);
  };
  // ── 回本测算（号码口径）：覆盖码数 = 勾选信号号码并集；命中时只有 1 注中奖，其余覆盖注全输 ──
  const [calcInput, setCalcInput] = useState({ unit: 10, loss: 1000, odds: 47, gross: true });

  // 方案篮：勾选信号覆盖号码并集去重 → 合成测算（与单对象左右对比）
  const basketUnion = useMemo(() => {
    const s = new Set<string>();
    for (const r of basketSel) for (const n of r.numbers) s.add(n);
    return [...s].sort((a, b) => Number(a) - Number(b));
  }, [basketSel]);
  const basketN = basketUnion.length;
  const basketCost = basketN * calcInput.unit;
  const basketHitRate = basketN ? (basketN / 49) * 100 : null;
  // 命中返还 = 单注 × 赔率（含本金）或 单注 ×（赔率+1）（不含本金）；净收益再扣全部覆盖成本
  // 未勾选信号时按「1 注基准」计算（覆盖成本 1 注），避免命中净收益/回本单注整块显示 —；勾选后按实际覆盖码数
  const calcEffCodes = Math.max(basketN, 1);
  const calcWinPayout = calcInput.unit * (calcInput.gross ? calcInput.odds : calcInput.odds + 1);
  const calcWinNet = calcWinPayout - calcEffCodes * calcInput.unit;
  const calcTarget = calcWinNet - calcInput.loss;
  // 回本单注：净收益需覆盖历史亏损 → loss ÷ (赔率 − 覆盖码数)；分母 ≤ 0 时数学上无法回本
  const calcBreakEvenDenom = (calcInput.gross ? calcInput.odds : calcInput.odds + 1) - calcEffCodes;
  const calcBreakEvenUnit = calcBreakEvenDenom > 0 ? calcInput.loss / calcBreakEvenDenom : null;
  // 复制回本测算当前覆盖号码（逗号分隔）
  // 兼容非 HTTPS / 内网 IP：navigator.clipboard 不可用时回退 textarea + execCommand
  const copyBasketNumbers = async () => {
    if (!basketUnion.length) return;
    const text = basketUnion.join(',');
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch { /* 继续走回退 */ }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        ok = document.execCommand('copy');
        ta.remove();
      } catch { ok = false; }
    }
    setCopyTip(ok ? '已复制' : '复制失败');
    setTimeout(() => setCopyTip(''), 1600);
  };

  useEffect(() => {
    if (!data) return;
    setCat((v) => (v === 'all' || data.omissions.some((x) => x.category === v) ? v : 'all'));
  }, [data]);

  const categories = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of data?.omissions ?? []) m.set(x.category, x.categoryLabel);
    return [...m.entries()];
  }, [data]);

  const visibleOmissions = useMemo(() => {
    const keyword = q.trim();
    return (data?.omissions ?? []).filter((x) => {
      if (!showAll && x.status === 'none') return false;
      if (cat !== 'all' && x.category !== cat) return false;
      if (level !== 'all' && x.level !== level) return false;
      if (keyword && !`${x.categoryLabel}${x.displayValue}${x.lastDate ?? ''}`.includes(keyword)) return false;
      return true;
    });
  }, [data, showAll, cat, level, q]);

  const streakTypeOptions = useMemo(
    () => [...new Set((data?.streaks ?? []).map((s) => s.type))],
    [data],
  );
  const visibleStreaks = useMemo(() => {
    const keyword = q.trim();
    return (data?.streaks ?? []).filter((x) => {
      // 默认只显示当前连势达到/接近阈值的渠道；历史极值渠道需点「显示全部渠道」查看
      if (!showAll && x.status === 'none') return false;
      if (level !== 'all' && x.level !== level) return false;
      if (streakTypes.length && !streakTypes.includes(x.type)) return false;
      if (streakKind === 'hit' && !x.currentHit) return false;
      if (streakKind === 'miss' && x.currentHit) return false;
      if (keyword && !`${x.platform}${x.channel}${x.type}`.includes(keyword)) return false;
      return true;
    });
  }, [data, showAll, level, q, streakTypes, streakKind]);

  // 回本测算右侧：本月特码缩略（与重点推荐·特码统计同口径，当前月已开奖特码）
  const monthDrawsMini = data?.monthDraws ?? [];
  const monthZodiacCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of monthDrawsMini) m.set(d.zodiac, (m.get(d.zodiac) ?? 0) + 1);
    return m;
  }, [monthDrawsMini]);
  const monthUnopened = ZODIAC_ORDER.filter((z) => !monthZodiacCount.has(z));
  const maxMonthZodiac = Math.max(1, ...monthZodiacCount.values());

  // 打开设置时拉取超管配置接口（含最新规则、灵敏度、档位边界、内置默认值）；失败回退页面数据
  const openSettings = async () => {
    const fallbackRules = (data?.rules ?? []).map((r) => ({ ...r }));
    const fallbackSens = data?.sensitivity ?? 'standard';
    setDraft(fallbackRules);
    setDraftSens(fallbackSens);
    setDraftBounds(DEFAULT_GRADE_BOUNDS);
    setDefaults(null);
    setSaveErr('');
    setSaveNotice('');
    setSettingsOpen(true);
    try {
      const r = await fetch('/api/system/insights/rules');
      const d = await r.json();
      if (r.ok && !d.error) {
        // 接口返回 DB 行（snake_case），映射为页面 Rule 结构再入 draft
        const mapped: Rule[] = (d.rules as any[]).map((x) => ({
          key: x.rule_key ?? x.key,
          group: (x.rule_group ?? x.group) as Rule['group'],
          category: x.category ?? null,
          label: x.label,
          threshold: Number(x.threshold),
          enabled: x.enabled === 1 || x.enabled === true,
          sortOrder: Number(x.sort_order ?? x.sortOrder ?? 0),
        }));
        const sens = d.sensitivity ?? 'standard';
        const bounds = (d.gradeBounds as GradeBounds) ?? DEFAULT_GRADE_BOUNDS;
        setDraft(mapped);
        setDraftSens(sens);
        setDraftBounds(bounds);
        setDefaults((d.defaults as Defaults) ?? null);
      }
    } catch { /* 保留回退值 */ }
  };

  // 恢复默认配置：只在草稿层还原为代码内置默认值，仍需点「保存并重算」才落库
  const resetDraft = () => {
    if (!defaults) {
      setSaveErr('默认配置未加载，请关闭弹窗后重试');
      return;
    }
    const map = new Map(defaults.rules.map((x) => [x.key, x]));
    setDraft((xs) => xs.map((r) => {
      const d = map.get(r.key);
      return d ? { ...r, threshold: d.threshold, enabled: d.enabled } : r;
    }));
    setDraftSens(defaults.sensitivity);
    setDraftBounds(defaults.gradeBounds);
    setSaveErr('');
    setSaveNotice('');
  };

  // 存为默认值：把当前弹窗草稿保存为「恢复默认配置」使用的默认快照，不改变当前生效阈值
  const saveAsDefault = async () => {
    setSavingDefault(true);
    setSaveErr('');
    setSaveNotice('');
    try {
      const r = await fetch('/api/system/insights/rules/defaults', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rules: draft.map((x) => ({ key: x.key, threshold: x.threshold, enabled: x.enabled })),
          sensitivity: draftSens,
          gradeBounds: draftBounds,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      setDefaults((d.defaults as Defaults) ?? {
        rules: draft.map((x) => ({ key: x.key, threshold: x.threshold, enabled: x.enabled })),
        sensitivity: draftSens,
        gradeBounds: draftBounds,
      });
      setSaveNotice('已保存为默认值：以后点「恢复默认配置」会还原到这套配置');
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingDefault(false);
    }
  };

  const saveRules = async () => {
    setSaving(true);
    setSaveErr('');
    try {
      const r = await fetch('/api/system/insights/rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rules: draft.map((x) => ({ key: x.key, threshold: x.threshold, enabled: x.enabled })),
          sensitivity: draftSens,
          gradeBounds: draftBounds,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      setSettingsOpen(false);
      setReload((x) => x + 1);
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (error && !data) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Box sx={{ p: 5, textAlign: 'center' }}><CircularProgress /></Box>;
  if (!data.latest) return <Alert severity="info">暂无开奖数据，无法生成重点关注。</Alert>;

  return (
    <div className={`ins-page sys-ins-page${tab === 'signals' ? ' sig-mode' : ''}`}>
      <span data-export-scope style={{ display: 'none' }}>
        最新开奖 {data.latest}{data.issue ? `（第 ${data.issue} 期）` : ''} · 农历 {data.lunarYear ?? '—'} {data.mapZodiac ?? '—'}年 · {VIEW_BY_KEY[tab]?.label ?? ''} · 已分析 {data.drawCount} 期
      </span>
      <div className="ins-head">
        <div>
          <Typography component="h1" className="ins-title">重点关注 <span>数据雷达 · 系统版</span></Typography>
          <Typography className="ins-sub">
            【只看特码 · 最新 <b>{data.latest}</b>{data.issue ? `（第 ${data.issue} 期）` : ''} · 已分析 <b>{data.drawCount}</b> 期】
          </Typography>
        </div>
        <div className="ins-head-actions">
          <span className="ins-updated">刷新于 {new Date(data.generatedAt).toLocaleTimeString('zh-CN', { hour12: false })}</span>
          <Button size="small" variant="outlined" startIcon={<CalendarMonthOutlined />} onClick={(e) => setTimeAnchor(e.currentTarget)}
            sx={{ height: 30, fontSize: 12, ...(until ? { borderColor: '#4f7fc0', color: '#4f7fc0' } : {}) }}>
            {until ? `截至 ${until.slice(5)}${data.issueMap?.[until] ? ` · ${data.issueMap[until]}期` : ''}` : '全部日期'}
          </Button>
          <Popover open={Boolean(timeAnchor)} anchorEl={timeAnchor} onClose={() => setTimeAnchor(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            slotProps={{ paper: { sx: { p: 1, width: 236, maxHeight: '72vh', overflow: 'auto' } } }}>
            {until && (
              <button type="button" className="ins-link" style={{ fontSize: 11, display: 'block', padding: '0 4px 6px' }}
                onClick={() => { setUntil(''); setTimeAnchor(null); }}>
                回全部 · 截至 {until}
              </button>
            )}
            <div className="sys-time-list sys-time-pop">
              <DayNav
                data={{
                  minDate: data.minDate,
                  counts: Object.fromEntries((data.days ?? []).map((x) => [x.date, x.count])),
                  issueMap: data.issueMap ?? {},
                }}
                date={until || localToday()}
                openYm={openYm ?? (data.days?.[0]?.date.slice(0, 7) ?? null)}
                today={localToday()}
                onPick={(d) => { setOpenYm(d.slice(0, 7)); setUntil(d); setTimeAnchor(null); }}
                onToggle={setOpenYm}
              />
            </div>
          </Popover>
          <Button size="small" variant="outlined" onClick={() => setMapOpen(true)} sx={{ height: 30, fontSize: 12 }}>号码对照</Button>
          {canSettings && <Button size="small" variant="outlined" startIcon={<TuneOutlined />} onClick={openSettings} sx={{ height: 30, fontSize: 12 }}>阈值设置</Button>}
          <Button size="small" variant="outlined" startIcon={<RefreshOutlined />} onClick={() => setReload((x) => x + 1)} sx={{ height: 30, fontSize: 12 }}>刷新</Button>
        </div>
      </div>

      {/* 一级：信号总表 + 4 大类 */}
      <div className="ins-tabs">
        <Tabs value={currentCat} onChange={(_, v) => pickCat(v as CatKey)} variant="scrollable" scrollButtons="auto"
          sx={{
            minHeight: 34, '& .MuiTabs-indicator': { height: 3, bgcolor: '#4f7fc0' },
            '& .MuiTab-root': { minHeight: 34, minWidth: 0, py: 0, px: 2.5, fontSize: 13.5, fontWeight: 600, color: '#5f6b7a', bgcolor: '#f3f5f8', borderRadius: '7px 7px 0 0', mr: 0.5, textTransform: 'none' },
            '& .MuiTab-root.Mui-selected': { color: '#fff', fontWeight: 700, bgcolor: '#4f7fc0' },
          }}>
          {allowedCats.map((c) => <Tab key={c.key} value={c.key} label={c.label} />)}
        </Tabs>
      </div>
      {/* 二级：当前大类下的视图（信号总表无二级） */}
      {currentCat !== 'signals' && subViews.length > 0 && (
        <div className="ins-subtabs">
          <Tabs value={tab} onChange={(_, v) => { setTab(v as ViewKey); setQ(''); }} variant="scrollable" scrollButtons="auto"
            sx={{
              minHeight: 28, '& .MuiTabs-indicator': { height: 2, bgcolor: '#7fa3d4' },
              '& .MuiTab-root': { minHeight: 28, minWidth: 0, py: 0, px: 1.75, fontSize: 12.5, fontWeight: 400, color: '#6b7788', textTransform: 'none' },
              '& .MuiTab-root.Mui-selected': { color: '#2f5fa8', fontWeight: 600 },
            }}>
            {subViews.map((v) => <Tab key={v.key} value={v.key} label={v.label} />)}
          </Tabs>
        </div>
      )}

      <div className="ins-layout sys-layout">
        <div className="ins-main">
          {tab === 'signals' && (
            <>
              <section className="ins-card sys-calc" data-no-export>
                <div className="ins-card-head">
                  <h2>回本测算</h2>
                  {!calcOpen && (
                    <span className="ins-muted">
                      单注 ¥{calcInput.unit} · 赔率 1:{calcInput.odds} · 已选 {basketSel.length} 条 · 覆盖 {basketN} 码
                    </span>
                  )}
                  <button className={`ins-toggle ${calcOpen ? 'on' : ''}`} onClick={() => setCalcOpen((x) => !x)} style={{ marginLeft: 'auto', flex: 'none' }}>
                    {calcOpen ? '收起 ▴' : '展开 ▾'}
                  </button>
                </div>
                {calcOpen && (<div className="roi-two"><div className="roi-left">
                <div style={{ fontSize: 12.5, fontWeight: 600, color: '#2f3a4a', marginBottom: 4 }}>回本测算</div>
                <div className="sys-calc-bar">
                  <label className="sys-calc-item"><span>单注</span>
                    <div className="ins-field-box" style={{ width: 104, height: 30 }}><i>¥</i><input type="number" min="0" value={calcInput.unit} onChange={(e) => setCalcInput({ ...calcInput, unit: Number(e.target.value) || 0 })} /></div>
                  </label>
                  <label className="sys-calc-item"><span>历史亏损</span>
                    <div className="ins-field-box" style={{ width: 112, height: 30 }}><i>¥</i><input type="number" min="0" value={calcInput.loss} onChange={(e) => setCalcInput({ ...calcInput, loss: Number(e.target.value) || 0 })} /></div>
                  </label>
                  <label className="sys-calc-item"><span>赔率</span>
                    <div className="ins-field-box" style={{ width: 88, height: 30 }}><i>1:</i><input type="number" min="0" step="0.1" value={calcInput.odds} onChange={(e) => setCalcInput({ ...calcInput, odds: Number(e.target.value) || 0 })} /></div>
                  </label>
                  <label className="sys-calc-item"><input type="checkbox" checked={calcInput.gross} onChange={(e) => setCalcInput({ ...calcInput, gross: e.target.checked })} />含本金</label>
                  {canBasket && <button className={`ins-toggle ${basketSel.length ? "on" : ""}`} onClick={() => { setSelKeys(new Set()); setBasketSel([]); }} disabled={!basketSel.length}>清空勾选</button>}
                  <button className="ins-toggle" onClick={() => { void copyBasketNumbers(); }} disabled={!basketUnion.length}>{copyTip || '复制号码'}</button>
                  <span className="sys-calc-cov">已选 <b>{basketSel.length}</b> 条信号 · 覆盖 <b>{basketN}</b> 码（勾选号码并集去重）</span>
                </div>
                <div className="sys-calc-line">
                  <span>覆盖码数 <b>{basketN}</b></span>
                  <span>每期投入 <b>{basketN ? `¥${basketCost}` : "—"}</b></span>
                  <span>命中净收益 <b style={{ color: calcWinNet == null ? undefined : calcWinNet > 0 ? "#2e7d5b" : calcWinNet < 0 ? "#b23a3a" : "#8a94a3" }}>{calcWinNet == null ? "—" : `¥${calcWinNet.toFixed(0)}`}</b></span>
                  <span>扣历史亏损后 <b style={{ color: calcTarget == null ? undefined : calcTarget > 0 ? "#2e7d5b" : calcTarget < 0 ? "#b23a3a" : "#8a94a3" }}>{calcTarget == null ? "—" : `¥${calcTarget.toFixed(0)}`}</b></span>
                  <span>回本单注 <b>{basketN === 0 ? "—" : calcBreakEvenUnit == null ? "无法回本" : `¥${calcBreakEvenUnit.toFixed(2)}`}</b></span>
                  <span>命中概率 <b>{basketHitRate == null ? "—" : `${basketHitRate.toFixed(1)}%`}</b></span>
                </div>
                {basketUnion.length > 0 && (
                  <div style={{ margin: "4px 0" }}>
                    <span className="ins-num-chips">
                      {basketUnion.map((n) => <span key={n} className="ins-num-chip" style={{ background: SOFT_HEX[colorOf(Number(n))]?.bg ?? "#dfe3e8", color: SOFT_HEX[colorOf(Number(n))]?.fg ?? "#3b4656" }}>{n}</span>)}
                    </span>
                  </div>
                )}
                {canBasket && basketSel.length === 0 && (
                  <div className="ins-muted" style={{ margin: "4px 0", fontSize: 12 }}>👇 在下方「信号总表」勾选信号（左侧勾选列），自动合成覆盖号码与测算。命中概率 = 码数÷49（纯数学）；命中净收益已扣全部覆盖成本。</div>
                )}
                </div>
                {/* 右侧：本月特码（31 格全展示）+ 12 生肖统计，两个独立小区块 */}
                <div className="roi-right">
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, marginBottom: 4, flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 12, color: '#2f3a4a' }}>本月特码</b>
                    <span className="ins-muted" style={{ fontSize: 10 }}>{data.month} · {monthDrawsMini.length} 期</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 2 }}>
                    {Array.from({ length: 32 }, (_, i) => {
                      const d = monthDrawsMini[i];
                      if (!d) return <div key={i} style={{ height: 38, border: '1px dashed #d5dce8', borderRadius: 4 }} />;
                      return (
                        <Tooltip key={d.date} title={`${d.date} 第${d.issue}期 · ${d.zodiac}`}>
                          <div style={{ position: 'relative', height: 38, border: '1px solid #dde3ec', borderRadius: 4, background: '#fff', textAlign: 'center', paddingTop: 1 }}>
                            <span style={{ position: 'absolute', left: 1, top: 0, fontSize: 7, color: '#9aa5b5', lineHeight: 1 }}>{i + 1}</span>
                            <div style={{
                              width: 18, height: 18, margin: '2px auto 0', borderRadius: '50%',
                              background: COLOR_HEX[d.color] ?? '#999', color: '#fff',
                              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 700,
                            }}>{String(d.num).padStart(2, '0')}</div>
                            <div style={{ fontSize: 9, lineHeight: 1.25, color: '#4a5563' }}>{d.zodiac}</div>
                          </div>
                        </Tooltip>
                      );
                    })}
                  </div>
                </div>
                <div className="roi-right">
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, marginBottom: 4, flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 12, color: '#2f3a4a' }}>12 生肖统计</b>
                    <span style={{ fontSize: 10, color: monthUnopened.length ? '#b45f06' : '#8a94a3' }}>{monthUnopened.length ? `${monthUnopened.length} 个未开` : '全部已开'}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 3 }}>
                    {ZODIAC_ORDER.map((z) => {
                      const n = monthZodiacCount.get(z) ?? 0;
                      return (
                        <div key={z} style={{
                          position: 'relative', overflow: 'hidden', textAlign: 'center', borderRadius: 4, padding: '3px 0',
                          border: `1px solid ${n ? '#dde3ec' : '#f2b366'}`, background: n ? '#fff' : '#fff1de',
                        }}>
                          <span style={{ position: 'absolute', left: 0, bottom: 0, height: 2, width: `${(n / maxMonthZodiac) * 100}%`, background: '#64b5f6' }} />
                          <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.2 }}>{z}</div>
                          <div style={{ fontSize: 10, color: n ? '#333' : '#b45f06', lineHeight: 1.2 }}>{n} 次</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                </div>)}
              </section>

              <SignalTablePanel reload={reload} apiBase="/api/system/insights" until={until}
                unit={calcInput.unit} odds={calcInput.odds} gross={calcInput.gross} numberMap={data.numberMap} onGoTab={(k) => setTab(k as ViewKey)}
                basketMode={canBasket} selectedKeys={selKeys} onSelectedKeysChange={setSelKeys} onSelectionChange={setBasketSel} />
            </>
          )}

          {tab === 'omission' && (
            <section className="ins-card">
              {loading && <LinearProgress sx={{ height: 2, flex: 'none', mb: 0.5 }} />}
              <div className="ins-card-head">
                <h2>遗漏信号</h2>
                <div className="ins-toolbar" data-no-export>
                  <TextField size="small" placeholder="搜索分类 / 值 / 日期" value={q} onChange={(e) => setQ(e.target.value)}
                    sx={{ width: 180, '& .MuiInputBase-root': { height: 30, fontSize: 12 } }} />
                  <select className="ins-select" value={cat} onChange={(e) => setCat(e.target.value)}>
                    <option value="all">全部分类</option>
                    {categories.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <select className="ins-select" value={level} onChange={(e) => setLevel(e.target.value as 'all' | Level)}>
                    <option value="all">全部状态</option>
                    <option value="high">强提醒</option>
                    <option value="medium">提醒</option>
                    <option value="watch">关注中</option>
                  </select>
                  <button className={`ins-toggle ${showAll ? 'on' : ''}`} onClick={() => setShowAll((x) => !x)}>
                    {showAll ? '只看命中/关注' : '显示全部值'}
                  </button>
                </div>
              </div>
              <div className="ins-count">显示 {visibleOmissions.length} 项 · 平均遗漏只统计两次出现之间的完整间隔</div>
              <TableContainer className="ins-table-wrap">
                <Table size="small" stickyHeader sx={{ '& th, & td': { border: '1px solid #d5dce6', py: 0.55, px: 0.75, fontSize: 12.5, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#e9eff8', fontWeight: 600, color: '#4c5a6d', borderBottom: '1px solid #c0cad6' } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>分类</TableCell><TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>值</TableCell><TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>对应</TableCell><TableCell align="right" sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>当前遗漏</TableCell>
                      <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>平均遗漏</TableCell><TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>最大遗漏</TableCell>
                      <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                        <Tooltip title="进度条 = 当前遗漏 / 阈值；红线 = 阈值，橙虚线 = 平均遗漏"><span>达阈进度</span></Tooltip>
                      </TableCell>
                      <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>当前/平均</TableCell><TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>历史分位</TableCell>
                      <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>本月</TableCell><TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>最近出现</TableCell><TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>状态</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {visibleOmissions.length === 0 && <TableRow><TableCell colSpan={12} align="center" sx={{ py: 4, color: '#8a94a3' }}>没有符合条件的遗漏项</TableCell></TableRow>}
                    {visibleOmissions.map((x) => (
                      <TableRow key={x.key} hover>
                        <TableCell>{x.categoryLabel}</TableCell>
                        <TableCell><ValueBadge item={x} /></TableCell>
                        <TableCell><RelatedCell item={x} /></TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: x.status === 'hit' ? '#b23a3a' : x.status === 'watch' ? '#3f6fb0' : '#3b4656' }}>{x.current}</TableCell>
                        <TableCell align="right">{x.average ?? '—'}</TableCell>
                        <TableCell align="right">{x.max}</TableCell>
                        <TableCell>
                          <GaugeBar value={x.current} max={Math.max(x.threshold, x.max, x.current)}
                            markers={[
                              { value: x.threshold, color: '#b23a3a', label: `阈值 ${x.threshold} 期` },
                              ...(x.average != null ? [{ value: x.average, color: '#e65100', dashed: true, label: `平均 ${x.average} 期` }] : []),
                            ]}
                            color={x.level === 'high' ? '#e57373' : x.level === 'medium' ? '#f0ad4e' : '#90caf9'}
                            text={`${x.current}/${x.threshold}`} />
                        </TableCell>
                        <TableCell align="right" sx={{ color: (x.ratio ?? 0) >= 2 ? '#b23a3a' : undefined }}>{ratioText(x.ratio)}</TableCell>
                        <TableCell align="right">{x.percentile}%</TableCell>
                        <TableCell align="right">{x.monthCount}</TableCell>
                        <TableCell>
                          <Tooltip title={x.lastIssue ? `第 ${x.lastIssue} 期` : '历史未出现'}>
                            <span>{x.lastDate ?? '—'}</span>
                          </Tooltip>
                        </TableCell>
                        <TableCell><LevelTag level={x.level} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </section>
          )}

          {tab === 'streak' && (
            <section className="ins-card">
              {loading && <LinearProgress sx={{ height: 2, flex: 'none', mb: 0.5 }} />}
              <div className="ins-card-head">
                <h2>平台连势</h2>
                <div className="ins-toolbar" data-no-export>
                  <TextField size="small" placeholder="搜索平台 / 栏目 / 类型" value={q} onChange={(e) => setQ(e.target.value)}
                    sx={{ width: 190, '& .MuiInputBase-root': { height: 30, fontSize: 12 } }} />
                  <Select multiple size="small" displayEmpty value={streakTypes} onChange={(e) => setStreakTypes(e.target.value as string[])}
                    renderValue={(sel) => sel.length ? sel.join('、') : '全部类型'}
                    sx={{ minWidth: 110, maxWidth: 180, height: 30, fontSize: 12, '& .MuiSelect-select': { py: '4px', fontSize: 12 } }}>
                    {streakTypeOptions.map((t) => (
                      <MenuItem key={t} value={t} sx={{ fontSize: 12.5 }}>
                        <Checkbox size="small" checked={streakTypes.includes(t)} sx={{ py: 0, mr: 0.5 }} />{t}
                      </MenuItem>
                    ))}
                  </Select>
                  {([['all', '全部连势'], ['hit', '连中'], ['miss', '连断']] as const).map(([k, label]) => (
                    <button key={k} className={`ins-toggle ${streakKind === k ? 'on' : ''}`}
                      onClick={() => setStreakKind(k)} style={{ height: 30, fontSize: 12 }}>{label}</button>
                  ))}
                  <select className="ins-select" value={level} onChange={(e) => setLevel(e.target.value as 'all' | Level)}>
                    <option value="all">全部状态</option>
                    <option value="high">强提醒</option>
                    <option value="medium">提醒</option>
                    <option value="watch">关注中</option>
                  </select>
                  {(streakTypes.length > 0 || streakKind !== 'all') && (
                    <button className="ins-toggle" onClick={() => { setStreakTypes([]); setStreakKind('all'); }} style={{ height: 30, fontSize: 12 }}>重置筛选</button>
                  )}
                  <button className={`ins-toggle ${showAll ? 'on' : ''}`} onClick={() => setShowAll((x) => !x)}>
                    {showAll ? '只看命中/关注' : '显示全部渠道'}
                  </button>
                </div>
              </div>
              <div className="ins-count">显示 {visibleStreaks.length} 个渠道 · 默认含当前连势与历史 {data.rules.find((r) => r.key === 'streak.hit')?.threshold ?? 25} 连中极值；当前连势要求最近记录日期 = 最新开奖日，平均连中/连断排除当前未结束段</div>
              <TableContainer className="ins-table-wrap">
                <Table size="small" stickyHeader sx={{ '& th, & td': { border: '1px solid #d5dce6', py: 0.55, px: 0.75, fontSize: 12.5, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#e9eff8', fontWeight: 600, color: '#4c5a6d', borderBottom: '1px solid #c0cad6' } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>类型</TableCell><TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>平台</TableCell><TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>栏目</TableCell>
                      <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f', width: 200, minWidth: 200, maxWidth: 200 }}>平台地址</TableCell>
                      <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>当前连势</TableCell>
                      <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                        <Tooltip title="进度条 = 当前连势 / 对应阈值；红线 = 阈值，橙虚线 = 历史平均段长"><span>达阈进度</span></Tooltip>
                      </TableCell>
                      <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>状态</TableCell><TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>平均连中</TableCell>
                      <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>平均连断</TableCell><TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>最长连中</TableCell>
                      <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>最长连断</TableCell><TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>命中率</TableCell>
                      <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                        <Tooltip title="该渠道已结算（命中或未命中）的预测记录总条数"><span>样本</span></Tooltip>
                      </TableCell><TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>最近记录</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {visibleStreaks.length === 0 && <TableRow><TableCell colSpan={14} align="center" sx={{ py: 4, color: '#8a94a3' }}>没有符合条件的平台渠道</TableCell></TableRow>}
                    {visibleStreaks.map((x) => (
                      <TableRow key={x.id} hover>
                        <TableCell><Chip size="small" label={x.type} sx={{ height: 20, fontSize: 11 }} /></TableCell>
                        <TableCell>{x.platform}</TableCell>
                        <TableCell>{x.channel ? <button type="button" className="ins-link" style={{ fontSize: 12.5, padding: 0 }} onClick={() => setHist({ id: x.id, platform: x.platform, channel: x.channel })}>{x.channel}</button> : '—'}</TableCell>
                        <TableCell sx={{ width: 200, minWidth: 200, maxWidth: 200 }}><PlatformUrlLink url={x.url} /></TableCell>
                        <TableCell align="right" sx={{
                          fontWeight: 700,
                          color: x.currentHit ? '#4caf50' : '#c62828',
                        }}>
                          {x.currentHit ? `连中 ${x.current}` : `${x.current} 断`}
                          {(x.currentHit ? x.current >= x.thresholdHit : x.current >= x.thresholdMiss) ? ' ★' : ''}
                        </TableCell>
                        <TableCell>
                          {(() => {
                            const target = x.currentHit ? x.thresholdHit : x.thresholdMiss;
                            if (!Number.isFinite(target) || target >= 1e9) return <span style={{ color: '#b8c0cc', fontSize: 11 }}>停用</span>;
                            const avg = x.currentHit ? x.averageHit : x.averageMiss;
                            return <GaugeBar value={x.current}
                              max={Math.max(target, x.current, x.currentHit ? x.maxHit : x.maxMiss)}
                              markers={[
                                { value: target, color: '#b23a3a', label: x.currentHit ? `连中阈值 ${target}` : `连断阈值 ${target}` },
                                ...(avg != null ? [{ value: avg, color: '#e65100', dashed: true, label: '历史平均段长' }] : []),
                              ]}
                              color={x.currentHit ? '#66bb6a' : '#e57373'}
                              text={`${x.current}/${target}`} />;
                          })()}
                        </TableCell>
                        <TableCell><StreakStatusTag item={x} /></TableCell>
                        <TableCell align="right">{x.averageHit?.toFixed(1) ?? '—'}</TableCell>
                        <TableCell align="right">{x.averageMiss?.toFixed(1) ?? '—'}</TableCell>
                        <TableCell align="right" sx={{ color: x.maxHit >= x.thresholdHit ? '#b23a3a' : undefined }}>{x.maxHit}{x.maxHit >= x.thresholdHit ? ' ★' : ''}</TableCell>
                        <TableCell align="right">{x.maxMiss}</TableCell>
                        <TableCell align="right"><RateCI hits={Math.round((x.hitRate ?? 0) * x.sample)} n={x.sample} /></TableCell>
                        <TableCell align="right"><SampleBadge n={x.sample} /></TableCell>
                        <TableCell>
                          <Tooltip title={x.active ? '已跟随最新开奖' : '该渠道最近记录不是最新开奖日'}>
                            <span style={{ color: x.active ? '#3b4656' : '#9aa4b2' }}>{x.lastDate}</span>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </section>
          )}

          {tab === 'consensus' && <ConsensusPanel reload={reload} apiBase="/api/system/insights" until={until} />}
          {tab === 'turning' && <TurningPanel reload={reload} apiBase="/api/system/insights" until={until} />}
          {tab === 'compound' && <CompoundPanel reload={reload} apiBase="/api/system/insights" until={until} />}
          {tab === 'backtest' && <BacktestPanel reload={reload} apiBase="/api/system/insights" until={until} />}
          {tab === 'calendar' && <CalendarPanel reload={reload} apiBase="/api/system/insights" until={until} numberMap={data.numberMap} />}
          {tab === 'special' && <SpecialStatsPanel initialDate={until} />}
          {tab === 'repeat' && <PatternPanel reload={reload} until={until} />}
          {tab === 'shape' && <ShapePanel reload={reload} until={until} />}
          {tab === 'eval' && <EvalPanel reload={reload} until={until} />}
          {tab === 'daily' && <DailyPanel reload={reload} apiBase="/api/system/decision" until={until} />}
          {tab === 'favorite' && <FavoritePanel reload={reload} />}
          {tab === 'health' && <HealthPanel reload={reload} />}
        </div>

      </div>

      <Dialog open={settingsOpen} onClose={() => !saving && setSettingsOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>重点关注阈值设置</DialogTitle>
        <DialogContent dividers sx={{ maxHeight: '72vh', overflowY: 'auto' }}>
          <Typography sx={{ fontSize: 12, color: '#6b7788', mb: 1.5 }}>
            阈值范围 1-999。保存后立即重新计算；停用的规则不会出现在信号里。仅超级管理员可修改。「存为默认值」只保存“恢复默认配置”用的快照，不改变当前生效阈值；「保存并重算」才会生效。
          </Typography>
          {saveErr && <Alert severity="error" sx={{ mb: 1.5 }}>{saveErr}</Alert>}
          {saveNotice && <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setSaveNotice('')}>{saveNotice}</Alert>}

          {/* ───── 区块一：灵敏度设置 ───── */}
          <Box className="ins-setting-section">
            <Box className="ins-setting-section-title">
              <b>① 灵敏度设置（全局）</b>
              <span>达阈值 = 提醒（临界点恒定）；灵敏度只决定「关注」起点与「强提醒」门槛</span>
            </Box>
            <div className="ins-sens-options">
              {SENSITIVITY_OPTIONS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className={`ins-sens-option ${draftSens === s.key ? 'on' : ''}`}
                  onClick={() => setDraftSens(s.key)}
                >
                  <b>{s.label}</b>
                  <span>关注 {draftBounds[s.key].watch}% · 提醒 100% · 强提醒 {draftBounds[s.key].high}% 阈值</span>
                </button>
              ))}
            </div>
            <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#3f4d5e', mt: 1.5, mb: 0.75 }}>自定义档位边界</Typography>
            <div className="ins-rule-mini-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              {(['low', 'standard', 'high'] as const).map((k) => (
                <div key={k} className={`ins-rule-mini ${draftSens === k ? 'ins-rule-mini-on' : ''}`}>
                  <div className="ins-rule-mini-head">
                    <b>{SENSITIVITY_OPTIONS.find((s) => s.key === k)?.label}</b>
                    <span>边界（相对阈值 %）</span>
                  </div>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <span className="ins-bounds-cell">
                      <span style={{ width: 48, fontSize: 12, color: '#3b4656', flex: 'none' }}>关注</span>
                      <TextField size="small" type="number" value={draftBounds[k].watch}
                        onChange={(e) => setDraftBounds((b) => ({ ...b, [k]: { ...b[k], watch: Number(e.target.value) || 0 } }))}
                        sx={{ width: 76, flex: 'none', '& .MuiInputBase-root': { height: 32, fontSize: 13 } }} />
                      <span className="ins-bounds-unit">%阈值</span>
                    </span>
                    <span className="ins-bounds-cell">
                      <span style={{ width: 48, fontSize: 12, color: '#3b4656', flex: 'none' }}>提醒</span>
                      <span className="ins-bounds-fixed" style={{ width: 76, textAlign: 'center', flex: 'none' }}>100</span>
                      <span className="ins-bounds-unit">%阈值（恒定）</span>
                    </span>
                    <span className="ins-bounds-cell">
                      <span style={{ width: 48, fontSize: 12, color: '#3b4656', flex: 'none' }}>强提醒</span>
                      <TextField size="small" type="number" value={draftBounds[k].high}
                        onChange={(e) => setDraftBounds((b) => ({ ...b, [k]: { ...b[k], high: Number(e.target.value) || 0 } }))}
                        sx={{ width: 76, flex: 'none', '& .MuiInputBase-root': { height: 32, fontSize: 13 } }} />
                      <span className="ins-bounds-unit">%阈值</span>
                    </span>
                  </Box>
                </div>
              ))}
            </div>
            <Typography sx={{ fontSize: 11, color: '#8a94a3', mt: 0.75 }}>
              校验规则：关注 0–200、强提醒 10–500，且关注必须小于强提醒。例：强提醒填 100 = 达阈值即强提醒。
            </Typography>
          </Box>

          {/* ───── 区块二：触发阈值 ───── */}
          <Box className="ins-setting-section">
            <Box className="ins-setting-section-title">
              <b>② 触发阈值（按 Tab 分组）</b>
              <span>每条规则只影响对应 Tab；停用即关闭该 Tab 的这类信号。阈值范围 1-999。</span>
            </Box>
            {(() => {
              // 一个 Tab（维度）一张小卡片，卡内为该 Tab 的全部规则
              return (
                <div className="ins-rule-mini-grid">
                  {RULE_GROUP_ORDER.flatMap((g) => {
                    const rows = draft.map((r, i) => ({ r, i })).filter((x) => x.r.group === g);
                    if (!rows.length) return [];
                    const meta = RULE_GROUP_META[g];
                    return (
                      <div key={g} className="ins-rule-mini">
                        <div className="ins-rule-mini-head">
                          <b>{meta.title}</b>
                          <span>{meta.hint}</span>
                        </div>
                        <div className="ins-rule-mini-list">
                          {rows.map(({ r, i }) => {
                            const { title, desc } = splitRuleLabel(r.label);
                            const tip = [desc, RULE_HINTS[r.key]].filter(Boolean).join('\n');
                            return (
                              <div key={r.key} className="ins-rule-mini-body">
                                <Switch size="small" checked={r.enabled} onChange={(e) => setDraft((xs) => xs.map((x, j) => j === i ? { ...x, enabled: e.target.checked } : x))} />
                                <span className="ins-rule-edit-label" title={r.label}>{title}</span>
                                {tip && (
                                  <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{tip}</span>}>
                                    <InfoOutlined sx={{ fontSize: 13, color: '#4f7fc0', cursor: 'help', flexShrink: 0 }} />
                                  </Tooltip>
                                )}
                                <TextField size="small" type="number" value={r.threshold}
                                  onChange={(e) => setDraft((xs) => xs.map((x, j) => j === i ? { ...x, threshold: Number(e.target.value) || 0 } : x))}
                                  sx={{ width: 82, flex: 'none', '& .MuiInputBase-root': { height: 32, fontSize: 13 } }} />
                                <span className="ins-rule-edit-unit">{ruleUnit(r)}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setSettingsOpen(false)} disabled={saving || savingDefault}>取消</Button>
          <Button size="small" onClick={() => void saveAsDefault()} disabled={saving || savingDefault || !draft.length}
            title="把当前弹窗里的配置保存为「恢复默认配置」使用的默认值，不影响当前生效阈值">
            {savingDefault ? '保存中…' : '存为默认值'}
          </Button>
          <Button size="small" color="warning" onClick={resetDraft} disabled={saving || savingDefault || !defaults}>恢复默认配置</Button>
          <Button size="small" variant="contained" onClick={() => void saveRules()} disabled={saving || savingDefault}>{saving ? '保存中…' : '保存并重算'}</Button>
        </DialogActions>
      </Dialog>

      <PredictionHistoryDialog open={!!hist} onClose={() => setHist(null)} platformId={hist?.id ?? null} platformName={hist?.platform} channelName={hist?.channel} />
      <NumberMapDialog open={mapOpen} onClose={() => setMapOpen(false)} data={data} />
    </div>
  );
}
