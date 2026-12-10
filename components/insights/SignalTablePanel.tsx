'use client';

// 系统版重点关注 · 信号总表面板：全维度信号统一列表（号码口径）
// 覆盖号码：按对象自动映射（生肖→该生肖号码、波色→波色全部号码、五行/头尾/大小单双同理）
// 成本：覆盖注数 × 回本测算的单注金额（侧栏改金额全表联动）
// 命中净收益：单注 × 赔率 − 全部覆盖成本（命中时只有 1 注中奖，其余覆盖注全输）
// 小屏样式优化（仅展示层，数据/筛选/计算不变）：
//   16 列 → 10 列：阈值+达阈% 合并、成本+命中净收益合并、# 移入展开行；
//   最近时间/最大遗漏/佐证/全量覆盖号码 收进点击展开行；建议压 1 行 hover 看全文；
//   级别、对象不再冻结（横向滚动时跟随滚动）；对象列保留 2px 黑色右边框。
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Checkbox, CircularProgress, MenuItem, Select, Snackbar, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, TextField, Tooltip } from '@mui/material';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import { downloadCsv } from '@/lib/csv';
import { logExport } from '@/lib/exportAudit';
import { colorOf, type NumberMeta } from '@/lib/lotteryMap';
import { localToday } from '@/lib/dates';
import { LEVEL, LevelTag, PICKER_SX, ZodiacChip } from './SmartBits';
import GaugeBar from './GaugeBar';
import { OMIT_SCALES, omitBandLabels, omitColorOf, type CatKey } from '@/lib/analysis/categories';
import PlatformUrlLink from '@/components/PlatformUrlLink';
import PredictionHistoryDialog from '@/components/PredictionHistoryDialog';
import type { SignalRow } from '@/lib/insights/signalsTable';

type HistTarget = { platformId: number; platformName: string; channelName: string };

type Data = { rows: SignalRow[]; month: string; monthUnopened?: string[]; count: number; omissionBoard?: Board[]; rules: unknown[]; sensitivity: string; generatedAt: string };

const DIMENSIONS = [
  { key: 'all', label: '全部维度' },
  { key: 'omission', label: '遗漏' },
  { key: 'streak', label: '连势' },
  { key: 'consensus', label: '共识' },
  { key: 'turning', label: '拐点' },
  { key: 'compound', label: '复合' },
  { key: 'contrarian', label: '明灯' },
  { key: 'calendar', label: '位置' },
  { key: 'month', label: '本月未开' },
  { key: 'pattern', label: '重复汇总' },
] as const;

// 维度 → 对应完整视图的 Tab key
const DIM_TAB: Record<string, string> = {
  omission: 'omission', streak: 'streak', consensus: 'consensus',
  turning: 'turning', compound: 'compound', calendar: 'calendar',
  contrarian: 'eval', pattern: 'repeat',
};

// 覆盖生肖/号码主表封顶展示数（超出用 +N 收纳，hover 看全量，展开行看全部）
const Z_CAP = 4;
const N_CAP = 6;

// 紧凑表格规格（仅信号总表，不影响其它 Tab 共用的 TABLE_SX）
const SIG_TABLE_SX = {
  '& th, & td': { border: '1px solid #d5dce6', py: 0.25, px: 0.6, fontSize: 12, whiteSpace: 'nowrap' },
  '& th': { bgcolor: '#eef2f8', fontWeight: 600, color: '#3b4656', borderBottom: '1px solid #c0cad6' },
} as const;

// 建议列：单行截断 hover 看全文（样式加在内部 span 上，td 保持 table-cell，避免边框错位）

const SOFT_COLOR: Record<string, { bg: string; fg: string }> = {
  '红': { bg: '#f2a0a0', fg: '#7a2430' },
  '蓝': { bg: '#86c5e8', fg: '#12406b' },
  '绿': { bg: '#96d6a6', fg: '#1d5c30' },
};

// 大小/单双 属性配色（对象列提醒色）
const DX_COLOR: Record<string, { bg: string; fg: string }> = {
  '大': { bg: '#f6c9a0', fg: '#7a4a10' },
  '小': { bg: '#a0c8f6', fg: '#12406b' },
  '单': { bg: '#f6d77f', fg: '#7a5a10' },
  '双': { bg: '#c9a0f6', fg: '#4a247a' },
};

// 遗漏行展开：只展示该对象所属属性的一行「遗漏热度」（与开奖侧特码统计同口径）
const OMIT_BOARD: Record<string, { key: string; cat: CatKey }> = {
  zodiac: { key: '特肖', cat: 'zodiac' },
  color: { key: '波色', cat: 'color' },
  size: { key: '大小', cat: 'size' },
  parity: { key: '单双', cat: 'parity' },
  wuxing: { key: '五行', cat: 'wuxing' },
  head: { key: '头数', cat: 'head' },
  tail: { key: '尾数', cat: 'tail' },
};

type BoardItem = { value: string; miss: number; monthCount: number; histPct: number };
type Board = { key: string; current: { value: string; run: number }; maxRun: number; items: BoardItem[] };

function OmissionHeatInline({ objectType, objectValue, board }: { objectType: string; objectValue: string; board: Board[] }) {
  const conf = OMIT_BOARD[objectType];
  if (!conf) return null;
  const b = board.find((x) => x.key === conf.key);
  if (!b) return <div className="sig-omit-heat sig-omit-loading">暂无 {conf.key} 数据</div>;
  return (
    <div className="sig-omit-heat">
      <div className="sig-omit-head">
        <span>{conf.key}</span>
        <span>连开 {b.current.value}×{b.current.run}（最长 {b.maxRun}）</span>
      </div>
      <div className="sig-omit-scale">
        {OMIT_SCALES[conf.cat].colors.map((c, i) => (
          <span key={c}><i style={{ background: c }} />{omitBandLabels(conf.cat)[i]}</span>
        ))}
      </div>
      <div className="sig-omit-items">
        {b.items.map((it) => {
          const active = String(it.value) === String(objectValue);
          return (
            <Tooltip key={it.value} title={`${conf.key}「${it.value}」历史占比 ${it.histPct}%，遗漏 ${it.miss} 期，本月 ${it.monthCount} 次`}>
              <span className={`sig-omit-cell${active ? ' active' : ''}`} style={{ background: omitColorOf(conf.cat, it.miss) }}>
                <b>{it.value}</b>
                <small>{it.miss === 0 ? '刚开' : `${it.miss}期`}</small>
                <em>本月{it.monthCount}</em>
              </span>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}

// 重肖重号汇总行：紧凑的间隔进度条（参考开奖侧连肖进度条，不放指标卡）
function PatternGapBar({ row }: { row: SignalRow }) {
  const cur = Number((row.valueText.match(/\d+/) ?? ['0'])[0]) || 0;
  const threshold = Number((row.thresholdText.match(/\d+/) ?? ['0'])[0]) || 0;
  const maxGap = row.maxOmission ?? 0;
  const scale = Math.max(10, Math.ceil(Math.max(cur, threshold, maxGap, 10) * 1.15 / 10) * 10);
  const pos = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
  return (
    <div className="sig-gap-bar">
      <div className="sig-gap-head">
        <b>{row.objectLabel}</b>
        <span>距今未重 <b>{cur}</b> 期</span>
      </div>
      <div className="sig-gap-track">
        <div className="sig-gap-fill" style={{ width: pos(cur) }} />
        {Array.from({ length: scale + 1 }, (_, i) => i).map((v) => (
          <i key={v} className={`sig-gap-tick${v % 10 === 0 ? ' major' : ''}`} style={{ left: pos(v) }} />
        ))}
        {threshold > 0 && <i className="sig-gap-th" style={{ left: pos(threshold) }} />}
        {maxGap > 0 && <i className="sig-gap-max" style={{ left: pos(maxGap) }} />}
        <span className="sig-gap-cur">当前 {cur} 期</span>
      </div>
      <div className="sig-gap-legend">
        <span>0</span>
        {threshold > 0 && <span className="th">门槛 {threshold} 期</span>}
        {maxGap > 0 && <span className="mx">历史最大 {maxGap} 期</span>}
        <span className="end">{scale} 期</span>
      </div>
    </div>
  );
}

type RowViewProps = {
  r: SignalRow; index: number; sel: boolean; open: boolean; basketMode: boolean;
  unit: number; odds: number; gross: boolean; colorByLabel: Map<string, string>;
  onToggleSelect: (key: string) => void; onToggleExpand: (key: string) => void; onGoTab: (k: string) => void;
  onOpenHistory: (t: HistTarget) => void;
  until: string;
  board: Board[];
  costMode: boolean; costAdded: boolean; onToggleCost: (r: SignalRow) => void;
};

// 行级 memo：勾选/展开某行时只重渲染该行，避免整表几百行全量重渲染（勾选性能关键）
const RowView = memo(function RowView({ r, index, sel, open, basketMode, unit, odds, gross, colorByLabel, onToggleSelect, onToggleExpand, onGoTab, onOpenHistory, until, board, costMode, costAdded, onToggleCost }: RowViewProps) {
  const softOf = (color: string | undefined) => SOFT_COLOR[color ?? ''] ?? null;
  const objBody = () => {
    let s: { bg: string; fg: string } | null = null;
    if (r.objectType === 'number') s = softOf(colorByLabel.get(r.objectLabel) ?? colorOf(Number(r.objectLabel)));
    else if (r.objectType === 'color') s = softOf(r.objectValue);
    else if (r.objectType === 'combo') s = softOf(r.objectValue.slice(1));
    else if (r.objectType === 'size' || r.objectType === 'parity') s = DX_COLOR[r.objectValue] ?? null;
    if (!s) {
      // 「兔 · 小」「龙 · 大」这类带属性的对象：整体（生肖+属性）一起按属性色着色提醒
      const m = r.objectLabel.match(/(大|小|单|双)\s*$/);
      if (m) s = DX_COLOR[m[1]] ?? null;
    }
    if (!s) return r.objectLabel;
    return <span className="ins-value" style={{ background: s.bg, color: s.fg }}>{r.objectLabel}</span>;
  };
  const objInner = () => {
    if (!r.platformId) return objBody();
    return (
      <Tooltip title="查看该栏目历史预测内容">
        <button type="button" className="ins-link" style={{ fontSize: 11.5, textAlign: 'left', padding: 0 }}
          onClick={(e) => {
            e.stopPropagation();
            onOpenHistory({ platformId: r.platformId!, platformName: r.platformName ?? '', channelName: r.channelName ?? '' });
          }}>
          {objBody()}
        </button>
      </Tooltip>
    );
  };
  const numChip = (n: string) => {
    const s = softOf(colorByLabel.get(n) ?? colorOf(Number(n)));
    return <span key={n} className="ins-num-chip" style={{ background: s?.bg ?? '#dfe3e8', color: s?.fg ?? '#3b4656' }}>{n}</span>;
  };
  // 命中时只有 1 注中奖：返还 = 单注 × 赔率（含本金）或 单注 ×（赔率+1）（不含本金），再扣掉全部覆盖成本
  const cost = r.numbers.length * unit;
  const hitNet = r.numbers.length ? unit * (gross ? odds : odds + 1) - cost : null;
  const valueStyle = r.dimension === 'streak'
    ? (r.valueText.startsWith('连断') ? { color: '#a1262b', background: '#fde0e0' } : { color: '#2e7d32', background: '#e2f3e8' })
    : (r.level === 'high' ? { color: '#a1262b', background: '#fde0e0' } : r.level === 'medium' ? { color: '#9a6200', background: '#fdf0cf' } : { color: '#2f5f9f', background: '#e4edf8' });
  const zs = r.zodiacs ?? [];
  // 明灯是反比指标：命中率低于基线才是信号，进度条要画「命中率 vs 基线」，不能画 rate/baseline 的百分比
  const inverseGauge = !!r.inverse && r.valueNum != null && r.thresholdNum != null && r.thresholdNum > 0;
  return (
    <Fragment>
      <TableRow hover selected={basketMode && sel} onClick={() => onToggleExpand(r.key)} sx={{ cursor: 'pointer' }}>
        {basketMode && (
          <TableCell className="sig-sticky-sel" padding="checkbox">
            <Checkbox size="small" checked={sel} onClick={(e) => e.stopPropagation()} onChange={() => onToggleSelect(r.key)} />
          </TableCell>
        )}
        {costMode && (
          <TableCell sx={{ width: 44, minWidth: 44, textAlign: 'center' }}>
            <Tooltip title={!r.numbers.length ? '该信号没有覆盖号码，不能加入测算' : costAdded ? '已加入成本测算，点击移除' : '加入成本测算'}>
              <span>
                <button type="button" className={`sig-cost-btn${costAdded ? ' on' : ''}`} disabled={!r.numbers.length}
                  onClick={(e) => { e.stopPropagation(); onToggleCost(r); }}>
                  {costAdded ? '✓' : '+'}
                </button>
              </span>
            </Tooltip>
          </TableCell>
        )}
        <TableCell sx={{ width: 60, minWidth: 60 }}><LevelTag level={r.level} /></TableCell>
        <TableCell className="sig-object-col">{objInner()}</TableCell>
        <TableCell>
          {r.dimensionLabel}
          {r.objectTypeLabel && (
            <span className="ins-tag" style={{ marginLeft: 4, background: '#e8ecf2', color: '#3b4656' }}>
              {r.objectTypeLabel}
            </span>
          )}
        </TableCell>
        <TableCell><span className="ins-tag" style={valueStyle}>{r.valueText}</span></TableCell>
        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
          {r.dimension === 'streak' ? (
            <Tooltip title={`当前${r.currentHit ? '连中' : '连断'}；历史最大 ${r.maxHit ?? '—'} 连 / 最大 ${r.maxMiss ?? '—'} 断`}>
              <span style={{ color: r.currentHit ? '#2e7d32' : '#b23a3a' }}>
                {r.currentHit ? `最大${r.maxHit ?? '—'}连` : `最大${r.maxMiss ?? '—'}断`}
              </span>
            </Tooltip>
          ) : r.maxOmission == null ? <span style={{ color: '#b8c0cc' }}>—</span> : <span style={{ color: '#5f6b7a' }}>{r.maxOmission} 期</span>}
        </TableCell>
        <TableCell>
          {inverseGauge ? (
            <span className="sig-split">
              <span>{r.thresholdNum!.toFixed(1)}%</span>
              {r.ratio != null && <b style={{ color: r.ratio >= 100 ? '#b23a3a' : '#3f6fb0' }}>{r.ratio.toFixed(1)}%</b>}
            </span>
          ) : (
            <span className="sig-split">
              <span>{r.thresholdText}</span>
              {r.ratio != null && <b style={{ color: r.ratio >= 100 ? '#b23a3a' : '#3f6fb0' }}>{r.ratio}%</b>}
            </span>
          )}
        </TableCell>
        <TableCell>
          {inverseGauge ? (
            <GaugeBar value={r.valueNum!} max={Math.max(100, r.thresholdNum!, r.valueNum!)}
              markers={[{ value: r.thresholdNum!, color: '#b23a3a', label: `基线 ${r.thresholdNum}%` }]}
              color={r.level === 'high' ? '#e57373' : r.level === 'medium' ? '#f0ad4e' : r.level === 'watch' ? '#90caf9' : '#b8c0cc'}
              text={<span style={{ fontSize: 9.5 }}>超阈值{r.valueNum}%</span>} width={120} />
          ) : r.ratio == null ? <span style={{ color: '#b8c0cc' }}>—</span> : (
            <GaugeBar value={r.ratio} max={Math.max(100, r.ratio)}
              markers={[{ value: 100, color: '#b23a3a', label: '100% = 阈值' }]}
              color={r.level === 'high' ? '#e57373' : r.level === 'medium' ? '#f0ad4e' : r.level === 'watch' ? '#90caf9' : '#b8c0cc'}
              text={`${r.ratio}%`} width={120} />
          )}
        </TableCell>
        <TableCell>
          <Tooltip title={r.advice}><span style={{ whiteSpace: 'nowrap' }}>{r.advice}</span></Tooltip>
        </TableCell>
        <TableCell sx={{ whiteSpace: 'nowrap' }}>
          {zs.length
            ? <span className="ins-num-chips" style={{ flexWrap: 'nowrap' }}>
                {zs.slice(0, Z_CAP).map((z) => <ZodiacChip key={z} z={z} />)}
                {zs.length > Z_CAP && (<Tooltip title={zs.join('、')}><span className="ins-num-chip sig-more">+{zs.length - Z_CAP}</span></Tooltip>)}
              </span>
            : <span style={{ color: '#b8c0cc' }}>—</span>}
        </TableCell>
        <TableCell sx={{ whiteSpace: 'nowrap' }}>
          {zs.length
            ? <span className="ins-muted" style={{ fontSize: 11 }}>{r.numbers.length} 码 · 展开看号码</span>
            : r.numbers.length
              ? <span className="ins-num-chips" style={{ flexWrap: 'nowrap' }}>
                  {r.numbers.slice(0, N_CAP).map(numChip)}
                  {r.numbers.length > N_CAP && (<Tooltip title={r.numbers.join('、')}><span className="ins-num-chip sig-more">+{r.numbers.length - N_CAP}</span></Tooltip>)}
                </span>
              : <span style={{ color: '#b8c0cc' }}>—</span>}
        </TableCell>
        <TableCell align="right">
          {hitNet != null
            ? <span className="sig-split"><span>¥{cost}</span><b title={`命中净收益 = 单注 × ${gross ? '赔率' : '（赔率+1）'} − 全部覆盖成本`} style={{ color: hitNet > 0 ? '#1e7a46' : hitNet < 0 ? '#b23a3a' : '#8a94a3' }}>{hitNet >= 0 ? '+' : ''}{hitNet.toFixed(0)}</b></span>
            : '—'}
        </TableCell>
        <TableCell sx={{ width: 52, minWidth: 52 }}>
          {DIM_TAB[r.dimension] && (
            <Tooltip title={`查看${r.dimensionLabel}完整视图`}>
              <button className="ins-link" style={{ fontSize: 11 }} onClick={(e) => { e.stopPropagation(); onGoTab(DIM_TAB[r.dimension]); }}>查看</button>
            </Tooltip>
          )}
        </TableCell>
        <TableCell sx={{ width: 200, minWidth: 200, maxWidth: 200, overflow: 'hidden' }}>
          <PlatformUrlLink url={r.platformUrl} />
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className="sig-detail">
          <TableCell colSpan={13 + (basketMode ? 1 : 0) + (costMode ? 1 : 0)} sx={{ bgcolor: '#f7f9fc', py: 0.75, px: 1.5, whiteSpace: 'normal' }}>
            <div className={`sig-detail-grid${(r.dimension === 'omission' && OMIT_BOARD[r.objectType]) || r.dimension === 'pattern' ? ' has-heat' : ''}`}>
              <div>
                <div style={{ fontSize: 11.5, color: '#3b4656' }}>
                  序号 {index + 1} · 最近时间 <b>{r.lastDate ?? '—'}</b> · 最大遗漏 <b>{r.maxOmission == null ? '—' : `${r.maxOmission} 期`}</b>
                </div>
                <div style={{ fontSize: 11.5, color: '#6b7788', marginTop: 2 }}>佐证：{r.evidence || '—'}</div>
                {(zs.length > 0 || r.numbers.length > 0) && (
                  <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                    {zs.length > 0 && <span className="ins-muted" style={{ fontSize: 11 }}>覆盖生肖</span>}
                    <span className="ins-num-chips">{zs.map((z) => <ZodiacChip key={z} z={z} />)}</span>
                    {r.numbers.length > 0 && <span className="ins-muted" style={{ fontSize: 11 }}>覆盖号码（{r.numbers.length} 码）</span>}
                    <span className="ins-num-chips">{r.numbers.map(numChip)}</span>
                  </div>
                )}
              </div>
              {r.dimension === 'omission' && OMIT_BOARD[r.objectType] && (
                <OmissionHeatInline objectType={r.objectType} objectValue={r.objectValue} board={board} />
              )}
              {r.dimension === 'pattern' && <PatternGapBar row={r} />}
            </div>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
});

export default function SignalTablePanel({
  reload = 0, apiBase = '/api/system/insights', until = '', unit = 10, odds = 47, gross = true, numberMap, onGoTab,
  basketMode = false, onSelectionChange, selectedKeys, onSelectedKeysChange,
}: {
  reload?: number; apiBase?: string; until?: string;
  unit?: number; odds?: number; gross?: boolean; numberMap?: NumberMeta[]; onGoTab?: (tab: string) => void;
  basketMode?: boolean; onSelectionChange?: (rows: SignalRow[]) => void;
  selectedKeys: Set<string>; onSelectedKeysChange: (s: Set<string>) => void;
}) {
  const { data, loading, error } = useApi<Data>(`${apiBase}/smart/signals?r=${reload}&until=${until}`);
  const { permissions } = useAuth();
  const canExportCsv = permissions.includes('system.insights.signals');
  const canCost = permissions.includes('admin.picker.cost');
  const [costKeys, setCostKeys] = useState<Set<string>>(new Set());
  const [costMsg, setCostMsg] = useState('');
  const costKeysRef = useRef(costKeys); costKeysRef.current = costKeys;
  const costKeyOf = useCallback((r: SignalRow) =>
    `${r.dimension}|${r.objectType}|${r.objectValue}|${r.platformId ?? ''}|${r.channelName ?? ''}`.slice(0, 160), []);
  useEffect(() => {
    if (!canCost) { setCostKeys(new Set()); return; }
    let alive = true;
    fetch('/api/system/cost-calc/keys?sourceType=signal', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (alive) setCostKeys(new Set(Array.isArray(d?.keys) ? d.keys : [])); })
      .catch(() => {});
    return () => { alive = false; };
  }, [canCost, reload]);
  const toggleCost = useCallback(async (r: SignalRow) => {
    if (!canCost || !r.numbers.length) return;
    const key = costKeyOf(r);
    const has = costKeysRef.current.has(key);
    const prev = new Set(costKeysRef.current);
    const next = new Set(prev);
    if (has) next.delete(key); else next.add(key);
    setCostKeys(next);
    try {
      const res = has
        ? await fetch(`/api/system/cost-calc/rows?sourceType=signal&sourceKey=${encodeURIComponent(key)}`, { method: 'DELETE' })
        : await fetch('/api/system/cost-calc/rows', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sourceType: 'signal', sourceKey: key,
              sourceName: `${r.objectLabel}${r.platformName ? ` · ${r.platformName}${r.channelName ? `/${r.channelName}` : ''}` : ''}`,
              payload: {
                numbers: r.numbers, zodiacs: r.zodiacs ?? [], title: r.objectLabel,
                platformName: r.platformName ?? '', channelName: r.channelName ?? '',
                dimension: r.dimensionLabel, date: r.lastDate ?? '', note: `${r.valueText} · ${r.advice}`,
              },
              calcDate: r.lastDate || localToday(), stake: unit || 10, odds: odds || 42, betMode: 'buy',
            }),
          });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error || '操作失败');
      setCostMsg(has ? '已移出成本测算' : '已加入成本测算');
    } catch (e: any) {
      setCostKeys(prev);
      setCostMsg(e?.message || '操作失败');
    }
  }, [canCost, costKeyOf, unit, odds]);
  const [dim, setDim] = useState<string>('all');
  const [level, setLevel] = useState<string>('all');
  const [q, setQ] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [hist, setHist] = useState<HistTarget | null>(null);
  const openHistory = useCallback((t: HistTarget) => setHist(t), []);
  // 方案篮勾选（受控于父级；仅 basketMode 显示勾选列）。
  // 性能：用 ref 持有最新 selectedKeys/data，回调保持稳定；勾选时在同一事件内批量更新
  // selKeys + basketSel（React 批处理→单次渲染），避免 effect 级联造成两次整页重渲染。
  const selRef = useRef(selectedKeys); selRef.current = selectedKeys;
  const dataRef = useRef(data); dataRef.current = data;
  const goTabRef = useRef(onGoTab); goTabRef.current = onGoTab;
  const applySelection = useCallback((next: Set<string>) => {
    onSelectedKeysChange(next);
    onSelectionChange?.((dataRef.current?.rows ?? []).filter((r) => next.has(r.key)));
  }, [onSelectedKeysChange, onSelectionChange]);
  const toggleSelect = useCallback((key: string) => {
    const x = new Set(selRef.current); x.has(key) ? x.delete(key) : x.add(key); applySelection(x);
  }, [applySelection]);
  const toggleExpand = useCallback((key: string) => setExpandedKey((prev) => prev === key ? null : key), []);
  const goTab = useCallback((k: string) => goTabRef.current?.(k), []);

  const colorByLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of numberMap ?? []) m.set(x.label, x.color);
    return m;
  }, [numberMap]);


  const rows = useMemo(() => {
    if (!data) return [];
    const kw = q.trim();
    return data.rows.filter((r) => {
      if (dim !== 'all' && r.dimension !== dim) return false;
      if (level !== 'all' && r.level !== level) return false;
      if (kw && !`${r.objectLabel}${r.advice}${r.evidence}`.includes(kw)) return false;
      return true;
    });
  }, [data, dim, level, q]);

  // CSV 导出当前筛选后的全部字段（含主表收纳的最近时间/最大遗漏/佐证）
  const exportCsv = () => {
    if (!rows.length) return;
    downloadCsv(`信号总表-${data?.month ?? ''}${until ? `-截至${until}` : ''}.csv`,
      ['序号', '级别', '维度', '对象', '当前值', '阈值', '达阈%', '最近时间', '最大遗漏', '覆盖生肖', '覆盖号码', '成本', '命中净收益', '建议', '佐证'],
      rows.map((r, i) => {
        const cost = r.numbers.length * unit;
        const hitNet = r.numbers.length ? unit * (gross ? odds : odds + 1) - cost : null;
        return [
          i + 1, LEVEL[r.level]?.label ?? r.level, r.dimensionLabel, r.objectLabel, r.valueText,
          r.thresholdText, r.ratio, r.lastDate, r.maxOmission,
          (r.zodiacs ?? []).join(' '), r.numbers.join(' '),
          cost > 0 ? cost : '', hitNet != null ? hitNet.toFixed(0) : '', r.advice, r.evidence,
        ];
      }));
    logExport({ page: '/system/insights', title: '信号总表', format: 'csv', actionCode: 'system.insights.signals', scope: `${data?.month ?? ''} 口径${until ? ` · 截至 ${until}` : ''}`, rows: rows.length });
  };

  if (loading) return <Box sx={{ flex: 1, minHeight: 220, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CircularProgress size={26} /></Box>;
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return null;

  return (
    <section className="ins-card sig-card">
      <div className="ins-card-head">
        <h2>信号总表</h2>
        <span className="ins-muted">{data.month} 口径 · 共 {rows.length} 条 · 成本 = 覆盖注数 × 单注 ¥{unit} · 命中净收益已扣全部覆盖成本 · 点击行看详情</span>
        <div className="ins-toolbar" data-no-export>
          <TextField size="small" placeholder="搜索对象 / 建议" value={q} onChange={(e) => setQ(e.target.value)}
            sx={{ ...PICKER_SX, width: 140, '& .MuiInputBase-root': { height: 30, minHeight: 30, fontSize: 12 } }} />
          <Select value={dim} onChange={(e) => setDim(e.target.value)} sx={{ ...PICKER_SX, minWidth: 96, fontSize: 12 }}>
            {DIMENSIONS.map((d) => <MenuItem key={d.key} value={d.key} sx={{ fontSize: 12.5 }}>{d.label}</MenuItem>)}
          </Select>
          <Select value={level} onChange={(e) => setLevel(e.target.value)} sx={{ ...PICKER_SX, minWidth: 96, fontSize: 12 }}>
            <MenuItem value="all" sx={{ fontSize: 12.5 }}>全部级别</MenuItem>
            <MenuItem value="high" sx={{ fontSize: 12.5 }}>强提醒</MenuItem>
            <MenuItem value="medium" sx={{ fontSize: 12.5 }}>提醒</MenuItem>
            <MenuItem value="watch" sx={{ fontSize: 12.5 }}>关注中</MenuItem>
          </Select>
          {canExportCsv && (
            <button className="ins-toggle" onClick={exportCsv} disabled={!rows.length}>导出 CSV</button>
          )}
        </div>
      </div>
      <TableContainer className="ins-table-wrap sig-wrap">
        <Table size="small" stickyHeader className={`sig-table${basketMode ? ' basket' : ''}`} sx={SIG_TABLE_SX}>
          <TableHead>
            <TableRow>
              {/* 01=浅紫 #DCD4F5（分类列）· 02=嫩绿 #DDF0C4（重点内容列）· 03=浅蓝 #D9E4F5（其余列）；级别/对象不冻结 */}
              {basketMode && (
                <TableCell className="sig-sticky-sel" padding="checkbox" sx={{ bgcolor: '#DCD4F5 !important' }}>
                  <Checkbox size="small" checked={rows.length > 0 && rows.every((r) => selectedKeys.has(r.key))}
                    indeterminate={selectedKeys.size > 0 && !rows.every((r) => selectedKeys.has(r.key))}
                    onChange={() => { const x = new Set(selectedKeys); const all = rows.length > 0 && rows.every((r) => x.has(r.key)); rows.forEach((r) => all ? x.delete(r.key) : x.add(r.key)); applySelection(x); }} />
                </TableCell>
              )}
              {canCost && <TableCell sx={{ bgcolor: '#DCD4F5 !important', color: '#1f1f1f', width: 44, minWidth: 44, textAlign: 'center' }}>测算</TableCell>}
              <TableCell sx={{ bgcolor: '#DCD4F5 !important', color: '#1f1f1f', width: 60, minWidth: 60 }}>级别</TableCell>
              <TableCell className="sig-object-col" sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>对象</TableCell>
              <TableCell sx={{ bgcolor: '#DCD4F5 !important', color: '#1f1f1f' }}>维度</TableCell>
              <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>当前值</TableCell>
              <TableCell align="right" sx={{ bgcolor: '#CFC1F0 !important', color: '#1f1f1f', border: '1px solid #9c8bd0 !important' }}>
                <Tooltip title="历史最大遗漏（遗漏 / 复合 / 重肖重号 / 位置类）；连势维度显示当前状态对应的最高连中/连断次数"><span>最大遗漏</span></Tooltip>
              </TableCell>
              <TableCell sx={{ bgcolor: '#CFC1F0 !important', color: '#1f1f1f', border: '1px solid #9c8bd0 !important' }}>
                <Tooltip title="阈值 · 当前值达到阈值的百分比（≥100% 标红）"><span>阈值 · 达阈</span></Tooltip>
              </TableCell>
              <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                <Tooltip title="进度条 = 当前值 / 阈值；红线 = 阈值；明灯维度显示命中率与基线，红虚线/红线为基线（低于基线才是信号）"><span>达阈进度</span></Tooltip>
              </TableCell>
              <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>建议</TableCell>
              <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>覆盖生肖</TableCell>
              <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>覆盖号码</TableCell>
              <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                <Tooltip title="成本 = 覆盖号码数（注数）× 单注金额；命中净收益 = 单注 × 赔率 − 全部覆盖成本（命中时只有 1 注中奖，其余覆盖注全输；赔率含本金开关与回本测算联动）"><span>成本 / 命中净收益</span></Tooltip>
              </TableCell>
              <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f', width: 52, minWidth: 52 }}>操作</TableCell>
              <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f', width: 200, minWidth: 200, maxWidth: 200 }}>平台地址</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={13 + (basketMode ? 1 : 0) + (canCost ? 1 : 0)} align="center" sx={{ py: 4, color: '#8a94a3' }}>当前没有触发阈值的信号</TableCell></TableRow>}
            {rows.map((r, i) => (
              <RowView key={r.key} r={r} index={i} sel={selectedKeys.has(r.key)} open={expandedKey === r.key}
                basketMode={basketMode} unit={unit} odds={odds} gross={gross} colorByLabel={colorByLabel}
                onToggleSelect={toggleSelect} onToggleExpand={toggleExpand} onGoTab={goTab} onOpenHistory={openHistory} until={until} board={data.omissionBoard ?? []}
                costMode={canCost} costAdded={costKeys.has(costKeyOf(r))} onToggleCost={toggleCost} />
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={{ mt: 0.75, fontSize: 11, color: '#8a94a3' }}>
        排序按信号强度（与总览同款评分）{until ? ` · 截至 ${until}` : ''}；连中→打反=买它杀的3肖（覆盖号码即杀肖号码），连断→跟随=买推荐9肖。仅数据聚合测算，不构成投注建议。
      </Box>
      <PredictionHistoryDialog
        open={!!hist}
        onClose={() => setHist(null)}
        platformId={hist?.platformId ?? null}
        platformName={hist?.platformName}
        channelName={hist?.channelName}
      />
      <Snackbar open={!!costMsg} autoHideDuration={2200} onClose={() => setCostMsg('')} message={costMsg}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </section>
  );
}
