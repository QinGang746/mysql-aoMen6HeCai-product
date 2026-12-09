'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, InputAdornment, Switch, Tab, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import TuneOutlined from '@mui/icons-material/TuneOutlined';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import { zodClass } from '@/components/Dash';
import { DEFAULT_GRADE_BOUNDS, type GradeBounds } from '@/lib/insights/signal';
import ConsensusPanel from '@/components/insights/ConsensusPanel';
import TurningPanel from '@/components/insights/TurningPanel';
import CompoundPanel from '@/components/insights/CompoundPanel';
import CalendarPanel from '@/components/insights/CalendarPanel';
import BacktestPanel from '@/components/insights/BacktestPanel';
import { COLOR_HEX, SOFT_HEX } from '@/lib/util';
import { ZODIAC_ORDER, colorOf } from '@/lib/lotteryMap';

type Level = 'high' | 'medium' | 'watch' | 'none';
type Status = 'hit' | 'watch' | 'none';
type NumberMeta = { number: number; label: string; color: string; zodiac: string };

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
  hitRate: number; sample: number; lastDate: string; active: boolean;
  thresholdHit: number; thresholdMiss: number; status: Status; level: Level; score: number;
};
type Rule = { key: string; group: 'omission' | 'streak' | 'consensus' | 'turning' | 'compound' | 'calendar' | 'backtest'; category: string | null; label: string; threshold: number; enabled: boolean; sortOrder: number };
// 阈值单位：遗漏/连势/复合/位置按期，共识按占比，拐点按百分点，熔断按本金占比
const ruleUnit = (r: Rule): string => {
  if (r.group === 'consensus') return '%';
  if (r.group === 'turning') return '百分点';
  if (r.group === 'backtest') return '%';
  return '期';
};
type Data = {
  latest: string | null; issue: string | null; month: string; drawCount: number;
  lunarYear: number | null; mapZodiac: string | null; numberMap: NumberMeta[];
  rules: Rule[]; sensitivity: string; omissions: Omission[]; streaks: Streak[];
  summary: { high: number; medium: number; watch: number; omissionHit: number; streakHit: number; totalSignals: number };
  bestHit: Streak | null; bestMiss: Streak | null; generatedAt: string;
};

const SENSITIVITY_OPTIONS = [
  { key: 'low', label: '严格' },
  { key: 'standard', label: '标准' },
  { key: 'high', label: '敏锐' },
] as const;

// 规则按所属 Tab 分组展示：每条规则只影响自己 Tab 的触发（总览聚合所有信号）
const RULE_GROUP_ORDER: Rule['group'][] = ['omission', 'streak', 'consensus', 'turning', 'compound', 'calendar', 'backtest'];
const RULE_GROUP_META: Record<Rule['group'], { title: string; hint: string }> = {
  omission: { title: '遗漏信号', hint: '「遗漏信号」Tab + 总览' },
  streak: { title: '平台连势', hint: '「平台连势」Tab + 总览' },
  consensus: { title: '生肖共识', hint: '「生肖共识」Tab 极热/极冷共识' },
  turning: { title: '平台拐点', hint: '「平台拐点」Tab' },
  compound: { title: '复合遗漏', hint: '「复合遗漏」Tab + 回测追击基线' },
  calendar: { title: '日历效应', hint: '「日历效应」Tab 位置遗漏' },
  backtest: { title: '策略回测', hint: '「策略回测」Tab 倍投熔断红线' },
};

const TABS = [
  { key: 'overview', label: '总览' },
  { key: 'omission', label: '遗漏信号' },
  { key: 'streak', label: '平台连势' },
  { key: 'consensus', label: '生肖共识' },
  { key: 'turning', label: '平台拐点' },
  { key: 'compound', label: '复合遗漏' },
  { key: 'calendar', label: '日历效应' },
  { key: 'backtest', label: '策略回测' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

// Tab 与阈值设置对应的权限码（conf_menu：tab / action 类型，不默认授权，权限配置页勾选）
const TAB_PERM: Record<TabKey, string> = {
  overview: 'overview.insights.overview',
  omission: 'overview.insights.omission',
  streak: 'overview.insights.streak',
  consensus: 'overview.insights.consensus',
  turning: 'overview.insights.turning',
  compound: 'overview.insights.compound',
  calendar: 'overview.insights.calendar',
  backtest: 'overview.insights.backtest',
};
const SETTINGS_PERM = 'overview.insights.settings';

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
            <span key={c}><i style={{ background: SOFT_HEX[c]?.bg }} />{c}波</span>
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

function Stat({ label, value, hint, tone, borderTone }: { label: string; value: React.ReactNode; hint?: string; tone: string; borderTone?: string }) {
  return (
    <Box className="ins-stat" sx={{ borderLeftColor: borderTone ?? tone }}>
      <Typography className="ins-stat-lbl">{label}</Typography>
      <Typography className="ins-stat-val" sx={{ color: tone }}>{value}</Typography>
      {hint && <Typography className="ins-stat-hint">{hint}</Typography>}
    </Box>
  );
}

function MiniRow({ item }: { item: Omission }) {
  const ratio = item.ratio ?? 0;
  return (
    <Box className="ins-mini-row">
      <Box className="ins-mini-main">
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
          <ValueBadge item={item} />
          <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{item.categoryLabel}</Typography>
          <LevelTag level={item.level} />
        </Box>
        <Typography component="span" className="ins-mini-num">{item.current} 期</Typography>
      </Box>
      <Box className="ins-mini-meta">
        {item.category === 'zodiac'
          ? <span className="ins-num-chips">{item.relatedNumbers.map((n) => <NumberChip key={n} label={n} />)}</span>
          : <span>{item.relation}</span>}
        <span>平均 {item.average ?? '—'} · 最大 {item.max}</span>
      </Box>
      <Box className="ins-mini-meta">
        <span>当前/平均 {ratioText(item.ratio)} · 历史分位 {item.percentile}%</span>
      </Box>
      <Box className="ins-mini-bar"><span style={{ width: `${Math.min(100, Math.max(4, ratio * 28))}%` }} /></Box>
    </Box>
  );
}

function StreakRow({ item }: { item: Streak }) {
  const currentText = item.currentHit ? `连中 ${item.current}` : `${item.current} 断`;
  return (
    <Box className="ins-mini-row">
      <Box className="ins-mini-main">
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
          <Chip size="small" label={item.type} sx={{ height: 20, fontSize: 11 }} />
          <Typography sx={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {item.platform} · {item.channel}
          </Typography>
          <LevelTag level={item.level} />
        </Box>
        <Typography component="span" className="ins-mini-num" sx={{ color: item.currentHit ? '#2e7d32' : '#c62828' }}>{currentText}</Typography>
      </Box>
      <Box className="ins-mini-meta">
        <span>平均连中 {item.averageHit?.toFixed(1) ?? '—'} · 平均连断 {item.averageMiss?.toFixed(1) ?? '—'}</span>
        <span>历史 {item.maxHit} 连中 / {item.maxMiss} 连断 · 命中率 {pct(item.hitRate)}</span>
      </Box>
      <Box className="ins-mini-bar"><span style={{ width: `${Math.min(100, Math.max(4, (item.current / (item.currentHit ? item.thresholdHit : item.thresholdMiss)) * 70))}%` }} /></Box>
    </Box>
  );
}

export default function InsightsPage() {
  const { user, permissions } = useAuth();
  const [reload, setReload] = useState(0);
  const { data, loading, error } = useApi<Data>(`/api/insights?r=${reload}`);
  const [tab, setTab] = useState<TabKey>('overview');
  const [showAll, setShowAll] = useState(false);
  const [cat, setCat] = useState('all');
  const [level, setLevel] = useState<'all' | Level>('all');
  const [q, setQ] = useState('');
  const [calc, setCalc] = useState({ loss: 1000, target: 0, odds: 47, gross: true });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [draft, setDraft] = useState<Rule[]>([]);
  const [draftSens, setDraftSens] = useState<string>('standard');
  const [draftBounds, setDraftBounds] = useState<GradeBounds>(DEFAULT_GRADE_BOUNDS);
  // 打开设置时保存一份「当前已保存配置」快照，供「恢复默认配置」一键还原
  const [snapshot, setSnapshot] = useState<{ rules: Rule[]; sens: string; bounds: GradeBounds } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState('');

  const isSuper = user?.role === 'super_admin';
  // Tab 权限过滤：无权限的 Tab 不渲染；当前 Tab 失权时自动切到第一个可用 Tab
  const allowedTabs = useMemo(
    () => TABS.filter((t) => permissions.includes(TAB_PERM[t.key])),
    [permissions],
  );
  const canSettings = permissions.includes(SETTINGS_PERM);
  useEffect(() => {
    if (allowedTabs.length && !allowedTabs.some((t) => t.key === tab)) {
      setTab(allowedTabs[0].key);
    }
  }, [allowedTabs, tab]);
  const net = calc.gross ? Math.max(0, calc.odds - 1) : Math.max(0, calc.odds);
  const breakEvenStake = net > 0 ? (calc.loss + calc.target) / net : null;
  const targetStake = net > 0 && calc.target > 0 ? (calc.loss + calc.target) / net : null;
  const breakEvenRate = calc.odds > 0 ? 100 / calc.odds : null;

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

  const visibleStreaks = useMemo(() => {
    const keyword = q.trim();
    return (data?.streaks ?? []).filter((x) => {
      // 默认只显示当前连势达到/接近阈值的渠道；历史极值渠道需点「显示全部渠道」查看
      if (!showAll && x.status === 'none') return false;
      if (level !== 'all' && x.level !== level) return false;
      if (keyword && !`${x.platform}${x.channel}${x.type}`.includes(keyword)) return false;
      return true;
    });
  }, [data, showAll, level, q]);

  const topOmissions = data?.omissions.filter((x) => x.status !== 'none').slice(0, 6) ?? [];
  const topStreaks = data?.streaks.filter((x) => x.status !== 'none').slice(0, 6) ?? [];

  // 打开设置时拉取超管配置接口（含最新规则、灵敏度、档位边界）；失败回退页面数据
  const openSettings = async () => {
    const fallbackRules = (data?.rules ?? []).map((r) => ({ ...r }));
    const fallbackSens = data?.sensitivity ?? 'standard';
    setDraft(fallbackRules);
    setDraftSens(fallbackSens);
    setDraftBounds(DEFAULT_GRADE_BOUNDS);
    setSnapshot({ rules: fallbackRules, sens: fallbackSens, bounds: DEFAULT_GRADE_BOUNDS });
    setSaveErr('');
    setSettingsOpen(true);
    try {
      const r = await fetch('/api/insights/rules');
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
        setSnapshot({ rules: mapped, sens, bounds });
      }
    } catch { /* 保留回退值 */ }
  };

  // 恢复默认配置：把编辑中的草稿全部还原到当前已保存的配置状态
  const resetDraft = () => {
    if (!snapshot) return;
    setDraft(snapshot.rules.map((r) => ({ ...r })));
    setDraftSens(snapshot.sens);
    setDraftBounds(snapshot.bounds);
    setSaveErr('');
  };

  const saveRules = async () => {
    setSaving(true);
    setSaveErr('');
    try {
      const r = await fetch('/api/insights/rules', {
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
    <div className="ins-page">
      <span data-export-scope style={{ display: 'none' }}>
        最新开奖 {data.latest}{data.issue ? `（第 ${data.issue} 期）` : ''} · 农历 {data.lunarYear ?? '—'} {data.mapZodiac ?? '—'}年 · {TABS.find((t) => t.key === tab)?.label ?? ''} · 已分析 {data.drawCount} 期
      </span>
      <div className="ins-head">
        <div>
          <Typography component="h1" className="ins-title">重点关注 <span>数据雷达</span></Typography>
          <Typography className="ins-sub">
            只看特码 · 最新 <b>{data.latest}</b>{data.issue ? `（第 ${data.issue} 期）` : ''} · 已分析 <b>{data.drawCount}</b> 期
          </Typography>
        </div>
        <div className="ins-head-actions">
          <span className="ins-updated">刷新于 {new Date(data.generatedAt).toLocaleTimeString('zh-CN', { hour12: false })}</span>
          <Button size="small" variant="outlined" onClick={() => setMapOpen(true)} sx={{ height: 30, fontSize: 12 }}>号码对照</Button>
          {canSettings && <Button size="small" variant="outlined" startIcon={<TuneOutlined />} onClick={openSettings} sx={{ height: 30, fontSize: 12 }}>阈值设置</Button>}
          <Button size="small" variant="outlined" startIcon={<RefreshOutlined />} onClick={() => setReload((x) => x + 1)} sx={{ height: 30, fontSize: 12 }}>刷新</Button>
        </div>
      </div>

      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        遗漏 = 截至最新一期连续未开出的期数；号码-生肖按农历 <b>{data.lunarYear ?? '—'}</b> 年（<b>{data.mapZodiac ?? '—'}</b>年）计算：<b>{data.mapZodiac ?? '—'}有 5 个号码</b>，其余生肖各 4 个。平台连势按已结算记录计算，当前连势要求最近一条记录与最新开奖日一致。页面只做数据聚合与数学测算，不构成投注建议。
      </Alert>

      <div className="ins-stats">
        <Stat label="强提醒" value={data.summary.high} hint="阈值 + 历史极值" tone="#b23a3a" borderTone="#F98A97" />
        <Stat label="普通提醒" value={data.summary.medium} hint="已超过阈值" tone="#b7791f" />
        <Stat label="关注中" value={data.summary.watch} hint="接近阈值或历史高位" tone="#3f6fb0" />
        <Stat label="遗漏命中" value={data.summary.omissionHit} hint="当前遗漏 ≥ 阈值" tone="#6b5aa6" />
        <Stat label="平台连势" value={data.summary.streakHit} hint={`连中 ≥ ${data.rules.find((r) => r.key === 'streak.hit')?.threshold ?? 25} 或连断 ≥ ${data.rules.find((r) => r.key === 'streak.miss')?.threshold ?? 4}`} tone="#2e7d5b" borderTone="#B9E769" />
      </div>

      <div className="ins-tabs">
        <Tabs value={tab} onChange={(_, v) => { setTab(v); setQ(''); }} variant="scrollable" scrollButtons="auto"
          sx={{
            minHeight: 32, '& .MuiTabs-indicator': { height: 3, bgcolor: '#4f7fc0' },
            '& .MuiTab-root': { minHeight: 32, minWidth: 0, py: 0, px: 2, fontSize: 13, fontWeight: 400, color: '#5f6b7a', bgcolor: '#f3f5f8', borderRadius: '7px 7px 0 0', mr: 0.5, textTransform: 'none' },
            '& .MuiTab-root.Mui-selected': { color: '#fff', fontWeight: 600, bgcolor: '#4f7fc0' },
          }}>
          {allowedTabs.map((t) => <Tab key={t.key} value={t.key} label={t.label} />)}
        </Tabs>
      </div>

      <div className="ins-layout">
        <div className="ins-main">
          {tab === 'overview' && (
            <>
              <div className="ins-overview-grid">
                <section className="ins-card">
                  <div className="ins-card-head"><h2>遗漏重点关注</h2><Button size="small" onClick={() => setTab('omission')} sx={{ fontSize: 12 }}>查看全部</Button></div>
                  {topOmissions.length ? topOmissions.map((x) => <MiniRow key={x.key} item={x} />) : <div className="ins-empty">没有超过阈值的遗漏项</div>}
                </section>
                <section className="ins-card">
                  <div className="ins-card-head"><h2>平台连势</h2><Button size="small" onClick={() => setTab('streak')} sx={{ fontSize: 12 }}>查看全部</Button></div>
                  {topStreaks.length ? topStreaks.map((x) => <StreakRow key={x.id} item={x} />) : (
                    <div className="ins-empty">
                      当前没有平台达到连中 {data.rules.find((r) => r.key === 'streak.hit')?.threshold ?? 25} 或连断 {data.rules.find((r) => r.key === 'streak.miss')?.threshold ?? 4}
                      {data.bestHit ? `；历史最长连中 ${data.bestHit.maxHit}（${data.bestHit.platform} · ${data.bestHit.channel}）` : ''}
                    </div>
                  )}
                </section>
              </div>

              <div className="ins-overview-grid">
                <section className="ins-card">
                  <div className="ins-card-head"><h2>历史极值</h2><span className="ins-muted">按全部已结算记录</span></div>
                  <div className="ins-extreme-grid">
                    <div>
                      <div className="ins-extreme-label">最长连中</div>
                      <div className="ins-extreme-val">{data.bestHit?.maxHit ?? 0} <small>期</small></div>
                      <div className="ins-extreme-meta">{data.bestHit ? `${data.bestHit.platform} · ${data.bestHit.channel}` : '暂无'}</div>
                      <div className="ins-extreme-meta">{data.bestHit?.maxHitDate ?? ''}</div>
                    </div>
                    <div>
                      <div className="ins-extreme-label">最长连断</div>
                      <div className="ins-extreme-val">{data.bestMiss?.maxMiss ?? 0} <small>期</small></div>
                      <div className="ins-extreme-meta">{data.bestMiss ? `${data.bestMiss.platform} · ${data.bestMiss.channel}` : '暂无'}</div>
                      <div className="ins-extreme-meta">{data.bestMiss?.maxMissDate ?? ''}</div>
                    </div>
                  </div>
                </section>
                <section className="ins-card">
                  <div className="ins-card-head"><h2>当前规则</h2><span className="ins-muted">阈值可在「阈值设置」调整</span></div>
                  <div className="ins-rule-chips">
                    {data.rules.map((r) => (
                      <span key={r.key} className={`ins-rule-chip ${r.enabled ? '' : 'off'}`}>
                        {r.label} <b>{r.threshold}</b>
                      </span>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}

          {tab === 'omission' && (
            <section className="ins-card">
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
                <Table size="small" stickyHeader sx={{ '& th, & td': { border: '1px solid #e1e7f0', py: 0.55, px: 0.75, fontSize: 12.5, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#e9eff8', fontWeight: 600, color: '#4c5a6d' } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>分类</TableCell><TableCell sx={{ bgcolor: '#dfe6f3 !important' }}>值</TableCell><TableCell sx={{ bgcolor: '#dfe6f3 !important' }}>对应</TableCell><TableCell align="right" sx={{ bgcolor: '#dfe6f3 !important' }}>当前遗漏</TableCell>
                      <TableCell align="right">平均遗漏</TableCell><TableCell align="right">最大遗漏</TableCell>
                      <TableCell align="right">当前/平均</TableCell><TableCell align="right">历史分位</TableCell>
                      <TableCell align="right">本月</TableCell><TableCell>最近出现</TableCell><TableCell>状态</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {visibleOmissions.length === 0 && <TableRow><TableCell colSpan={11} align="center" sx={{ py: 4, color: '#8a94a3' }}>没有符合条件的遗漏项</TableCell></TableRow>}
                    {visibleOmissions.map((x) => (
                      <TableRow key={x.key} hover>
                        <TableCell>{x.categoryLabel}</TableCell>
                        <TableCell><ValueBadge item={x} /></TableCell>
                        <TableCell><RelatedCell item={x} /></TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: x.status === 'hit' ? '#b23a3a' : x.status === 'watch' ? '#3f6fb0' : '#3b4656' }}>{x.current}</TableCell>
                        <TableCell align="right">{x.average ?? '—'}</TableCell>
                        <TableCell align="right">{x.max}</TableCell>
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
              <div className="ins-card-head">
                <h2>平台连势</h2>
                <div className="ins-toolbar" data-no-export>
                  <TextField size="small" placeholder="搜索平台 / 栏目 / 类型" value={q} onChange={(e) => setQ(e.target.value)}
                    sx={{ width: 190, '& .MuiInputBase-root': { height: 30, fontSize: 12 } }} />
                  <select className="ins-select" value={level} onChange={(e) => setLevel(e.target.value as 'all' | Level)}>
                    <option value="all">全部状态</option>
                    <option value="high">强提醒</option>
                    <option value="medium">提醒</option>
                    <option value="watch">关注中</option>
                  </select>
                  <button className={`ins-toggle ${showAll ? 'on' : ''}`} onClick={() => setShowAll((x) => !x)}>
                    {showAll ? '只看命中/关注' : '显示全部渠道'}
                  </button>
                </div>
              </div>
              <div className="ins-count">显示 {visibleStreaks.length} 个渠道 · 默认含当前连势与历史 {data.rules.find((r) => r.key === 'streak.hit')?.threshold ?? 25} 连中极值；当前连势要求最近记录日期 = 最新开奖日，平均连中/连断排除当前未结束段</div>
              <TableContainer className="ins-table-wrap">
                <Table size="small" stickyHeader sx={{ '& th, & td': { border: '1px solid #e1e7f0', py: 0.55, px: 0.75, fontSize: 12.5, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#e9eff8', fontWeight: 600, color: '#4c5a6d' } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>类型</TableCell><TableCell>平台</TableCell><TableCell>栏目</TableCell>
                      <TableCell sx={{ bgcolor: '#dfe6f3 !important' }}>当前连势</TableCell><TableCell align="right">平均连中</TableCell>
                      <TableCell align="right">平均连断</TableCell><TableCell align="right" sx={{ bgcolor: '#dfe6f3 !important' }}>最长连中</TableCell>
                      <TableCell align="right" sx={{ bgcolor: '#dfe6f3 !important' }}>最长连断</TableCell><TableCell align="right">命中率</TableCell>
                      <TableCell align="right">
                        <Tooltip title="该渠道已结算（命中或未命中）的预测记录总条数"><span>样本</span></Tooltip>
                      </TableCell><TableCell>最近记录</TableCell><TableCell>状态</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {visibleStreaks.length === 0 && <TableRow><TableCell colSpan={12} align="center" sx={{ py: 4, color: '#8a94a3' }}>没有符合条件的平台渠道</TableCell></TableRow>}
                    {visibleStreaks.map((x) => (
                      <TableRow key={x.id} hover>
                        <TableCell><Chip size="small" label={x.type} sx={{ height: 20, fontSize: 11 }} /></TableCell>
                        <TableCell>{x.platform}</TableCell>
                        <TableCell>{x.channel || '—'}</TableCell>
                        <TableCell align="right" sx={{
                          fontWeight: 700,
                          color: (x.currentHit ? x.current >= x.thresholdHit : x.current >= x.thresholdMiss) ? '#a1262b' : x.currentHit ? '#2e7d32' : '#c62828',
                          bgcolor: (x.currentHit ? x.current >= x.thresholdHit : x.current >= x.thresholdMiss) ? '#fde0e0' : undefined,
                        }}>
                          {x.currentHit ? `连中 ${x.current}` : `${x.current} 断`}
                          {(x.currentHit ? x.current >= x.thresholdHit : x.current >= x.thresholdMiss) ? ' ★' : ''}
                        </TableCell>
                        <TableCell align="right">{x.averageHit?.toFixed(1) ?? '—'}</TableCell>
                        <TableCell align="right">{x.averageMiss?.toFixed(1) ?? '—'}</TableCell>
                        <TableCell align="right" sx={{ color: x.maxHit >= x.thresholdHit ? '#b23a3a' : undefined }}>{x.maxHit}{x.maxHit >= x.thresholdHit ? ' ★' : ''}</TableCell>
                        <TableCell align="right">{x.maxMiss}</TableCell>
                        <TableCell align="right">{pct(x.hitRate)}</TableCell>
                        <TableCell align="right">{x.sample}</TableCell>
                        <TableCell>
                          <Tooltip title={x.active ? '已跟随最新开奖' : '该渠道最近记录不是最新开奖日'}>
                            <span style={{ color: x.active ? '#3b4656' : '#9aa4b2' }}>{x.lastDate}</span>
                          </Tooltip>
                        </TableCell>
                        <TableCell><StreakStatusTag item={x} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </section>
          )}

          {tab === 'consensus' && <ConsensusPanel reload={reload} />}
          {tab === 'turning' && <TurningPanel reload={reload} />}
          {tab === 'compound' && <CompoundPanel reload={reload} />}
          {tab === 'calendar' && <CalendarPanel reload={reload} numberMap={data.numberMap} />}
          {tab === 'backtest' && <BacktestPanel reload={reload} />}
        </div>

        <aside className="ins-side">
          <section className="ins-card ins-calc" data-no-export>
            <div className="ins-card-head"><h2>回本测算</h2><span className="ins-muted">仅数学模拟</span></div>
            <div className="ins-calc-fields">
              <label className="ins-field">
                <span>累计亏损</span>
                <div className="ins-field-box"><i>¥</i><input type="number" min="0" value={calc.loss} onChange={(e) => setCalc({ ...calc, loss: Number(e.target.value) || 0 })} /></div>
              </label>
              <label className="ins-field">
                <span>目标盈利</span>
                <div className="ins-field-box"><i>¥</i><input type="number" min="0" value={calc.target} onChange={(e) => setCalc({ ...calc, target: Number(e.target.value) || 0 })} /></div>
              </label>
              <label className="ins-field">
                <span>赔率</span>
                <div className="ins-field-box"><i>1:</i><input type="number" min="0" step="0.1" value={calc.odds} onChange={(e) => setCalc({ ...calc, odds: Number(e.target.value) || 0 })} /></div>
              </label>
              <label className="ins-check"><input type="checkbox" checked={calc.gross} onChange={(e) => setCalc({ ...calc, gross: e.target.checked })} />赔率含本金（中奖返还包含本金）</label>
            </div>
            <div className="ins-calc-result">
              <div><span>回本单注</span><b>{breakEvenStake == null ? '—' : `¥${breakEvenStake.toFixed(2)}`}</b></div>
              <div><span>目标单注</span><b>{targetStake == null ? '—' : `¥${targetStake.toFixed(2)}`}</b></div>
              <div><span>净赚倍数</span><b>{net > 0 ? `${net.toFixed(2)}x` : '—'}</b></div>
              <div><span>盈亏平衡命中率</span><b>{breakEvenRate == null ? '—' : `${breakEvenRate.toFixed(2)}%`}</b></div>
            </div>
            <div className="ins-calc-note">
              按一次命中即覆盖累计亏损计算：单注 =（累计亏损 + 目标盈利）÷ 净赚倍数。不同玩法赔率不同，请用实际赔率重新测算；连输时不应靠加注回本。
            </div>
          </section>
        </aside>
      </div>

      <Dialog open={settingsOpen} onClose={() => !saving && setSettingsOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>重点关注阈值设置</DialogTitle>
        <DialogContent dividers sx={{ maxHeight: '72vh', overflowY: 'auto' }}>
          <Typography sx={{ fontSize: 12, color: '#6b7788', mb: 1.5 }}>
            阈值范围 1-999。保存后立即重新计算；停用的规则不会出现在信号里。仅超级管理员可修改。
          </Typography>
          {saveErr && <Alert severity="error" sx={{ mb: 1.5 }}>{saveErr}</Alert>}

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
                          {rows.map(({ r, i }) => (
                            <div key={r.key} className="ins-rule-mini-body">
                              <Switch size="small" checked={r.enabled} onChange={(e) => setDraft((xs) => xs.map((x, j) => j === i ? { ...x, enabled: e.target.checked } : x))} />
                              <span className="ins-rule-edit-label">{r.label}</span>
                              <TextField size="small" type="number" value={r.threshold}
                                onChange={(e) => setDraft((xs) => xs.map((x, j) => j === i ? { ...x, threshold: Number(e.target.value) || 0 } : x))}
                                sx={{ width: 82, flex: 'none', '& .MuiInputBase-root': { height: 32, fontSize: 13 } }} />
                              <span className="ins-rule-edit-unit">{ruleUnit(r)}</span>
                            </div>
                          ))}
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
          <Button size="small" onClick={() => setSettingsOpen(false)} disabled={saving}>取消</Button>
          <Button size="small" color="warning" onClick={resetDraft} disabled={saving || !snapshot} sx={{ mr: 'auto' }}>恢复默认配置</Button>
          <Button size="small" variant="contained" onClick={() => void saveRules()} disabled={saving}>{saving ? '保存中…' : '保存并重算'}</Button>
        </DialogActions>
      </Dialog>

      <NumberMapDialog open={mapOpen} onClose={() => setMapOpen(false)} data={data} />
    </div>
  );
}
