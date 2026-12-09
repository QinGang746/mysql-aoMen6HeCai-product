'use client';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Chip, CircularProgress, Paper, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { useApi } from '@/components/useApi';
import { FOCUS_TAB } from '@/components/PlatformTypeTabs';
import { useAuth } from '@/components/AuthProvider';
import DayNav from '@/components/DayNav';
import PredictionPane from '@/components/PredictionPane';
import { zodClass } from '@/components/Dash';
import { localToday } from '@/lib/dates';
import { OMIT_SCALES, omitBandLabels, omitColorOf, type CatKey } from '@/lib/analysis/categories';

type Item = { value: string; miss: number; monthCount: number; histPct: number };
type Board = { key: string; current: { value: string; run: number }; maxRun: number; items: Item[] };
type Chan = {
  id: number; type: string; platform: string; channel: string; risk: string | null; content: string;
  curLen: number; curHit: boolean | null; maxHit: number; maxMiss: number; ride: string; n: number; sortNo: number | null;
};
type SortKey = 'maxHit' | 'maxMiss' | 'sortNo' | 'risk';
type Data = {
  nav?: { minDate?: string | null; counts?: Record<string, number>; issueMap?: Record<string, string> };
  date: string | null; latest: string | null; issue: string | null; hasDraw: boolean; drawCount: number; month: string;
  monthDraws: { date: string; issue: string; num: number; zodiac: string; color: string }[];
  board: Board[];
  repeat: {
    count: number; pct: number; sinceLast: number | null; lastDate: string | null; lastZodiac: string | null;
    gapAvg: number | null; gapMedian: number | null; gapMax: number | null; gapMaxDate: string | null; maxRun: number; maxRunZodiac: string | null; maxRunDate: string | null;
    recent: { date: string; issue: string; zodiac: string; rep: boolean }[];
  };
  channels: Chan[];
  consensus: { voters: number; votes: Record<string, number> };
};

const ZODS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
const BALL: Record<string, string> = { 红: '#e53935', 蓝: '#1e88e5', 绿: '#43a047' };
// 顶部 tab：以后新增其它预测分析，只需在这里加一项，并在下方渲染对应内容
const TABS = [
  { key: 'view', label: '预测查看' },
  { key: 'draw', label: '特码统计' },
  { key: 'platform', label: '是否上车' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

// 页内 Tab 对应的权限 code
const TAB_CODE: Record<TabKey, string> = {
  view: 'platform.focus.view',
  draw: 'platform.focus.stats',
  platform: 'platform.focus.ride',
};

const RISK: Record<string, { bg: string; fg: string }> = {
  低风险: { bg: '#e3f2e6', fg: '#2e7d32' },
  中风险: { bg: '#fdf0cf', fg: '#9a6a00' },
  高风险: { bg: '#fde0e0', fg: '#a1262b' },
};
const RISK_RANK: Record<string, number> = { 低风险: 0, 中风险: 1, 高风险: 2 };

function compareChannels(a: Chan, b: Chan, sort: { key: SortKey; dir: 1 | -1 } | null) {
  const bySortNo = () => (a.sortNo == null ? 1 : 0) - (b.sortNo == null ? 1 : 0)
    || (a.sortNo ?? 0) - (b.sortNo ?? 0) || a.id - b.id;
  if (!sort) return bySortNo();
  if (sort.key === 'sortNo') {
    if (a.sortNo == null && b.sortNo == null) return a.id - b.id;
    if (a.sortNo == null) return 1;
    if (b.sortNo == null) return -1;
    return (a.sortNo - b.sortNo) * sort.dir || a.id - b.id;
  }
  if (sort.key === 'risk') {
    const ar = a.risk == null ? null : RISK_RANK[a.risk];
    const br = b.risk == null ? null : RISK_RANK[b.risk];
    if (ar == null && br == null) return bySortNo();
    if (ar == null) return 1;
    if (br == null) return -1;
    return (ar - br) * sort.dir || bySortNo();
  }
  return ((a[sort.key] as number) - (b[sort.key] as number)) * sort.dir || bySortNo();
}

function SortMark({ active, dir }: { active: boolean; dir: 1 | -1 }) {
  return <span style={{ marginLeft: 3, fontSize: 11, opacity: active ? 1 : 0.4, color: active ? '#4f7fc0' : undefined }}>{active ? (dir === 1 ? '▲' : '▼') : '⇅'}</span>;
}
// 与「遗漏统计 → 热力图」同一套分档配色（绿→红）；家野没有独立档位，沿用单双
const CAT_OF: Record<string, CatKey> = { 特肖: 'zodiac', 波色: 'color', 大小: 'size', 单双: 'parity', 家野: 'parity', 五行: 'wuxing', 头数: 'head', 尾数: 'tail' };
const TYPE_ORDER = ['9肖', '8肖', '7肖', '6肖', '4肖'];
// 各类型随机基线：回测里平台整体命中率与它相差都在 2 个百分点内
const BASE: Record<string, number> = { '9肖': 75, '8肖': 66.7, '7肖': 58.3, '6肖': 50, '4肖': 33.3 };

// 遗漏热度：遗漏期数 ÷ 该值的期望间隔（100/历史占比）。<1 正常，1~2 偏久，2~3 很久，>3 极久
function heat(miss: number, pct: number) {
  if (miss === 0) return { bg: '#c8e6c9', fg: '#1b5e20', tag: '刚开' };
  const r = miss / (100 / Math.max(pct, 0.1));
  if (r < 1) return { bg: '#f5f7fa', fg: '#444', tag: '' };
  if (r < 2) return { bg: '#fff3cd', fg: '#7a5b00', tag: '' };
  if (r < 3) return { bg: '#ffd9a8', fg: '#8a4500', tag: '' };
  return { bg: '#ffb4a8', fg: '#8c1d12', tag: '' };
}

function Card({ title, sub, subColor, tip, children }: { title: string; sub?: string; subColor?: string; tip?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Typography sx={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 0.75 }}>
        {title}
        {tip && (
          <Tooltip arrow placement="right" title={<Box sx={{ fontSize: 12, lineHeight: 1.7, maxWidth: 360 }}>{tip}</Box>}>
            <Box component="span" sx={{ width: 16, height: 16, borderRadius: '50%', border: '1.5px solid #1976d2', color: '#1976d2', fontSize: 11, fontWeight: 700,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'help', lineHeight: 1 }}>i</Box>
          </Tooltip>
        )}
      </Typography>
      {sub && <Typography sx={{ color: subColor ?? 'text.secondary', fontSize: 12, mb: 1.5 }}>{sub}</Typography>}
      {!sub && <Box sx={{ mb: 1.5 }} />}
      {children}
    </Paper>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ mt: 1.5, px: 1.5, py: 0.75, bgcolor: '#f3f6fa', borderLeft: '3px solid #90a4c8', borderRadius: 0.5, fontSize: 12, color: '#445' }}>
      {children}
    </Box>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: string }) {
  return (
    <Box sx={{ minWidth: 120, flex: '1 1 120px', p: 1.25, borderRadius: 1.5, bgcolor: tone ?? '#f5f7fa' }}>
      <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: 24, fontWeight: 700, lineHeight: 1.3 }}>{value}</Typography>
      {hint && <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{hint}</Typography>}
    </Box>
  );
}

function Mini({ label, value, hint, bg, fg }: { label: string; value: string; hint?: string; bg: string; fg: string }) {
  return (
    <Box sx={{ px: 1.25, py: 0.5, borderRadius: 1.5, bgcolor: bg, width: 190, height: 74, boxSizing: 'border-box' }}>
      <Typography sx={{ fontSize: 11, color: fg, opacity: 0.85, lineHeight: 1.4 }}>{label}</Typography>
      <Typography sx={{ fontSize: 15, fontWeight: 700, color: fg, lineHeight: 1.4 }}>{value}</Typography>
      <Typography sx={{ fontSize: 11, color: fg, opacity: 0.8, lineHeight: 1.4, whiteSpace: 'nowrap' }}>{hint ?? ' '}</Typography>
    </Box>
  );
}

function RideTag({ c }: { c: Chan }) {
  if (c.ride === '开车中') return <Chip size="small" color="success" sx={{ height: 20, fontSize: 12 }} label={`开车中 · 连中${c.curLen}`} />;
  if (c.curHit === false) {
    const sev = c.curLen >= 4 ? 'error' : c.curLen >= 3 ? 'warning' : 'default';
    return <Chip size="small" sx={{ height: 20, fontSize: 12 }} color={sev} variant={sev === 'default' ? 'outlined' : 'filled'} label={`${c.curLen}断`} />;
  }
  return <Chip size="small" sx={{ height: 20, fontSize: 12 }} variant="outlined" label={c.curHit ? `连中${c.curLen}` : '无数据'} />;
}

export default function FocusPage() {
  const today = localToday();
  const { permissions } = useAuth();
  // 嵌入模式：供「重点关注·系统版」以 iframe 复用「特码统计」整页布局（隐藏页内 Tab 栏）
  const [embed, setEmbed] = useState(false);
  useEffect(() => { setEmbed(new URLSearchParams(window.location.search).get('embed') === '1'); }, []);
  const allowedTabs = useMemo(
    () => embed
      ? (permissions.includes('platform.focus.stats') || permissions.includes('system.insights.calendar')
        ? TABS.filter((t) => t.key === 'draw')
        : [])
      : TABS.filter((t) => permissions.includes(TAB_CODE[t.key])),
    [permissions, embed],
  );

  const [date, setDate] = useState(today); // 默认今天：统计今天之前的全部开奖
  const [tab, setTab] = useState<TabKey>(() => allowedTabs[0]?.key ?? 'view');
  const [openYm, setOpenYm] = useState<string | null>(today.slice(0, 7));
  const [type, setType] = useState(FOCUS_TAB);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [show, setShow] = useState<'key' | 'all'>('all');
  const toggleSort = (k: SortKey) => setSort((v) => {
    const first: 1 | -1 = k === 'sortNo' || k === 'risk' ? 1 : -1;
    if (!v || v.key !== k) return { key: k, dir: first };
    return v.dir === first ? { key: k, dir: first === 1 ? -1 : 1 } : null;
  });
  const activeTab: TabKey = allowedTabs.some((t) => t.key === tab) ? tab : (allowedTabs[0]?.key ?? 'view');
  const apiTab = activeTab === 'draw' ? 'stats' : activeTab === 'platform' ? 'ride' : 'view';
  const dataUrl = allowedTabs.length ? `/api/platform/focus?tab=${apiTab}&date=${date}` : null;
  const { data, loading, error } = useApi<Data>(dataUrl);
  const pick = (d: string) => { setDate(d); setOpenYm(d.slice(0, 7)); };

  // 权限变化后，如果当前 Tab 已不在可授权列表里，自动切到第一个有权限的 Tab
  useEffect(() => {
    if (activeTab !== tab) setTab(activeTab);
  }, [activeTab, tab]);

  const byType = useMemo(() => {
    const all = (data?.channels ?? []).filter((c) => /[鼠牛虎兔龙蛇马羊猴鸡狗猪]/.test(c.content));
    const m = new Map<string, Chan[]>();
    all.forEach((c) => { const a = m.get(c.type) ?? []; a.push(c); m.set(c.type, a); });
    const rank = (c: Chan) => (c.ride === '开车中' ? 0 : c.curHit === false && c.curLen >= 3 ? 1 : 2);
    const groups = TYPE_ORDER.filter((t) => m.has(t)).map((t) => ({
      type: t,
      rows: m.get(t)!.sort((a, b) => rank(a) - rank(b) || b.curLen - a.curLen),
    }));
    const focusRows = all.filter((c) => (c as any).focus === 1).sort((a, b) => rank(a) - rank(b) || b.curLen - a.curLen);
    return focusRows.length ? [{ type: FOCUS_TAB, rows: focusRows }, ...groups] : groups;
  }, [data]);

  const cur = byType.find((g) => g.type === type) ?? byType[0];
  const curType = cur?.type ?? false;

  if (!allowedTabs.length) {
    return (
      <div className="ref-card pe-card">
        <Alert severity="info">当前账号没有「重点推荐」页内功能权限，请联系超级管理员在「配置管理 → 权限配置」中勾选页内 Tab。</Alert>
      </div>
    );
  }
  if (error && !data) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box>;
  if (!data.date) return <Alert severity="info">暂无预测数据</Alert>;

  const noPred = data.channels.length === 0;
  const votes = data.consensus.votes;
  const ranked = [...ZODS].sort((a, b) => votes[b] - votes[a] || ZODS.indexOf(a) - ZODS.indexOf(b));
  const maxVote = Math.max(1, ...Object.values(votes));
  const topSet = new Set(ranked.slice(0, 3));
  const coldSet = new Set(ranked.slice(-3));
  const mz = new Map<string, number>();
  data.monthDraws.forEach((d) => mz.set(d.zodiac, (mz.get(d.zodiac) ?? 0) + 1));
  const unopened = ZODS.filter((z) => !mz.has(z));
  const maxMz = Math.max(1, ...mz.values());
  const rp = data.repeat;
  const avg = rp.gapAvg ?? 1;
  const since = rp.sinceLast ?? 0;

  return (
    <div className="ref-card pe-card">
      <span data-export-scope style={{ display: 'none' }}>
        所选日期 {data.date}{data.issue ? `（第 ${data.issue} 期）` : ''} · {TABS.find((t) => t.key === activeTab)?.label ?? ''}
      </span>
      {/* 顶部 tab：固定不随内容滚动（嵌入模式隐藏） */}
      {!embed && (
      <Box sx={{ flex: 'none', display: 'flex', alignItems: 'center', borderBottom: '1px solid #cfd8e6', mb: 1 }}>
        <Tabs value={activeTab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto"
          sx={{ minHeight: 30, '& .MuiTabs-indicator': { height: 3, bgcolor: '#4f7fc0' },
            '& .MuiTab-root': { minHeight: 30, minWidth: 0, py: 0, px: 1.75, fontSize: 13, fontWeight: 400, color: '#5f6b7a', bgcolor: '#f3f5f8', borderRadius: '7px 7px 0 0', mr: 0.5, textTransform: 'none' },
            '& .MuiTab-root.Mui-selected': { color: '#fff', fontWeight: 600, bgcolor: '#4f7fc0' } }}>
          {allowedTabs.map((t) => <Tab key={t.key} value={t.key} label={t.label} />)}
        </Tabs>
      </Box>
      )}

      {/* 预测查看 tab：沿用原预测查看的左侧（选日期 + 自己勾选平台）和右侧四块，不用本页的日期列表 */}
      {activeTab === 'view' && (
        <Box sx={{ flex: 1, minHeight: 560, overflow: 'hidden' }}>
          <PredictionPane api="/api/platform/focus/view" showRight />
        </Box>
      )}

      {/* 其它 tab：左日期列表紧贴顶栏；右侧内容放进一个大区域内部滚动 */}
      {activeTab !== 'view' && (
      <Box className="side-layout"
        sx={{ gap: '12px', '& .pe-nav.pe-nav': { width: '210px !important' }, '& .pe-d': { whiteSpace: 'nowrap' }, '& .pe-day em': { whiteSpace: 'nowrap' } }}>
        {data.nav && <DayNav data={data.nav} date={date} openYm={openYm} today={today} onPick={pick} onToggle={setOpenYm} />}
        <Box className="side-body" sx={{ height: '100%', overflowY: 'auto', p: 2, bgcolor: '#f6f8fb', border: '1px solid #dde3ec', borderRadius: '10px',
          opacity: loading ? 0.5 : 1, transition: 'opacity .15s' }}>
          <Paper variant="outlined" sx={{ px: 2, py: 1, mb: 2, bgcolor: '#fff6e0', borderColor: '#f0d58c', '& b': { color: '#c62828' } }}>
            <Typography sx={{ fontSize: 13, color: '#5d4a1a' }}>
              所选 <b>{data.date}</b>{data.issue ? `（第 ${data.issue} 期）` : ''}　分析 <b>{data.date} 之前</b>共 <b>{data.drawCount}</b> 期开奖（不含当天），只看特码 / 特肖
            </Typography>
          </Paper>

          {activeTab === 'platform' && noPred && (
            <Alert severity="info" sx={{ mb: 2 }}>{data.date} 暂无 4/6/7/8/9 肖预测入库：渠道连势和共识为空，预测入库后刷新即可。</Alert>
          )}

          {activeTab === 'draw' && (<>
            {/* 关键数字：外面一个大区块，里面 4 个小区块 */}
            <Paper variant="outlined" sx={{ p: 1.5, mb: 2, bgcolor: '#fff' }}>
              <Typography sx={{ fontSize: 14, fontWeight: 700, mb: 1 }}>关键数据一览</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 1.25 }}>
                {[
                  { label: '本月已开', value: `${data.monthDraws.length} 期`, hint: data.month, c: '#1976d2', bg: '#e8f1fc' },
                  { label: '本月未开特肖', value: `${unopened.length} 个`, hint: unopened.length ? unopened.join(' ') : '无', c: '#e65100', bg: '#fff1de' },
                  { label: '距上次连肖', value: rp.sinceLast == null ? '-' : `${rp.sinceLast} 期`, hint: rp.lastDate ? `${rp.lastDate} ${rp.lastZodiac}` : '', c: '#2e7d32', bg: '#e8f5e9' },
                  { label: '家野当前', value: `${data.board.find((b) => b.key === '家野')?.current.value} ×${data.board.find((b) => b.key === '家野')?.current.run}`, hint: `历史最长 ${data.board.find((b) => b.key === '家野')?.maxRun} 期`, c: '#7b1fa2', bg: '#f3e8f8' },
                ].map((t) => (
                  <Box key={t.label} sx={{ minHeight: 84, boxSizing: 'border-box', px: 1.5, py: 0.75, borderRadius: 1.5, bgcolor: t.bg, minWidth: 0,
                    border: `1px solid ${t.c}33`, borderLeft: `4px solid ${t.c}` }}>
                    <Typography sx={{ fontSize: 12, color: t.c, lineHeight: 1.5 }}>{t.label}</Typography>
                    <Typography sx={{ fontSize: 22, fontWeight: 700, color: t.c, lineHeight: 1.3, whiteSpace: 'nowrap' }}>{t.value}</Typography>
                    <Typography sx={{ fontSize: 11, color: '#667', lineHeight: 1.4, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{t.hint || ' '}</Typography>
                  </Box>
                ))}
              </Box>
            </Paper>

            <Card title="本月特码" sub={`${data.month}：左侧按开奖先后排列（从左到右、从上到下，左上角小数字 = 本月第几期）；球色 = 波色，球下为特肖`}>
              <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <Box sx={{ flex: '0 0 auto' }}>
                  <Typography sx={{ fontSize: 12, color: '#4f7fc0', mb: 0.5 }}>开奖顺序 → 从左到右，↓ 再到下一行</Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(6, minmax(0, 1fr))', sm: 'repeat(8, 52px)' }, gridAutoRows: 62, gap: 0.5 }}>
                    {Array.from({ length: 32 }, (_, i) => {
                      const d = data.monthDraws[i];
                      if (!d) return <Box key={i} sx={{ border: '1px dashed #d5dce8', borderRadius: 1 }} />;
                      return (
                        <Tooltip key={d.date} title={`${d.date} 第${d.issue}期`}>
                          <Box sx={{ position: 'relative', textAlign: 'center', pt: 0.5, border: '1px solid #dde3ec', borderRadius: 1, bgcolor: '#fff' }}>
                            <Typography sx={{ position: 'absolute', left: 3, top: 1, fontSize: 9, color: '#9aa5b5', lineHeight: 1 }}>{i + 1}</Typography>
                            <Box sx={{ width: 30, height: 30, mx: 'auto', borderRadius: '50%', bgcolor: BALL[d.color] ?? '#999', color: '#fff',
                              display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13 }}>
                              {String(d.num).padStart(2, '0')}
                            </Box>
                            <Typography sx={{ fontSize: 12, lineHeight: 1.3 }}>{d.zodiac}</Typography>
                          </Box>
                        </Tooltip>
                      );
                    })}
                  </Box>
                </Box>
                <Box sx={{ flex: '1 1 260px', minWidth: 240 }}>
                  <Typography sx={{ fontSize: 12, color: '#4f7fc0', mb: 0.5 }}>12 生肖本月次数（橙色 = 本月没开）</Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 0.75 }}>
                    {ZODS.map((z) => {
                      const n = mz.get(z) ?? 0;
                      return (
                        <Box key={z} sx={{ py: 0.5, borderRadius: 1, textAlign: 'center', border: '1px solid',
                          borderColor: n ? '#dde3ec' : '#f2b366', bgcolor: n ? '#fff' : '#fff1de', position: 'relative', overflow: 'hidden' }}>
                          <Box sx={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${(n / maxMz) * 100}%`, bgcolor: '#64b5f6' }} />
                          <Typography sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{z}</Typography>
                          <Typography sx={{ fontSize: 11, color: n ? '#333' : '#b45f06', lineHeight: 1.2 }}>{n} 次</Typography>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>
              </Box>
            </Card>

            <Card title="连肖（特肖与上一期相同）" sub="用进度条对比：当前距离上次连肖已过多久，与历史平均间隔（橙线）、最大间隔（红线）的关系；进度条满格 = 100 期">
              {(() => {
                const SCALE = Math.max(100, rp.gapMax ?? 0, since); // 进度条满格 = 100 期
                const pos = (v: number) => `${Math.min(100, (v / SCALE) * 100)}%`;
                return (<>
                  <Box sx={{ position: 'relative', height: 28, bgcolor: '#eef1f5', borderRadius: 1, mb: 0.5 }}>
                    <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: pos(since), bgcolor: '#90caf9', borderRadius: 1 }} />
                    <Box sx={{ position: 'absolute', top: -2, bottom: -2, left: pos(avg), borderLeft: '2px dashed #e65100' }} />
                    <Box sx={{ position: 'absolute', top: -2, bottom: -2, left: pos(rp.gapMax ?? 0), borderLeft: '2px solid #d32f2f' }} />
                    <Typography sx={{ position: 'absolute', left: 8, top: 2, fontSize: 13, fontWeight: 700 }}>当前已过 {since} 期</Typography>
                    {/* 直尺刻度：贴着内侧下边框，每 1 期一小格、每 10 期一大格 */}
                    {Array.from({ length: SCALE + 1 }, (_, i) => i).map((v) => (
                      <Box key={v} sx={{ position: 'absolute', bottom: 0, left: pos(v), width: '1px', height: v % 10 === 0 ? 9 : 4, bgcolor: '#5f6b7a', opacity: v % 10 === 0 ? 0.85 : 0.5 }} />
                    ))}
                  </Box>
                  <Box sx={{ display: { xs: 'none', sm: 'block' }, position: 'relative', height: 18, mb: 2, fontSize: 11 }}>
                    <span style={{ position: 'absolute', left: 0, color: '#667', whiteSpace: 'nowrap' }}>间隔 0</span>
                    <span style={{ position: 'absolute', left: pos(avg), paddingLeft: 4, color: '#e65100', whiteSpace: 'nowrap' }}>橙虚线 = 平均间隔 {rp.gapAvg} 期</span>
                    <span style={{ position: 'absolute', left: pos(rp.gapMax ?? 0), transform: 'translateX(-50%)', color: '#d32f2f', whiteSpace: 'nowrap' }}>红线 = 历史最大间隔 {rp.gapMax} 期</span>
                    <span style={{ position: 'absolute', right: 0, color: '#667', whiteSpace: 'nowrap' }}>间隔 {SCALE}</span>
                  </Box>
                  <Box sx={{ display: { xs: 'flex', sm: 'none' }, flexWrap: 'wrap', gap: '2px 12px', mb: 2, fontSize: 11, lineHeight: 1.6 }}>
                    <span style={{ color: '#667' }}>间隔 0</span>
                    <span style={{ color: '#e65100' }}>橙虚线 = 平均间隔 {rp.gapAvg} 期</span>
                    <span style={{ color: '#d32f2f' }}>红线 = 历史最大间隔 {rp.gapMax} 期</span>
                    <span style={{ color: '#667' }}>间隔 {SCALE}</span>
                  </Box>
                </>);
              })()}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                <Mini bg="#e3f0fd" fg="#1565c0" label="历史连肖次数" value={`${rp.count} 次`} hint={`占 ${rp.pct}%（理论 8.33%）`} />
                <Mini bg="#e3f0fd" fg="#1565c0" label="间隔 平均 / 中位" value={`${rp.gapAvg} / ${rp.gapMedian} 期`} hint="两次连肖之间相隔的期数" />
                <Mini bg="#e3f0fd" fg="#1565c0" label="最长连开同肖" value={`${rp.maxRun} 期`} hint={rp.maxRunZodiac ? `${rp.maxRunDate} ${rp.maxRunZodiac}` : undefined} />
                <Mini bg="#e3f0fd" fg="#1565c0" label="历史最大间隔" value={`${rp.gapMax} 期`} hint={rp.gapMaxDate ? `截止 ${rp.gapMaxDate}` : undefined} />
              </Box>
              <Note>回测：连肖后下一期同肖再出只有 3.7%（理论 8.3%）；“很久没连肖就会连”没有数据支持。</Note>
            </Card>

            <Card title="特码各属性：遗漏热度" sub="每格 = 该值的当前遗漏期数，小字为本月次数。颜色与「遗漏统计 → 热力图」一致（绿→红，档位见各行左侧色条，悬停可看期数区间）">
              {data.board.map((b) => (
                <Box key={b.key} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, borderTop: '1px solid #eef1f5' }}>
                  <Box sx={{ width: 160, flex: 'none' }}>
                    <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{b.key}</Typography>
                    <Typography sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>连开 {b.current.value}×{b.current.run}（最长{b.maxRun}）</Typography>
                    <Box sx={{ display: 'flex', gap: 0.25, mt: 0.5 }}>
                      {OMIT_SCALES[CAT_OF[b.key] ?? 'parity'].colors.map((c, i) => (
                        <Box key={c} sx={{ width: 30, textAlign: 'center' }}>
                          <Box sx={{ height: 6, bgcolor: c, borderRadius: 0.5 }} />
                          <Typography sx={{ fontSize: 9, lineHeight: 1.3, color: '#667', whiteSpace: 'nowrap' }}>{omitBandLabels(CAT_OF[b.key] ?? 'parity')[i]}</Typography>
                        </Box>
                      ))}
                    </Box>
                  </Box>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                    {b.items.map((it) => {
                      const cat = CAT_OF[b.key] ?? 'parity';
                      const bg = omitColorOf(cat, it.miss);
                      return (
                        <Tooltip key={it.value} title={`${b.key}「${it.value}」历史占比 ${it.histPct}%，遗漏 ${it.miss} 期，本月 ${it.monthCount} 次`}>
                          <Box sx={{ minWidth: 46, px: 0.75, py: 0.5, borderRadius: 1, textAlign: 'center', bgcolor: bg, color: '#fff' }}>
                            <Typography sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{it.value}</Typography>
                            <Typography sx={{ fontSize: 12, lineHeight: 1.2 }}>{it.miss === 0 ? '刚开' : `${it.miss}期`}</Typography>
                            <Typography sx={{ fontSize: 10, opacity: 0.85, lineHeight: 1.2 }}>本月{it.monthCount}</Typography>
                          </Box>
                        </Tooltip>
                      );
                    })}
                  </Box>
                </Box>
              ))}
              <Note>回测：遗漏很久的值，下期出现率与随机期望相差在噪声范围内（五行、波色遗漏很久甚至略低于期望）。颜色只描述“冷热”，不代表会补出。</Note>
            </Card>
          </>)}

          {activeTab === 'platform' && (<>
            <Card title="平台渠道连势（是否上车）" tip={<><div>规则同生肖提取器：前 7 期全中 = 开车中；最近连续未中 = N 断。历史最高由本库已结算记录自动统计（2025-12 起）。</div><div style={{ marginTop: 6 }}>回测：渠道“连中”之后次日命中率约 76%，与基线 75% 几乎相同；“连断”之后无稳定回升。连势只用来看渠道状态，不构成买入依据。</div></>}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 2, flexWrap: 'wrap', mb: 1, textAlign: 'left' }}>
                <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v) => v && setShow(v)}
                  sx={{ '& .MuiToggleButton-root': { px: 1.5, py: 0.25, fontSize: 13, fontWeight: 400, color: '#5f6b7a', bgcolor: '#eceff3', borderColor: '#cfd6e0' },
                    '& .Mui-selected, & .Mui-selected:hover': { bgcolor: '#4f7fc0 !important', color: '#fff !important' } }}>
                  <ToggleButton value="key">只看重点</ToggleButton>
                  <ToggleButton value="all">全部渠道</ToggleButton>
                </ToggleButtonGroup>
              </Box>
              <Tabs value={curType} onChange={(_, v) => setType(v)} variant="scrollable" scrollButtons="auto"
                sx={{ minHeight: 30, mb: 1, bgcolor: '#eef2f7', border: '1px solid #d7e0ec', borderRadius: '8px', p: '2px',
                  '& .MuiTabs-indicator': { display: 'none' },
                  '& .MuiTabs-flexContainer': { gap: '2px' },
                  '& .MuiTab-root': { minHeight: 26, minWidth: 0, px: 1.25, py: 0.2, fontSize: 13, color: '#5b6673', borderRadius: '6px', textTransform: 'none' },
                  '& .MuiTab-root:hover': { bgcolor: '#e4edf8', color: '#2f5f9f' },
                  '& .MuiTab-root.Mui-selected': { bgcolor: '#4f7fc0', color: '#fff', fontWeight: 600 } }}>
                {byType.map((g) => (
                  <Tab key={g.type} value={g.type} label={g.type === FOCUS_TAB ? `重点关注平台（${g.rows.length}）` : `${g.type}（${g.rows.length}）`} />
                ))}
              </Tabs>
              {cur && (() => {
                const rows = cur.rows;
                const base = show === 'all' ? rows : rows.filter((r) => r.ride === '开车中' || (r.curHit === false && r.curLen >= 3));
                const list = [...base].sort((a, b) => compareChannels(a, b, sort));
                return (<>
                  <Typography sx={{ fontSize: 12, color: '#d32f2f', mb: 0.75 }}>
                    共 {rows.length} 个渠道　开车中 {rows.filter((r) => r.ride === '开车中').length}　3断以上 {rows.filter((r) => r.curHit === false && r.curLen >= 3).length}　随机基线 {BASE[cur.type as keyof typeof BASE] ?? BASE['9肖']}%　当前显示 {list.length} 个
                  </Typography>
                  <TableContainer sx={{ height: 360, border: '1px solid #b9c5da', borderRadius: 1 }}>
                    <Table size="small" stickyHeader sx={{ '& th, & td': { border: '1px solid #d5dce8', py: 0.5, px: 0.75, fontSize: 13, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#e9eff8', fontWeight: 400 } }}>
                      <TableHead>
                        <TableRow>
                          <TableCell align="center" width={64} onClick={() => toggleSort('sortNo')}
                            sx={{ cursor: 'pointer', userSelect: 'none', bgcolor: '#dfe6f3 !important' }}>
                            序号<SortMark active={sort?.key === 'sortNo'} dir={sort?.dir ?? 1} />
                          </TableCell>
                          <TableCell align="center" width={46}>排名</TableCell><TableCell width={110}>平台</TableCell><TableCell>栏目/帖子</TableCell><TableCell width={110}>状态</TableCell>
                                                    {(['maxHit', 'maxMiss'] as const).map((k) => (
                            <TableCell key={k} align="center" onClick={() => toggleSort(k)}
                              width={92} sx={{ cursor: 'pointer', userSelect: 'none', bgcolor: '#dfe6f3 !important' }}>
                              {k === 'maxHit' ? '历史连中' : '历史连断'}
                              <SortMark active={sort?.key === k} dir={sort?.dir ?? 1} />
                            </TableCell>
                          ))}
                          <TableCell width={150}>当日预测</TableCell>
                          <TableCell align="center" width={100} onClick={() => toggleSort('risk')}
                            sx={{ cursor: 'pointer', userSelect: 'none', bgcolor: '#dfe6f3 !important' }}>
                            风险等级<SortMark active={sort?.key === 'risk'} dir={sort?.dir ?? 1} />
                          </TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {list.length === 0 && <TableRow><TableCell colSpan={9} align="center" sx={{ color: '#888', py: 3 }}>没有符合条件的渠道</TableCell></TableRow>}
                        {list.map((r, i) => (
                          <TableRow key={r.id} hover>
                            <TableCell align="center" sx={{ color: '#666' }}>{r.sortNo ?? '—'}</TableCell>
                            <TableCell align="center" sx={{ color: '#666' }}>{i + 1}</TableCell>
                            <TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.platform}</TableCell>
                            <TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.channel}</TableCell>
                            <TableCell><RideTag c={r} /></TableCell>
                            <TableCell align="center" sx={r.maxHit >= 20 ? { color: '#d32f2f', fontWeight: 700 } : undefined}>{r.maxHit}</TableCell>
                            <TableCell align="center">{r.maxMiss}</TableCell>
                            <TableCell sx={{ letterSpacing: 1, color: '#333' }}>{r.content}</TableCell>
                            <TableCell align="center">{r.risk ? <span style={{ padding: '1px 8px', borderRadius: 10, fontSize: 12, background: RISK[r.risk]?.bg ?? '#eef1f5', color: RISK[r.risk]?.fg ?? '#6b7788' }}>{r.risk}</span> : <span style={{ color: '#aaa' }}>-</span>}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </>);
              })()}
            </Card>

            <Card title="9肖当日共识" subColor="#d32f2f" tip="回测（251 天）：共识前 9 名含特肖 79.7%（基线 75%）；最冷 3 肖含特肖 20.3%（基线 25%）。方向合理，但优势仅约 3~5 个百分点，样本还不够稳。" sub={`${data.consensus.voters} 个 9肖渠道，每个渠道 1 票。红 = 最热 3 肖，蓝 = 最冷 3 肖`}>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 1.5, alignItems: 'start' }}>
                {([[ranked.slice(0, 6), 0], [ranked.slice(6), 6]] as [string[], number][]).map(([part, off]) => (
              <TableContainer key={off} sx={{ border: '1px solid #b9c5da', borderRadius: 1 }}>
                <Table size="small" sx={{ tableLayout: 'fixed', fontSize: 13, '& th, & td': { border: '1px solid #d5dce8', py: 0.5, px: 0.75, fontSize: 13, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#e9eff8', fontWeight: 400 } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell align="center" width={46}>排名</TableCell><TableCell align="center" width={56}>生肖</TableCell>
                      <TableCell>热度</TableCell><TableCell align="right" width={48}>票数</TableCell>
                      <TableCell align="right" width={60}>占比</TableCell><TableCell align="center" width={64}>标记</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {part.map((z, j) => {
                      const i = off + j;
                      const hot = topSet.has(z), cold = coldSet.has(z);
                      const color = hot ? '#d32f2f' : cold ? '#1976d2' : '#333';
                      return (
                        <TableRow key={z} hover>
                          <TableCell align="center" sx={{ color: '#666' }}>{i + 1}</TableCell>
                          <TableCell align="center"><div className={`zbar-lbl ${zodClass(z)}`} style={{ margin: '0 auto', width: 30, height: 24, lineHeight: '24px', fontSize: 13 }}>{z}</div></TableCell>
                          <TableCell>
                            <Box sx={{ bgcolor: '#eef1f5', borderRadius: 1, height: 14, overflow: 'hidden' }}>
                              <Box sx={{ width: `${(votes[z] / maxVote) * 100}%`, height: '100%', bgcolor: '#90a4c0' }} />
                            </Box>
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, color }}>{votes[z]}</TableCell>
                          <TableCell align="right">{data.consensus.voters ? Math.round((votes[z] / data.consensus.voters) * 1000) / 10 : 0}%</TableCell>
                          <TableCell align="center">
                            {hot ? <Chip size="small" label="热肖" sx={{ height: 20, fontSize: 12, bgcolor: '#d32f2f', color: '#fff', fontWeight: 600 }} />
                              : cold ? <Chip size="small" label="冷肖" sx={{ height: 20, fontSize: 12, bgcolor: '#1976d2', color: '#fff', fontWeight: 600 }} /> : ''}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
                ))}
              </Box>
            </Card>
          </>)}
        </Box>
      </Box>
      )}
    </div>
  );
}
