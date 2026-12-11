'use client';
// 平台信息 · 数据清洗 Tab（2026-12-11 从 page.tsx 拆出，纯重构行为不变）。
import { useEffect, useState } from 'react';
import {
  Alert, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, MenuItem, Select, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import RefreshIcon from '@mui/icons-material/Refresh';
import CalculateOutlined from '@mui/icons-material/CalculateOutlined';
import ChecklistOutlined from '@mui/icons-material/ChecklistOutlined';
import AutoFixHighOutlined from '@mui/icons-material/AutoFixHighOutlined';
import LibraryAddCheckOutlined from '@mui/icons-material/LibraryAddCheckOutlined';
import Autorenew from '@mui/icons-material/Autorenew';
import DashboardOutlined from '@mui/icons-material/DashboardOutlined';
import BuildOutlined from '@mui/icons-material/BuildOutlined';
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import DeleteSweepOutlined from '@mui/icons-material/DeleteSweepOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import PlatformTypeTabs, { FOCUS_TAB, ALL_TAB } from '@/components/PlatformTypeTabs';
import { useConfirm } from '@/components/ConfirmProvider';
import TablePager from '@/components/TablePager';
import { addDays, localToday } from '@/lib/dates';
import { ENTRY_TYPES, checkContent } from '@/lib/entry';
import { VALIDATE_STATUS_LABEL, validatePredictionContent, type PredictionStatus } from '@/lib/predictionValidate';


const VALIDATE_TYPES = ['9肖', '8肖', '7肖', '6肖', '5肖', '4肖', '3肖', '2肖', '大小', '单双', '家野', '波色', '杀4肖', '杀2肖'];
const fmtTime = (s: string | null | undefined) => (s ? String(s).slice(0, 16) : '—');

type PreviewRow = {
  key: string; id: number | null; placeholder: boolean;
  drawDate: string; issue: string; type: string; platformId: number | null;
  platform: string; channel: string | null; content: string | null; hit: string;
  remark: string | null; sheet: string | null;
  status: 'invalid' | 'empty' | 'legacy' | 'missing' | 'filled'; statusLabel: string; reason: string;
};
type ValidateRow = {
  id: number; drawDate: string; issue: string; type: string; platform: string; channel: string | null;
  sheet: string | null; content: string | null; remark: string | null; status: PredictionStatus; statusLabel: string;
  reason: string; suggestion: string;
};

type PredEdit = {
  id: number | null; type: string; date: string; content: string; remark: string;
  source: 'validate' | 'preview' | 'placeholder';
  platformId?: number | null; platform?: string; channel?: string | null; issue?: string; sheet?: string | null;
};
type CleanSection = 'overview' | 'maintain' | 'fill' | 'detect' | 'placeholder' | 'conflict';
type PlaceholderRow = {
  id: number; drawDate: string; issue: string; type: string; platform: string;
  channel: string | null; content: string; hit: string; sourceFile: string | null;
  sheet: string | null; status: 'placeholder' | 'legacy'; remark?: string | null;
};
type PlaceholderResp = { ok: boolean; total: number; page: number; pageSize: number; rows: PlaceholderRow[] };
type CleanSummary = {
  counts: {
    total: number; placeholder: number; legacy: number; empty: number; future: number;
    orphan: number; dup: number; mismatch: number; disabled: number; pending: number;
  };
  generatedAt: string;
};
type PreviewResp = {
  mode: 'date' | 'month'; from: string; to: string; fillFrom: string; fillTo: string;
  total: number; platforms: number; problemCount: number; missing: number;
  summary: { invalid: number; empty: number; legacy: number; missing: number; filled: number };
  page: number; pageSize: number; rows: PreviewRow[];
};
type ValidateResp = {
  scanned: number; truncated: boolean; pending: number;
  summary: Record<PredictionStatus, number>;
  byType: ({ type: string; total: number } & Record<PredictionStatus, number>)[];
  rows: ValidateRow[];
};
const VALIDATE_COLOR: Record<PredictionStatus, { bg: string; fg: string }> = {
  normal: { bg: '#d9f0d5', fg: '#2e6b12' },
  placeholder: { bg: '#eef3fa', fg: '#2f5fa8' },
  legacy: { bg: '#fff3cd', fg: '#8a6100' },
  empty: { bg: '#ffe8d6', fg: '#a64b00' },
  invalid: { bg: '#fde0e0', fg: '#c62828' },
  unknown: { bg: '#ece7f7', fg: '#5e35b1' },
};
const previewColor = (s: PreviewRow['status']) => (
  s === 'missing' ? { bg: '#fff3cd', fg: '#8a6100' }
    : s === 'filled' ? { bg: '#e8f0fe', fg: '#2f5fa8' }
      : VALIDATE_COLOR[s]
);
const filterFieldSx = {
  '& .MuiInputBase-root': { height: 30, fontSize: 12.5 },
  '& .MuiInputBase-input': { height: 30, padding: '0 8px', boxSizing: 'border-box' },
  '& .MuiInputLabel-root': { fontSize: 12 },
  '& .MuiSelect-select': {
    height: '30px !important', padding: '0 26px 0 8px !important',
    display: 'flex', alignItems: 'center',
  },
  '& .MuiInputAdornment-root': { marginRight: 0 },
} as const;


function CellChip({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return <span style={{ background: bg, color: fg, borderRadius: 3, padding: '1px 6px', fontSize: 11.5, whiteSpace: 'nowrap' }}>{text}</span>;
}

export type CleanTabProps = {
  pageTabs: React.ReactNode;
  canFill: boolean;
  setToast: (s: string) => void;
  openPredEdit: (r: any, source: 'validate' | 'preview' | 'placeholder') => void;
  onRefreshMain: () => void;
  refreshKey: number;
};

export default function CleanTab({ pageTabs, canFill, setToast, openPredEdit, onRefreshMain, refreshKey }: CleanTabProps) {
  const confirm = useConfirm();
  const today = localToday();
  const [recalc, setRecalc] = useState(false);
  const [recalcHit, setRecalcHit] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [maintLoading, setMaintLoading] = useState<'clean' | 'hit' | null>(null);
  const [maintQuery, setMaintQuery] = useState<{ kind: 'clean' | 'hit'; data: any } | null>(null);
  const [opMode, setOpMode] = useState<'date' | 'month'>('date');
  const [opDate, setOpDate] = useState(today);
  const [opMonth, setOpMonth] = useState(today.slice(0, 7));
  const [opScope, setOpScope] = useState<'all' | 'focus'>('all');
  const [opType, setOpType] = useState('__all__');
  const [filling, setFilling] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [pvLoading, setPvLoading] = useState(false);
  const [pvData, setPvData] = useState<PreviewResp | null>(null);
  const [pvPage, setPvPage] = useState(0);
  const [pvPageSize, setPvPageSize] = useState(20);
  const [pvKeyword, setPvKeyword] = useState('');
  const [pvFilledBatch, setPvFilledBatch] = useState('');
  const [pvCollapsed, setPvCollapsed] = useState(false);
  const [vType, setVType] = useState('__all__');
  const [vFrom, setVFrom] = useState('');
  const [vTo, setVTo] = useState('');
  const [vRange, setVRange] = useState<'' | '7' | '30' | 'month' | 'all'>('');
  const [vKw, setVKw] = useState('');
  const [vStatus, setVStatus] = useState<'' | PredictionStatus>('');
  const [vRunning, setVRunning] = useState(false);
  const [vData, setVData] = useState<ValidateResp | null>(null);
  const [vPage, setVPage] = useState(0);
  const [vPageSize, setVPageSize] = useState(20);
  const [vCollapsed, setVCollapsed] = useState(false);
  const [dupData, setDupData] = useState<any>(null);
  const [dupLoading, setDupLoading] = useState(false);
  const [cleanSection, setCleanSection] = useState<CleanSection>('overview');
  const [cleanSummary, setCleanSummary] = useState<CleanSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [mFrom, setMFrom] = useState('');
  const [mTo, setMTo] = useState('');
  const [mType, setMType] = useState('__all__');
  const [mScope, setMScope] = useState<'all' | 'focus'>('all');
  const [vSel, setVSel] = useState<Set<number>>(new Set());
  const [pvSel, setPvSel] = useState<Set<number>>(new Set());
  const [phFrom, setPhFrom] = useState('');
  const [phTo, setPhTo] = useState('');
  const [phType, setPhType] = useState('__all__');
  const [phScope, setPhScope] = useState<'all' | 'focus'>('all');
  const [phKw, setPhKw] = useState('');
  const [phPage, setPhPage] = useState(0);
  const [phPageSize, setPhPageSize] = useState(20);
  const [phData, setPhData] = useState<PlaceholderResp | null>(null);
  const [phLoading, setPhLoading] = useState(false);
  const [phSel, setPhSel] = useState<Set<number>>(new Set());
  const [phDeleting, setPhDeleting] = useState(false);

  useEffect(() => { if (!pvData) setPvCollapsed(false); }, [pvData]);
  useEffect(() => { if (!vData) setVCollapsed(false); }, [vData]);
  useEffect(() => { setVSel(new Set()); }, [vStatus, vType, vFrom, vTo, vKw, vPage, vPageSize]);
  useEffect(() => { setMaintQuery(null); }, [mFrom, mTo, mType, mScope]);
  useEffect(() => { setPhData(null); setPhSel(new Set()); }, [phFrom, phTo, phType, phScope, phKw]);
  // 父级编辑弹窗保存/删除后联动刷新（refreshKey 计数变化）
  useEffect(() => { if (refreshKey > 0) void loadCleanSummary(); }, [refreshKey]);

  const maintFilterBody = () => ({
    from: mFrom, to: mTo, type: mType === '__all__' ? '' : mType, scope: mScope,
  });

  const loadCleanSummary = async () => {
    setSummaryLoading(true);
    try {
      const r = await fetch('/api/config/platforms/cleanup-summary', { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (r.ok && !d.error) setCleanSummary(d as CleanSummary);
    } catch { /* 概览失败不影响其它功能 */ } finally { setSummaryLoading(false); }
  }

  const openPlaceholderSection = () => {
    setCleanSection('placeholder');
    if (!phData) void loadPlaceholders(0, phPageSize);
  }

  const loadPlaceholders = async (targetPage = 0, size = phPageSize) => {
    setPhLoading(true);
    try {
      const r = await fetch('/api/config/platforms/placeholders', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: phFrom, to: phTo, type: phType === '__all__' ? '' : phType,
          scope: phScope, keyword: phKw.trim(), page: targetPage + 1, pageSize: size,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '查询失败'); return; }
      setPhData(d as PlaceholderResp);
      setPhPage(targetPage);
      setPhPageSize(size);
      setPhSel(new Set());
    } catch (e) { setToast(String(e)); } finally { setPhLoading(false); }
  }

  const deletePlaceholders = async (mode: 'selected' | 'filtered') => {
    if (!canFill) { setToast('清理占位需要「预测数据录入 / 编辑」权限'); return; }
    const ids = mode === 'selected' ? [...phSel] : [];
    if (mode === 'selected' && !ids.length) { setToast('请先勾选要删除的占位记录'); return; }
    const total = mode === 'filtered' ? (phData?.total ?? 0) : ids.length;
    if (!total) { setToast('没有可清理的记录'); return; }
    if (!await confirm(mode === 'filtered'
      ? `将按当前筛选条件删除 ${total} 条「不确定 / 不明确」占位记录（软删除，可由补录重新生成）。确认？`
      : `删除选中的 ${total} 条占位记录（软删除）？`)) return;
    setPhDeleting(true);
    try {
      const r = await fetch('/api/config/platforms/placeholders/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: mode === 'selected' ? ids : undefined, filters: mode === 'filtered' ? { from: phFrom, to: phTo, type: phType === '__all__' ? '' : phType, scope: phScope, keyword: phKw.trim() } : undefined, confirm: true }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '清理失败'); return; }
      setToast(`已清理占位 ${d.deleted ?? 0} 条`);
      setPhSel(new Set());
      await loadPlaceholders(0, phPageSize);
      await loadCleanSummary();
    } catch (e) { setToast(String(e)); } finally { setPhDeleting(false); }
  }

  const toggleId = (setter: (fn: (prev: Set<number>) => Set<number>) => void, id: number) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const deleteOnePlaceholder = async (id: number) => {
    if (!canFill) { setToast('删除占位需要「预测数据录入 / 编辑」权限'); return; }
    if (!await confirm('删除这条占位记录（软删除）？', { danger: true })) return;
    setPhDeleting(true);
    try {
      const r = await fetch('/api/config/platforms/placeholders/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [id], confirm: true }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '删除失败'); return; }
      setToast('已删除占位 1 条');
      setPhSel((prev) => { const n = new Set(prev); n.delete(id); return n; });
      await loadPlaceholders(phPage, phPageSize);
      await loadCleanSummary();
    } catch (e) { setToast(String(e)); } finally { setPhDeleting(false); }
  }

  const batchDeletePredictions = async (ids: number[], after: () => void | Promise<void>) => {
    if (!canFill) { setToast('批量删除需要「预测数据录入 / 编辑」权限'); return; }
    if (!ids.length) { setToast('请先勾选记录'); return; }
    if (!await confirm(`删除选中的 ${ids.length} 条预测记录（软删除）？`, { danger: true })) return;
    const r = await fetch(`/api/admin/predictions?ids=${ids.join(',')}`, { method: 'DELETE' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) { setToast(d.error || '删除失败'); return; }
    setToast(`已删除 ${d.deleted ?? ids.length} 条`);
    await after();
    await loadCleanSummary();
  }

  const cleanData = async () => {
    if (cleaning) return;
    setCleaning(true);
    try {
      const r = await fetch('/api/config/platforms/clean', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: false, ...maintFilterBody() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '检查失败'); return; }
      const typeText = Object.entries(d.byType ?? {}).map(([k, v]) => `${k} ${v}`).join('、');
      const lines: string[] = [];
      if (d.fixable) lines.push(`· 预测内容/被杀内容可修复 ${d.fixable} 条${typeText ? `（${typeText}）` : ''}${d.contentFixed ? `，其中内容规范化 ${d.contentFixed} 条` : ''}${d.jiayeFixed ? `（家野单字 ${d.jiayeFixed} 条）` : ''}${d.placeholderFixed ? `，清空占位被杀 ${d.placeholderFixed} 条` : ''}`);
      if (d.invalid) lines.push(`· 预测内容无法识别 ${d.invalid} 条（不修改）`);
      if (d.mismatch) lines.push(`· 预测类型与平台信息不一致 ${d.mismatch} 条（不修改）`);
      if (!d.fixable) { setToast(`检查 ${d.scanned} 条：${lines.join('；') || '数据正常'}`); return; }
      if (!await confirm(`检查 ${d.scanned} 条预测：\n${lines.join('\n')}\n\n确认规范化预测内容（「不明确」统一为「不确定」并清空被杀；家野统一为「家禽/野兽」）并按玩法更正「被杀内容」吗？`)) return;
      const r2 = await fetch('/api/config/platforms/clean', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: true, ...maintFilterBody() }),
      });
      const d2 = await r2.json().catch(() => ({}));
      if (!r2.ok || d2.error) { setToast(d2.error || '清洗失败'); return; }
      setToast(`已清洗 ${d2.fixed} 条（内容规范化 ${d2.contentFixed ?? 0} 条${d2.jiayeFixed ? `，其中家野 ${d2.jiayeFixed} 条` : ''}、清空占位被杀 ${d2.placeholderFixed ?? 0} 条）；未识别 ${d2.invalid} 条、类型不一致 ${d2.mismatch} 条未修改`);
      onRefreshMain();
      void loadCleanSummary();
      setMaintQuery(null);
    } catch (e) {
      setToast(String(e));
    } finally {
      setCleaning(false);
    }
  }


  const recalcHistoryHit = async () => {
    if (recalcHit) return;
    setRecalcHit(true);
    try {
      const r = await fetch('/api/config/platforms/recalc-hit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: false, ...maintFilterBody() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '检查失败'); return; }
      if (!d.changed) { setToast(`命中口径已一致：检查 ${d.scanned} 条，无需修改`); return; }
      const detail = Object.entries(d.byType ?? {}).map(([k, v]) => `${k} ${v} 条`).join('、');
      if (!await confirm(`检查 ${d.scanned} 条预测记录，发现 ${d.changed} 条命中结果不一致：\n${detail}\n\n确认按玩法重算并写库？写库后会自动刷新平台历史连势。`)) return;
      const r2 = await fetch('/api/config/platforms/recalc-hit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: true, ...maintFilterBody() }),
      });
      const d2 = await r2.json().catch(() => ({}));
      if (!r2.ok || d2.error) { setToast(d2.error || '重算失败'); return; }
      setToast(`已重算命中 ${d2.changed} 条；历史连势更新 ${d2.streak?.updated ?? 0} 个平台`);
      onRefreshMain();
      void loadCleanSummary();
      setMaintQuery(null);
    } catch (e) {
      setToast(String(e));
    } finally {
      setRecalcHit(false);
    }
  }

  const recalcHist = async () => {
    if (recalc) return;
    setRecalc(true);
    try {
      const r = await fetch('/api/config/platforms/recalc', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '计算失败'); return; }
      setToast(`已更新 ${d.updated} 个平台的历史连中/连断（无结算记录 ${d.noData} 个）`);
      onRefreshMain();
    } catch (e) {
      setToast(String(e));
    } finally {
      setRecalc(false);
    }
  }

  const queryMaint = async (kind: 'clean' | 'hit') => {
    if (maintLoading) return;
    setMaintLoading(kind);
    try {
      const r = await fetch(`/api/config/platforms/${kind === 'clean' ? 'clean' : 'recalc-hit'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apply: false, ...maintFilterBody() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '查询失败'); return; }
      setMaintQuery({ kind, data: d });
    } catch (e) { setToast(String(e)); } finally { setMaintLoading(null); }
  }

  const queryDupConflicts = async () => {
    if (dupLoading) return;
    setDupLoading(true);
    try {
      const r = await fetch('/api/config/platforms/rename-conflicts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: false }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '查询失败'); return; }
      setDupData(d);
    } catch (e) { setToast(String(e)); } finally { setDupLoading(false); }
  }

  const applyDupConflicts = async () => {
    if (dupLoading || !dupData?.renames) return;
    if (!await confirm(`发现 ${dupData.groups?.length ?? 0} 组同名栏目冲突，将保留每组 id 最小的栏目，其余按类型加后缀：\n${(dupData.groups ?? []).map((g: any) => `· ${g.platName} / ${g.channel} → ${g.items.filter((x: any) => x.action === 'rename').map((x: any) => x.newChannel).join('、')}`).join('\n')}\n\n确认执行数据改名？不会修改数据库结构。`)) return;
    setDupLoading(true);
    try {
      const r = await fetch('/api/config/platforms/rename-conflicts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: true }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '清洗失败'); return; }
      setToast(`同名栏目清洗完成：重命名 ${d.renamed} 个栏目`);
      await queryDupConflicts();
    } catch (e) { setToast(String(e)); } finally { setDupLoading(false); }
  }

  const fillDefaults = async () => {
    if (filling) return;
    if (!pvData) { setToast('请先查询需要处理的数据'); return; }
    if (!canFill) { setToast('补默认值需要「预测数据录入 / 编辑」权限'); return; }
    const scope = opScope === 'focus' ? '重点关注平台' : '全部启用平台';
    const typeText = opType === '__all__' ? '全部类型' : opType;
    const typeParam = opType === '__all__' ? '' : opType;
    if (opMode === 'date') {
      if (opDate > today) { setToast('只能为今天及以前的日期补默认值'); return; }
      if (!await confirm(`给 ${opDate}（${scope} / ${typeText}）未录入的平台补默认值「不确定」？\n仅补缺失，不覆盖已有记录；补完可点「更新结果」结算。`)) return;
      setFilling(true);
      try {
        const r = await fetch('/api/admin/predictions/fill-default', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ date: opDate, group: opScope === 'focus' ? FOCUS_TAB : ALL_TAB, type: typeParam, keyword: pvKeyword.trim() }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.error) { setToast(d.error || '补默认值失败'); return; }
        setToast(`已补 ${d.inserted} 条（缺失 ${d.missing} 条），可点「更新结果」结算`);
        applyFillToPreview(d);
        void loadCleanSummary();
      } catch (e) { setToast(String(e)); } finally { setFilling(false); }
      return;
    }

    if (opMonth > today.slice(0, 7)) { setToast('不能为未来月份补默认值'); return; }
    if (!await confirm(`给 ${opMonth}（${scope} / ${typeText}）未录入的平台补默认值「不确定」？\n历史月份补完整月；当月只补到前天；仅补已有开奖的日期，不覆盖已有记录。\n补完可点「更新结果」结算。`)) return;
    setFilling(true);
    try {
      const r = await fetch('/api/platform/monthly/fill-default', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: opMonth, focus: opScope === 'focus', type: typeParam, keyword: pvKeyword.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '补默认值失败'); return; }
      setToast(d.inserted
        ? `已补 ${d.inserted} 条（${d.from} ~ ${d.to}，${d.days} 个开奖日），可点「更新结果」结算`
        : `没有需要补的记录（${d.from}${d.to ? ` ~ ${d.to}` : ''}）`);
      applyFillToPreview(d);
        void loadCleanSummary();
    } catch (e) { setToast(String(e)); } finally { setFilling(false); }
  }

  const updateResults = async () => {
    if (updating) return;
    if (!pvData) { setToast('请先查询需要处理的数据'); return; }
    const label = opMode === 'date' ? opDate : opMonth;
    const typeParam = opType === '__all__' ? '' : opType;
    if (!await confirm(`按开奖数据重算 ${label} 当前查询范围内的预测结果（含待开奖 → 命中/未命中；不确定/不明确占位跳过）？`)) return;
    setUpdating(true);
    try {
      const r = await fetch('/api/predictions/recalc', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(opMode === 'date' ? { date: opDate } : { month: opMonth }),
          scope: opScope, type: typeParam, keyword: pvKeyword.trim(),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '更新失败'); return; }
      setToast(`已更新 ${d.changed} 条结果${d.settled ? `（其中待开奖结算 ${d.settled} 条）` : ''}`);
      const hitMap = new Map<number, string>(
        (d.changes ?? []).map((c: any) => [Number(c.id), String(c.to)]),
      );
      setPvData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          rows: prev.rows.map((r) => (r.id != null && hitMap.has(Number(r.id))
            ? { ...r, hit: hitMap.get(Number(r.id)) ?? r.hit }
            : r)),
        };
      });
      void loadCleanSummary();
    } catch (e) { setToast(String(e)); } finally { setUpdating(false); }
  }

  const runValidate = async () => {
    if (vRunning) return;
    if (vFrom && vTo && vFrom > vTo) { setToast('开始日期不能晚于结束日期'); return; }
    // 重新检测先清空旧结果，避免加载期间仍显示上一次数据
    setVData(null);
    setVRunning(true);
    setVPage(0);
    try {
      const r = await fetch('/api/config/platforms/validate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ types: vType && vType !== '__all__' ? [vType] : [], from: vFrom, to: vTo, keyword: vKw.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '检测失败'); return; }
      setVData(d);
      setVSel(new Set());
      setToast(`检测完成：扫描 ${d.scanned} 条，异常 ${d.summary.invalid}、空值 ${d.summary.empty}、待清洗 ${d.summary.legacy}`);
    } catch (e) { setToast(String(e)); } finally { setVRunning(false); }
  }

  const loadPreview = async (targetPage = 0, size = pvPageSize, batch = pvFilledBatch) => {
    if (pvLoading) return;
    if (opMode === 'date' && !opDate) { setToast('请选择日期'); return; }
    if (opMode === 'month' && !opMonth) { setToast('请选择月份'); return; }
    setPvLoading(true);
    try {
      const r = await fetch('/api/config/platforms/cleanup-preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: opMode,
          date: opMode === 'date' ? opDate : '',
          month: opMode === 'month' ? opMonth : '',
          scope: opScope,
          type: opType === '__all__' ? '' : opType,
          keyword: pvKeyword.trim(),
          filledBatch: batch,
          page: targetPage + 1,
          pageSize: size,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '查询失败'); return; }
      setPvData(d);
      setPvPage(targetPage);
      setPvPageSize(size);
      setPvFilledBatch(batch);
      setPvSel(new Set());
    } catch (e) { setToast(String(e)); } finally { setPvLoading(false); }
  }

  const runPreviewQuery = () => {
    // 查询前先清空旧列表，避免把上一次结果误认为本次结果
    setPvData(null);
    setPvPage(0);
    setPvFilledBatch('');
    void loadPreview(0, pvPageSize, '');
  }

  const applyFillToPreview = (d: any) => {
    setPvFilledBatch(d.batch || '');
    setPvData((prev) => {
      if (!prev) return prev;
      const ids = new Map<string, number>(
        (d.insertedRows ?? []).map((x: any) => [`${x.d}|${Number(x.p)}`, Number(x.id)]),
      );
      const rows = prev.rows.map((r) => {
        if (r.status !== 'missing') return r;
        const id = ids.get(`${r.drawDate}|${Number(r.platformId)}`);
        if (id == null) return r;
        return {
          ...r, id, status: 'filled' as const, statusLabel: '已补录',
          content: '不确定', hit: '待开奖', reason: '默认补录值「不确定」',
        };
      });
      const inserted = Number(d.inserted ?? 0);
      const summary = {
        ...prev.summary,
        missing: Math.max(0, prev.summary.missing - inserted),
        filled: prev.summary.filled + inserted,
      };
      return { ...prev, rows, summary, missing: summary.missing };
    });
  }

// openPredEdit 由父组件（编辑弹窗宿主）提供



  const setValidateRange = (kind: '7' | '30' | 'month' | 'all') => {
    setVRange(kind);
    if (kind === 'all') { setVFrom(''); setVTo(''); }
    else if (kind === 'month') { setVFrom(`${today.slice(0, 7)}-01`); setVTo(today); }
    else { setVFrom(addDays(today, kind === '7' ? -6 : -29)); setVTo(today); }
    setVData(null);
    setVPage(0);
  }

  const vRows = (vData?.rows ?? []).filter((r) => !vStatus || r.status === vStatus);
  const vShown = vRows.slice(vPage * vPageSize, vPage * vPageSize + vPageSize);
  const pvIds = (pvData?.rows ?? []).filter((r) => r.id != null).map((r) => Number(r.id));
  const pvAllSel = pvIds.length > 0 && pvIds.every((id) => pvSel.has(id));
  const pvSomeSel = pvIds.some((id) => pvSel.has(id));
  const vIds = vShown.filter((r) => r.id != null).map((r) => Number(r.id));
  const vAllSel = vIds.length > 0 && vIds.every((id) => vSel.has(id));
  const vSomeSel = vIds.some((id) => vSel.has(id));

  return (
        <div className="dash-card" style={{ padding: '14px 18px' }}>
          <div style={{ marginBottom: 12 }}>{pageTabs}</div>
          <div className="clean-shell">
            <aside className="clean-nav">
              <div className="clean-nav-title">数据清洗</div>
              <button className={`clean-nav-item ${cleanSection === 'overview' ? 'on' : ''}`} onClick={() => setCleanSection('overview')}>
                <DashboardOutlined sx={{ fontSize: 16 }} /><span>概览</span>
              </button>
              <button className={`clean-nav-item ${cleanSection === 'maintain' ? 'on' : ''}`} onClick={() => setCleanSection('maintain')}>
                <BuildOutlined sx={{ fontSize: 16 }} /><span>数据维护</span>
              </button>
              <button className={`clean-nav-item ${cleanSection === 'fill' ? 'on' : ''}`} onClick={() => setCleanSection('fill')}>
                <LibraryAddCheckOutlined sx={{ fontSize: 16 }} /><span>补录与结算</span>
              </button>
              <button className={`clean-nav-item ${cleanSection === 'detect' ? 'on' : ''}`} onClick={() => setCleanSection('detect')}>
                <FactCheckOutlined sx={{ fontSize: 16 }} /><span>数据检测</span>
                {cleanSummary && (cleanSummary.counts.empty + cleanSummary.counts.legacy) > 0 && <span className="clean-nav-badge warn">{cleanSummary.counts.empty + cleanSummary.counts.legacy}</span>}
              </button>
              <button className={`clean-nav-item ${cleanSection === 'placeholder' ? 'on' : ''}`} onClick={openPlaceholderSection}>
                <DeleteSweepOutlined sx={{ fontSize: 16 }} /><span>占位清理</span>
                {cleanSummary && cleanSummary.counts.placeholder > 0 && <span className="clean-nav-badge">{cleanSummary.counts.placeholder}</span>}
              </button>
              <button className={`clean-nav-item ${cleanSection === 'conflict' ? 'on' : ''}`} onClick={() => setCleanSection('conflict')}>
                <ContentCopyOutlined sx={{ fontSize: 16 }} /><span>同名栏目冲突</span>
                {cleanSummary && cleanSummary.counts.dup > 0 && <span className="clean-nav-badge warn">{cleanSummary.counts.dup}</span>}
              </button>
              <div className="clean-nav-foot">
                检测只读；清洗/重算/删除均二次确认，删除为软删除。
              </div>
            </aside>
            <main className="clean-main">
              {cleanSection === 'overview' && (
                <>
                  <div className="clean-section-head">
                    <div>
                      <h3>数据清洗概览</h3>
                      <p>先检测、再处理。占位值不参与连势；删除为软删除，可由补录重新生成。</p>
                    </div>
                    <Button size="small" variant="outlined" disabled={summaryLoading} onClick={() => void loadCleanSummary()}
                      startIcon={summaryLoading ? <CircularProgress size={14} /> : <RefreshIcon />}>刷新</Button>
                  </div>
                  <div className="clean-stat-grid">
                    {([
                      ['总预测', cleanSummary?.counts.total ?? 0, '全部未删除记录', ''],
                      ['占位记录', cleanSummary?.counts.placeholder ?? 0, `其中旧占位 ${cleanSummary?.counts.legacy ?? 0} 条`, 'placeholder'],
                      ['空内容', cleanSummary?.counts.empty ?? 0, '内容为空/空白', 'detect'],
                      ['已有开奖仍待开奖', cleanSummary?.counts.pending ?? 0, '需执行重算命中', 'maintain'],
                      ['未来日期', cleanSummary?.counts.future ?? 0, '日期大于今天', ''],
                      ['孤儿平台', cleanSummary?.counts.orphan ?? 0, 'platform_id 无对应平台', ''],
                      ['重复组合', cleanSummary?.counts.dup ?? 0, '同平台/日期/期号/类型', ''],
                      ['类型不一致', cleanSummary?.counts.mismatch ?? 0, '预测类型 ≠ 平台类型', ''],
                      ['停用平台历史', cleanSummary?.counts.disabled ?? 0, '平台已停用的历史预测', ''],
                    ] as const).map(([label, value, hint, target]) => (
                      <button key={label} type="button" className={`clean-stat ${target ? 'clickable' : ''} ${value > 0 && (target === 'placeholder' || label === '空内容' || label === '已有开奖仍待开奖') ? 'bad' : ''}`}
                        onClick={() => { if (target === 'placeholder') openPlaceholderSection(); else if (target) setCleanSection(target as CleanSection); }}>
                        <span>{label}</span>
                        <b>{value.toLocaleString('zh-CN')}</b>
                        <em>{hint}</em>
                      </button>
                    ))}
                  </div>
                  <div className="clean-panel" style={{ marginTop: 12 }}>
                    <div className="clean-panel-title">建议处理顺序</div>
                    <div className="clean-steps">
                      <span>① 数据检测 / 占位清理：先看清异常与占位</span>
                      <span>② 数据维护：清洗内容、重算命中、刷新历史连势</span>
                      <span>③ 补录与结算：补缺失、更新结果</span>
                      <span>④ 同名栏目冲突：按类型重命名</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                      <Button size="small" variant="contained" onClick={openPlaceholderSection} startIcon={<DeleteSweepOutlined />}>去占位清理</Button>
                      <Button size="small" variant="outlined" onClick={() => setCleanSection('detect')} startIcon={<FactCheckOutlined />}>去数据检测</Button>
                      <Button size="small" variant="outlined" onClick={() => setCleanSection('conflict')} startIcon={<ContentCopyOutlined />}>去同名冲突</Button>
                    </div>
                  </div>
                  <div className="clean-panel" style={{ marginTop: 12 }}>
                    <div className="clean-panel-title">其他可检查项</div>
                    <div className="clean-steps" style={{ gap: '6px 20px' }}>
                      <span>空内容 <b>{cleanSummary?.counts.empty ?? 0}</b> 条 → 数据检测筛选「空值」后编辑/删除</span>
                      <span>格式异常 → 到「数据检测」按类型校验后筛选「异常」</span>
                      <span>未来日期 <b>{cleanSummary?.counts.future ?? 0}</b> 条 → 到预测录入修正或删除</span>
                      <span>孤儿平台 <b>{cleanSummary?.counts.orphan ?? 0}</b> 条 → 平台已删除/id 为空，建议清理</span>
                      <span>重复组合 <b>{cleanSummary?.counts.dup ?? 0}</b> 组 → 同平台/日期/期号/类型重复，建议保留一条</span>
                      <span>类型不一致 <b>{cleanSummary?.counts.mismatch ?? 0}</b> 条 → 预测类型 ≠ 平台类型，需人工确认</span>
                      <span>停用平台历史 <b>{cleanSummary?.counts.disabled ?? 0}</b> 条 → 保留历史，不计入启用平台统计</span>
                    </div>
                  </div>
                </>
              )}
              {cleanSection === 'maintain' && (
                <>
                  <div className="clean-section-head">
                    <div><h3>数据维护</h3><p>按范围先查询、确认后再写库；数据清洗与重算命中都支持日期/类型/平台范围。</p></div>
                  </div>
                  <div className="clean-panel">
          <div style={{ marginTop: 0, fontSize: 13, fontWeight: 700, color: '#3b4656' }}>维护操作与查询结果</div>
          <div className="clean-filter-row" style={{ marginTop: 8 }}>
            <TextField size="small" type="date" label="开始" value={mFrom} onChange={(e) => setMFrom(e.target.value)}
              sx={{ ...filterFieldSx, width: 150 }} slotProps={{ inputLabel: { shrink: true } }} />
            <span style={{ color: '#8a94a3' }}>~</span>
            <TextField size="small" type="date" label="结束" value={mTo} onChange={(e) => setMTo(e.target.value)}
              sx={{ ...filterFieldSx, width: 150 }} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField select size="small" value={mType} onChange={(e) => setMType(e.target.value)}
              sx={{ ...filterFieldSx, width: 120 }}>
              <MenuItem value="__all__">全部类型</MenuItem>
              {ENTRY_TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
            </TextField>
            <TextField select size="small" value={mScope} onChange={(e) => setMScope(e.target.value as 'all' | 'focus')}
              sx={{ ...filterFieldSx, width: 140 }}>
              <MenuItem value="all">全部平台</MenuItem>
              <MenuItem value="focus">重点关注平台</MenuItem>
            </TextField>
            <Button size="small" variant="text" onClick={() => { setMFrom(''); setMTo(''); setMType('__all__'); setMScope('all'); }}>重置</Button>
            <span style={{ fontSize: 11.5, color: '#8a94a3' }}>不选日期 = 全部；清洗/重算只处理该范围</span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <Tooltip title="按预测类型规范化预测内容、「不明确」统一为「不确定」、重算被杀内容；并检查无法识别和类型不一致的记录">
              <Button size="small" variant="outlined" disabled={cleaning} onClick={cleanData}
                startIcon={cleaning ? <CircularProgress size={14} /> : <AutoFixHighOutlined />}>数据清洗</Button>
            </Tooltip>
            <Button size="small" variant="text" disabled={!!maintLoading} onClick={() => queryMaint('clean')}
              startIcon={maintLoading === 'clean' ? <CircularProgress size={12} /> : undefined}
              sx={{ minWidth: 0, px: 0.8, fontSize: 12 }}>查询待清洗</Button>
            <Tooltip title="按玩法重新判定所有已结算及待开奖记录的命中/未命中（先检查、确认后再写库），并自动刷新历史连势">
              <Button size="small" variant="outlined" disabled={recalcHit} onClick={recalcHistoryHit}
                startIcon={recalcHit ? <CircularProgress size={14} /> : <ChecklistOutlined />}>重算历史命中</Button>
            </Tooltip>
            <Button size="small" variant="text" disabled={!!maintLoading} onClick={() => queryMaint('hit')}
              startIcon={maintLoading === 'hit' ? <CircularProgress size={12} /> : undefined}
              sx={{ minWidth: 0, px: 0.8, fontSize: 12 }}>查询命中差异</Button>
            <Tooltip title="按已结算的预测记录重算所有平台的历史最长连中/连断，并写回平台列表的「历史连中/历史连断」列">
              <Button size="small" variant="outlined" disabled={recalc} onClick={recalcHist}
                startIcon={recalc ? <CircularProgress size={14} /> : <CalculateOutlined />}>计算历史连势</Button>
            </Tooltip>
          </div>
          <p className="dash-note" style={{ margin: '8px 0 0' }}>
            数据清洗：修正预测内容/被杀内容；重算历史命中：修正命中结果并刷新连势；计算历史连势：只刷新平台最长连中/连断。
          </p>

          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 12.5, color: '#5b6673', minHeight: 20 }}>
              {!maintQuery ? '尚未查询，点击「查询待清洗」或「查询命中差异」查看待处理明细。'
                : maintQuery.kind === 'clean' ? (
                  <>数据清洗查询：扫描 <b>{maintQuery.data.scanned}</b> 条 · 可修复 <b>{maintQuery.data.fixable}</b> 条
                    {maintQuery.data.contentFixed ? ` · 内容规范化 ${maintQuery.data.contentFixed} 条` : ''}
                    {maintQuery.data.placeholderFixed ? ` · 清空占位被杀 ${maintQuery.data.placeholderFixed} 条` : ''}
                    {maintQuery.data.invalid ? ` · 无法识别 ${maintQuery.data.invalid} 条` : ''}
                  </>
                ) : (
                  <>重算命中查询：扫描 <b>{maintQuery.data.scanned}</b> 条 · 命中结果不一致 <b>{maintQuery.data.changed}</b> 条</>
                )}
            </div>
            <div style={{ overflow: 'auto', maxHeight: 360, border: '1px solid #e5e9ef', borderRadius: 10, marginTop: 8 }}>
              <Table size="small" sx={{
                width: '100%', minWidth: 900,
                '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12.5 },
                '& td': { fontSize: 12, color: '#4a5563' },
                '& th, & td': { px: 1.1, py: 0.65 },
              }}>
                <TableHead><TableRow>
                  <TableCell width="10%">日期</TableCell>
                  <TableCell width="7%">期号</TableCell>
                  <TableCell width="7%">类型</TableCell>
                  <TableCell width="18%">平台 / 栏目</TableCell>
                  <TableCell width="28%">预测内容</TableCell>
                  <TableCell>{maintQuery?.kind === 'hit' ? '结果变化' : '处理说明'}</TableCell>
                </TableRow></TableHead>
                <TableBody>
                  {(maintQuery?.data.samples ?? []).map((x: any) => (
                    <TableRow key={x.id} hover>
                      <TableCell>{x.date ?? '—'}</TableCell>
                      <TableCell>{x.issue ?? '—'}</TableCell>
                      <TableCell>{x.type}</TableCell>
                      <TableCell>{x.platform}{x.channel ? ` / ${x.channel}` : ''}</TableCell>
                      <TableCell title={x.content} sx={{ maxWidth: 300, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.content || '（空）'}</TableCell>
                      <TableCell>
                        {maintQuery?.kind === 'hit' ? `${x.from} → ${x.to}`
                          : (x.expected || '按玩法重算被杀内容')}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!(maintQuery?.data.samples ?? []).length && (
                    <TableRow><TableCell colSpan={6} align="center" sx={{ color: '#8a94a3', py: 3 }}>
                      {!maintQuery ? '查询结果为空' : maintQuery.kind === 'clean' ? '没有需要清洗的记录' : '命中结果已一致，无需重算'}
                    </TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            {maintQuery && (
              <div style={{ fontSize: 11.5, color: '#8a94a3', marginTop: 6 }}>
                查询最多展示前 200 条；实际执行仍以完整扫描结果为准，执行前会再次确认总数。
              </div>
            )}
          </div>
                  </div>
                </>
              )}
              {cleanSection === 'fill' && (
                <>
                  <div className="clean-section-head">
                    <div><h3>补录与结算</h3><p>先按日期/月份查询问题与空置，再补默认值或更新结果；只作用于当前查询范围。</p></div>
                  </div>
                  <div className="clean-panel">
          <div style={{ marginTop: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#3b4656' }}>查询范围与操作</div>
              <span style={{ flex: 1 }} />
              {pvData && (
                <Button size="small" variant="text" onClick={() => setPvCollapsed((v) => !v)}
                  sx={{ minWidth: 0, px: 1, fontSize: 12 }}>{pvCollapsed ? '展开列表' : '收起列表'}</Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
              <div className="pill-row">
                <button className={`pill${opMode === 'date' ? ' active' : ''}`} onClick={() => { setOpMode('date'); setPvData(null); setPvPage(0); }}>按日</button>
                <button className={`pill${opMode === 'month' ? ' active' : ''}`} onClick={() => { setOpMode('month'); setPvData(null); setPvPage(0); }}>按月</button>
              </div>
              {opMode === 'date' ? (
                <TextField size="small" type="date" label="日期" value={opDate} onChange={(e) => { setOpDate(e.target.value); setPvData(null); setPvPage(0); }}
                  sx={{ ...filterFieldSx, width: 160 }} slotProps={{ htmlInput: { max: today }, inputLabel: { shrink: true } }} />
              ) : (
                <TextField size="small" type="month" label="月份" value={opMonth} onChange={(e) => { setOpMonth(e.target.value); setPvData(null); setPvPage(0); }}
                  sx={{ ...filterFieldSx, width: 160 }} slotProps={{ htmlInput: { max: today.slice(0, 7) }, inputLabel: { shrink: true } }} />
              )}
              <span className="pf-flabel">范围</span>
              <TextField select size="small" value={opScope} onChange={(e) => { setOpScope(e.target.value as 'all' | 'focus'); setPvData(null); setPvPage(0); }}
                sx={{ ...filterFieldSx, width: 150 }}>
                <MenuItem value="all">全部启用平台</MenuItem>
                <MenuItem value="focus">重点关注平台</MenuItem>
              </TextField>
              <TextField select size="small" value={opType} onChange={(e) => { setOpType(e.target.value); setPvData(null); setPvPage(0); }}
                sx={{ ...filterFieldSx, width: 130 }}>
                <MenuItem value="__all__">全部类型</MenuItem>
                {ENTRY_TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
              </TextField>
              <TextField size="small" placeholder="平台/栏目/内容" value={pvKeyword}
                onChange={(e) => { setPvKeyword(e.target.value); setPvData(null); setPvPage(0); }}
                onKeyDown={(e) => { if (e.key === 'Enter') runPreviewQuery(); }}
                sx={{ ...filterFieldSx, width: 170 }} />
              <Button size="small" variant="contained" disabled={pvLoading} onClick={runPreviewQuery}
                startIcon={pvLoading ? <CircularProgress size={14} /> : <SearchIcon />}>查询</Button>
              <Tooltip title={!pvData ? '请先查询需要处理的数据' : canFill ? '给查询结果中未录入的平台补默认值「不确定」，不覆盖已有记录' : '需要预测录入/编辑权限'}>
                <span>
                  <Button size="small" variant="outlined" disabled={filling || !canFill || !pvData} onClick={fillDefaults}
                    startIcon={filling ? <CircularProgress size={14} /> : <LibraryAddCheckOutlined />}>补默认值</Button>
                </span>
              </Tooltip>
              <Tooltip title={!pvData ? '请先查询需要处理的数据' : '按开奖数据重算当前查询范围内的命中结果'}>
                <span>
                  <Button size="small" variant="outlined" disabled={updating || !pvData} onClick={updateResults}
                    startIcon={updating ? <CircularProgress size={14} /> : <Autorenew />}>更新结果</Button>
                </span>
              </Tooltip>
              <Tooltip title="删除当前勾选的预测记录（软删除）">
                <span>
                  <Button size="small" color="error" variant="outlined" disabled={!canFill || !pvSel.size}
                    startIcon={<DeleteOutline />}
                    onClick={() => void batchDeletePredictions([...pvSel], () => loadPreview(pvPage, pvPageSize))}>批量删除（{pvSel.size}）</Button>
                </span>
              </Tooltip>
            </div>
            <p className="dash-note" style={{ margin: '8px 0 0' }}>
              按日补默认值只能选今天及以前；按月补默认值历史月份补完整月，当月只补到前天，且只补已有开奖的日期。补默认值与更新结果均只作用于当前查询结果范围，请先查询再操作；更新结果会跳过「不确定 / 不明确」占位值。
            </p>

            {pvData && (
              <>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 12, fontSize: 12.5, color: '#5b6673' }}>
                  <span>范围 <b>{pvData.from === pvData.to ? pvData.from : `${pvData.from} ~ ${pvData.to}`}</b></span>
                  <span>问题内容 <b style={{ color: pvData.problemCount ? '#c62828' : '#2e6b12' }}>{pvData.problemCount}</b> 条</span>
                  <span>空置 <b style={{ color: pvData.missing ? '#c77700' : '#2e6b12' }}>{pvData.missing}</b> 个</span>
                  {pvData.summary.filled > 0 && <span>已补录 <b style={{ color: '#2f5fa8' }}>{pvData.summary.filled}</b> 条</span>}
                  <span style={{ color: '#8a94a3' }}>平台栏目 {pvData.platforms} 个</span>
                  {pvData.mode === 'month' && <span style={{ color: '#8a94a3' }}>空置按可补日期统计（历史整月 / 当月截至前天，仅有开奖日）</span>}
                </div>
              </>
            )}

            {!pvCollapsed && (
              <>
                <div style={{ overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 10, marginTop: 10 }}>
                  <Table size="small" sx={{
                    width: '100%', minWidth: 960, tableLayout: 'fixed',
                    '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12.5 },
                    '& td': { fontSize: 12, fontWeight: 400, color: '#4a5563' },
                    '& th, & td': { px: 1.1, py: 0.65 },
                  }}>
                    <TableHead><TableRow>
                      <TableCell padding="checkbox" width="4%">
                        <Checkbox size="small" checked={pvAllSel} indeterminate={pvSomeSel && !pvAllSel}
                          onChange={(e) => setPvSel(e.target.checked ? new Set(pvIds) : new Set())} />
                      </TableCell>
                      <TableCell width="7%">状态</TableCell>
                      <TableCell width="9%">日期</TableCell>
                      <TableCell width="6%">期号</TableCell>
                      <TableCell width="6%">类型</TableCell>
                      <TableCell width="13%">平台</TableCell>
                      <TableCell width="13%">栏目</TableCell>
                      <TableCell width="22%">预测内容</TableCell>
                      <TableCell width="8%">结果</TableCell>
                      <TableCell width="7%" align="center">操作</TableCell>
                    </TableRow></TableHead>
                    <TableBody>
                      {(pvData?.rows ?? []).map((r) => {
                        const pc = previewColor(r.status);
                        return (
                        <TableRow key={r.key} hover selected={r.id != null && pvSel.has(Number(r.id))}>
                          <TableCell padding="checkbox">
                            {r.id != null && (
                              <Checkbox size="small" checked={pvSel.has(Number(r.id))} onChange={() => toggleId(setPvSel, Number(r.id))} />
                            )}
                          </TableCell>
                          <TableCell><CellChip text={r.statusLabel} bg={pc.bg} fg={pc.fg} /></TableCell>
                          <TableCell>{r.drawDate}</TableCell>
                          <TableCell>{r.issue || '—'}</TableCell>
                          <TableCell>{r.type}</TableCell>
                          <TableCell title={r.platform}>{r.platform}</TableCell>
                          <TableCell title={r.channel ?? ''}>{r.channel || '—'}</TableCell>
                          <TableCell title={r.content ?? r.reason} sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {r.placeholder ? <span style={{ color: '#9aa5b1', fontStyle: 'italic' }}>未录入</span> : (r.content || '（空）')}
                          </TableCell>
                          <TableCell sx={{ color: r.hit === '命中' ? '#2e6b12' : r.hit === '未命中' ? '#c62828' : '#8a94a3' }}>{r.hit || '—'}</TableCell>
                          <TableCell align="center">
                            <Tooltip title={canFill ? (r.placeholder ? '补录预测内容' : '编辑预测内容') : '需要预测录入/编辑权限'}>
                              <span>
                                <IconButton size="small" disabled={!canFill} onClick={() => openPredEdit(r, 'preview')}>
                                  <EditOutlined sx={{ fontSize: 17, color: canFill ? '#4f7fc0' : '#b0b8c4' }} />
                                </IconButton>
                              </span>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                        );
                      })}
                      {!(pvData?.rows ?? []).length && (
                        <TableRow><TableCell colSpan={10} align="center" sx={{ color: !pvData ? '#8a94a3' : '#2e6b12', py: 3 }}>
                          {!pvData ? '请设置日期/范围/类型后点击「查询」' : pvKeyword ? '没有匹配的问题内容/空置记录' : '该范围没有异常内容、空值或缺失平台'}
                        </TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
                {pvData && (
                  <TablePager total={pvData.total} page={pvPage} pageSize={pvPageSize}
                    onChange={(p, s) => { void loadPreview(p, s); }} />
                )}
              </>
            )}
          </div>
                  </div>
                </>
              )}
              {cleanSection === 'detect' && (
                <>
                  <div className="clean-section-head">
                    <div><h3>数据检测</h3><p>按类型校验预测内容，只读；异常/空值/待清洗可筛选、编辑，占位记录请到「占位清理」。</p></div>
                  </div>
                  <div className="clean-panel">
          <div style={{ marginTop: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#3b4656' }}>检测条件与结果</div>
              <span style={{ fontSize: 12, color: '#8a94a3' }}>按类型校验预测内容，只读不改数据；空值单独统计，不计入格式异常。</span>
              <span style={{ flex: 1 }} />
              {vData && (
                <Button size="small" variant="text" onClick={() => setVCollapsed((v) => !v)}
                  sx={{ minWidth: 0, px: 1, fontSize: 12 }}>{vCollapsed ? '展开列表' : '收起列表'}</Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
              <TextField select size="small" value={vType} onChange={(e) => { setVType(e.target.value); setVPage(0); }}
                sx={{ ...filterFieldSx, width: 140 }}>
                <MenuItem value="__all__">全部类型</MenuItem>
                {VALIDATE_TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
              </TextField>
              <div className="pill-row">
                <button className={`pill${vRange === '7' ? ' active' : ''}`} onClick={() => setValidateRange('7')}>近7天</button>
                <button className={`pill${vRange === '30' ? ' active' : ''}`} onClick={() => setValidateRange('30')}>近30天</button>
                <button className={`pill${vRange === 'month' ? ' active' : ''}`} onClick={() => setValidateRange('month')}>本月</button>
                <button className={`pill${vRange === 'all' ? ' active' : ''}`} onClick={() => setValidateRange('all')}>全部</button>
              </div>
              <TextField size="small" type="date" label="开始日期" value={vFrom} onChange={(e) => { setVFrom(e.target.value); setVRange(''); }}
                sx={{ ...filterFieldSx, width: 165 }} slotProps={{ inputLabel: { shrink: true } }} />
              <span style={{ color: '#8a94a3' }}>~</span>
              <TextField size="small" type="date" label="结束日期" value={vTo} onChange={(e) => { setVTo(e.target.value); setVRange(''); }}
                sx={{ ...filterFieldSx, width: 165 }} slotProps={{ inputLabel: { shrink: true } }} />
              <TextField size="small" placeholder="平台/栏目/内容关键字" value={vKw}
                onChange={(e) => setVKw(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void runValidate(); }}
                sx={{ ...filterFieldSx, width: 200 }} />
              <Button size="small" variant="contained" disabled={vRunning} onClick={runValidate}
                startIcon={vRunning ? <CircularProgress size={14} /> : <SearchIcon />}>开始检测</Button>
              <Button size="small" variant="outlined" disabled={vRunning}
                onClick={() => { setVType('__all__'); setVFrom(''); setVTo(''); setVKw(''); setVStatus(''); setVData(null); setVPage(0); setVCollapsed(false); setVSel(new Set()); setVRange(''); }}>重置</Button>
              <Tooltip title="删除当前检测列表中勾选的记录（软删除）">
                <span>
                  <Button size="small" color="error" variant="outlined" disabled={!canFill || !vSel.size}
                    startIcon={<DeleteOutline />}
                    onClick={() => void batchDeletePredictions([...vSel], () => runValidate())}>批量删除（{vSel.size}）</Button>
                </span>
              </Tooltip>
              <span style={{ fontSize: 11.5, color: '#8a94a3' }}>占位记录请到左侧「占位清理」</span>
            </div>

            {vData && (
              <>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
                  <span style={{ fontSize: 12.5, color: '#5b6673' }}>扫描 <b>{vData.scanned}</b> 条</span>
                  {(['normal', 'placeholder', 'legacy', 'empty', 'invalid', 'unknown'] as PredictionStatus[]).map((s) => {
                    const c = VALIDATE_COLOR[s];
                    if (s === 'normal') {
                      return (
                        <span key={s} className="pill" style={{ background: c.bg, color: c.fg, borderColor: c.bg }}>
                          {VALIDATE_STATUS_LABEL[s]} {vData.summary[s]}
                        </span>
                      );
                    }
                    if (s === 'placeholder') {
                      return (
                        <button key={s} className="pill" title="查看并清理占位记录"
                          onClick={openPlaceholderSection}
                          style={{ background: c.bg, color: c.fg, borderColor: c.bg }}>
                          {VALIDATE_STATUS_LABEL[s]} {vData.summary[s]} →
                        </button>
                      );
                    }
                    return (
                      <button key={s} className={`pill${vStatus === s ? ' active' : ''}`}
                        onClick={() => { setVStatus(vStatus === s ? '' : s); setVPage(0); }}
                        style={{ background: vStatus === s ? c.fg : c.bg, color: vStatus === s ? '#fff' : c.fg, borderColor: c.bg }}>
                        {VALIDATE_STATUS_LABEL[s]} {vData.summary[s]}
                      </button>
                    );
                  })}
                  {vData.truncated && <span style={{ fontSize: 12, color: '#c62828' }}>明细超过 2000 条，仅展示前 2000 条</span>}
                </div>
              </>
            )}

            {!vCollapsed && (
              <>
                <div style={{ overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 10, marginTop: 10 }}>
                  <Table size="small" sx={{
                    width: '100%', minWidth: 1100, tableLayout: 'fixed',
                    '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12.5 },
                    '& td': { fontSize: 12, fontWeight: 400, color: '#4a5563' },
                    '& th, & td': { px: 1.1, py: 0.65 },
                  }}>
                    <TableHead><TableRow>
                      <TableCell padding="checkbox" width="4%">
                        <Checkbox size="small" checked={vAllSel} indeterminate={vSomeSel && !vAllSel}
                          onChange={(e) => setVSel(e.target.checked ? new Set(vIds) : new Set())} />
                      </TableCell>
                      <TableCell width="7%">状态</TableCell>
                      <TableCell width="6%">类型</TableCell>
                      <TableCell width="8%">日期</TableCell>
                      <TableCell width="6%">期号</TableCell>
                      <TableCell width="11%">平台</TableCell>
                      <TableCell width="11%">栏目</TableCell>
                      <TableCell width="15%">预测内容</TableCell>
                      <TableCell width="14%" sx={{ color: '#7a8699', fontWeight: 500 }}>问题说明</TableCell>
                      <TableCell width="11%" sx={{ color: '#7a8699', fontWeight: 500 }}>建议</TableCell>
                      <TableCell width="7%" align="center">操作</TableCell>
                    </TableRow></TableHead>
                    <TableBody>
                      {vShown.map((r) => (
                        <TableRow key={r.id} hover selected={vSel.has(r.id)}>
                          <TableCell padding="checkbox">
                            <Checkbox size="small" checked={vSel.has(r.id)} onChange={() => toggleId(setVSel, r.id)} />
                          </TableCell>
                          <TableCell><CellChip text={VALIDATE_STATUS_LABEL[r.status]} bg={VALIDATE_COLOR[r.status].bg} fg={VALIDATE_COLOR[r.status].fg} /></TableCell>
                          <TableCell>{r.type}</TableCell>
                          <TableCell>{r.drawDate}</TableCell>
                          <TableCell>{r.issue}</TableCell>
                          <TableCell title={r.platform}>{r.platform}</TableCell>
                          <TableCell title={r.channel ?? ''}>{r.channel || '—'}</TableCell>
                          <TableCell title={r.content ?? ''} sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.content || '（空）'}</TableCell>
                          <TableCell title={r.reason}>{r.reason || '—'}</TableCell>
                          <TableCell title={r.suggestion}>{r.suggestion || '—'}</TableCell>
                          <TableCell align="center">
                            <Tooltip title={canFill ? '编辑预测内容' : '需要预测录入/编辑权限'}>
                              <span>
                                <IconButton size="small" disabled={!canFill} onClick={() => openPredEdit(r, 'validate')}>
                                  <EditOutlined sx={{ fontSize: 17, color: canFill ? '#4f7fc0' : '#b0b8c4' }} />
                                </IconButton>
                              </span>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      ))}
                      {vShown.length === 0 && (
                        <TableRow><TableCell colSpan={11} align="center" sx={{ color: '#8a94a3', py: 3 }}>
                          {!vData ? '请设置筛选条件后点击「开始检测」' : vStatus ? '当前筛选状态没有记录' : '没有需要展示的异常/空值/待清洗记录'}
                        </TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
                {vData && (
                  <TablePager total={vRows.length} page={vPage} pageSize={vPageSize}
                    onChange={(p, s) => { setVPage(p); setVPageSize(s); }} />
                )}
              </>
            )}
          </div>
                  </div>
                </>
              )}
              {cleanSection === 'conflict' && (
                <>
                  <div className="clean-section-head">
                    <div><h3>同名栏目冲突</h3><p>同平台 + 同栏目存在多个预测类型时，保留 id 最小的栏目，其余按类型加后缀并同步历史记录。</p></div>
                  </div>
                  <div className="clean-panel">
          <div style={{ marginTop: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#3b4656' }}>冲突列表与重命名</div>
              <span style={{ fontSize: 12, color: '#8a94a3' }}>
                同一平台 + 栏目存在多个预测类型时，历史唯一键无法同时入库；清洗会保留 id 最小的栏目，其余按类型加后缀（如 小玩才好（8肖）），不改数据库结构。
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
              <Button size="small" variant="contained" disabled={dupLoading} onClick={queryDupConflicts}
                startIcon={dupLoading ? <CircularProgress size={14} /> : <SearchIcon />}>查询同名冲突</Button>
              <Button size="small" variant="outlined" disabled={dupLoading || !dupData?.renames} onClick={applyDupConflicts}
                startIcon={dupLoading ? <CircularProgress size={14} /> : <AutoFixHighOutlined />}>按类型重命名</Button>
              {dupData && (
                <span style={{ fontSize: 12.5, color: '#5b6673' }}>
                  冲突 <b>{dupData.groups?.length ?? 0}</b> 组 · 待重命名 <b>{dupData.renames ?? 0}</b> 个
                </span>
              )}
            </div>
            <div style={{ overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 10, marginTop: 10 }}>
              <Table size="small" sx={{
                width: '100%', minWidth: 820, tableLayout: 'fixed',
                '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12.5 },
                '& td': { fontSize: 12, fontWeight: 400, color: '#4a5563' },
                '& th, & td': { px: 1.1, py: 0.65 },
              }}>
                <TableHead><TableRow>
                  <TableCell width="16%">平台</TableCell>
                  <TableCell width="20%">栏目</TableCell>
                  <TableCell width="9%">类型</TableCell>
                  <TableCell width="16%">来源 sheet</TableCell>
                  <TableCell width="10%">记录数</TableCell>
                  <TableCell width="29%">清洗动作</TableCell>
                </TableRow></TableHead>
                <TableBody>
                  {(dupData?.groups ?? []).flatMap((g: any) => g.items.map((it: any) => (
                    <TableRow key={`${g.platName}|${g.channel}|${it.id}`} hover>
                      <TableCell title={g.platName}>{g.platName}</TableCell>
                      <TableCell title={g.channel}>{g.channel}</TableCell>
                      <TableCell>{it.type}</TableCell>
                      <TableCell title={it.sheet ?? ''}>{it.sheet || '—'}</TableCell>
                      <TableCell>{it.records}</TableCell>
                      <TableCell>
                        {it.action === 'keep'
                          ? <span style={{ color: '#6b7788' }}>保留原栏目</span>
                          : <span style={{ color: '#2f5fa8' }}>重命名为「{it.newChannel}」</span>}
                      </TableCell>
                    </TableRow>
                  )))}
                  {!(dupData?.groups ?? []).length && (
                    <TableRow><TableCell colSpan={6} align="center" sx={{ color: '#8a94a3', py: 3 }}>
                      {!dupData ? '查询结果为空' : '没有同名栏目冲突'}
                    </TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
                  </div>
                </>
              )}
              {cleanSection === 'placeholder' && (
                <>
                  <div className="clean-section-head">
                    <div>
                      <h3>占位清理</h3>
                      <p>「不确定 / 不明确」不参与连势和命中率；这里可查看、筛选并批量软删除。补默认值生成的占位也会出现在这里。</p>
                    </div>
                    <Button size="small" variant="outlined" disabled={phLoading} onClick={() => { void loadPlaceholders(phPage, phPageSize); void loadCleanSummary(); }}
                      startIcon={phLoading ? <CircularProgress size={14} /> : <RefreshIcon />}>刷新</Button>
                  </div>
                  <div className="clean-panel">
                    <div className="clean-filter-row">
                      <TextField size="small" type="date" label="开始" value={phFrom} onChange={(e) => setPhFrom(e.target.value)}
                        sx={{ ...filterFieldSx, width: 150 }} slotProps={{ inputLabel: { shrink: true } }} />
                      <span style={{ color: '#8a94a3' }}>~</span>
                      <TextField size="small" type="date" label="结束" value={phTo} onChange={(e) => setPhTo(e.target.value)}
                        sx={{ ...filterFieldSx, width: 150 }} slotProps={{ inputLabel: { shrink: true } }} />
                      <TextField select size="small" value={phType} onChange={(e) => setPhType(e.target.value)}
                        sx={{ ...filterFieldSx, width: 120 }}>
                        <MenuItem value="__all__">全部类型</MenuItem>
                        {ENTRY_TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                      </TextField>
                      <TextField select size="small" value={phScope} onChange={(e) => setPhScope(e.target.value as 'all' | 'focus')}
                        sx={{ ...filterFieldSx, width: 140 }}>
                        <MenuItem value="all">全部平台</MenuItem>
                        <MenuItem value="focus">重点关注平台</MenuItem>
                      </TextField>
                      <TextField size="small" placeholder="平台 / 栏目" value={phKw}
                        onChange={(e) => setPhKw(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') void loadPlaceholders(0, phPageSize); }}
                        sx={{ ...filterFieldSx, width: 170 }} />
                      <Button size="small" variant="contained" disabled={phLoading} onClick={() => void loadPlaceholders(0, phPageSize)}
                        startIcon={phLoading ? <CircularProgress size={14} /> : <SearchIcon />}>查询</Button>
                      <Button size="small" variant="text" onClick={() => { setPhFrom(''); setPhTo(''); setPhType('__all__'); setPhScope('all'); setPhKw(''); setPhData(null); setPhSel(new Set()); }}>重置</Button>
                      <span style={{ flex: 1 }} />
                      <Button size="small" color="error" variant="outlined" disabled={!canFill || phDeleting || !phSel.size}
                        startIcon={phDeleting ? <CircularProgress size={14} /> : <DeleteOutline />}
                        onClick={() => void deletePlaceholders('selected')}>删除选中（{phSel.size}）</Button>
                      <Button size="small" color="error" variant="contained" disabled={!canFill || phDeleting || !(phData?.total ?? 0)}
                        startIcon={phDeleting ? <CircularProgress size={14} /> : <DeleteSweepOutlined />}
                        onClick={() => void deletePlaceholders('filtered')}>按筛选全部删除（{phData?.total ?? 0}）</Button>
                    </div>
                    <div style={{ fontSize: 12, color: '#8a94a3', margin: '8px 0' }}>
                      共 <b style={{ color: '#3b4656' }}>{phData?.total ?? 0}</b> 条占位；删除为软删除，可由补录重新生成。
                    </div>
                    {(() => {
                      const rows = phData?.rows ?? [];
                      const all = rows.length > 0 && rows.every((r) => phSel.has(r.id));
                      const some = rows.some((r) => phSel.has(r.id));
                      return (
                        <>
                          <div style={{ overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 10 }}>
                            <Table size="small" sx={{
                              width: '100%', minWidth: 980, tableLayout: 'fixed',
                              '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12.5 },
                              '& td': { fontSize: 12, fontWeight: 400, color: '#4a5563' },
                              '& th, & td': { px: 1.1, py: 0.65 },
                            }}>
                              <TableHead><TableRow>
                                <TableCell padding="checkbox" width="4%">
                                  <Checkbox size="small" checked={all} indeterminate={some && !all}
                                    onChange={() => setPhSel(all ? new Set() : new Set(rows.map((r) => r.id)))} />
                                </TableCell>
                                <TableCell width="9%">日期</TableCell>
                                <TableCell width="7%">期号</TableCell>
                                <TableCell width="7%">类型</TableCell>
                                <TableCell width="12%">平台</TableCell>
                                <TableCell width="12%">栏目</TableCell>
                                <TableCell width="13%">内容</TableCell>
                                <TableCell width="8%">状态</TableCell>
                                <TableCell width="10%">来源</TableCell>
                                <TableCell width="8%" align="center">操作</TableCell>
                              </TableRow></TableHead>
                              <TableBody>
                                {rows.map((r) => (
                                  <TableRow key={r.id} hover selected={phSel.has(r.id)}>
                                    <TableCell padding="checkbox">
                                      <Checkbox size="small" checked={phSel.has(r.id)} onChange={() => toggleId(setPhSel, r.id)} />
                                    </TableCell>
                                    <TableCell>{r.drawDate}</TableCell>
                                    <TableCell>{r.issue || '—'}</TableCell>
                                    <TableCell>{r.type}</TableCell>
                                    <TableCell title={r.platform}>{r.platform}</TableCell>
                                    <TableCell title={r.channel ?? ''}>{r.channel || '—'}</TableCell>
                                    <TableCell sx={{ color: '#9aa5b1', fontStyle: 'italic' }}>{r.content}</TableCell>
                                    <TableCell>
                                      <span className="clean-tag">{r.status === 'legacy' ? '待清洗' : '占位'}</span>
                                    </TableCell>
                                    <TableCell title={r.sourceFile ?? ''} sx={{ color: '#8a94a3' }}>{r.sourceFile || '—'}</TableCell>
                                    <TableCell align="center">
                                      <Tooltip title={canFill ? '编辑内容' : '需要预测录入/编辑权限'}>
                                        <span>
                                          <IconButton size="small" disabled={!canFill}
                                            onClick={() => openPredEdit({ id: r.id, type: r.type, drawDate: r.drawDate, content: r.content, remark: r.remark, platform: r.platform, channel: r.channel, issue: r.issue, sheet: r.sheet }, 'placeholder')}>
                                            <EditOutlined sx={{ fontSize: 17, color: canFill ? '#4f7fc0' : '#b0b8c4' }} />
                                          </IconButton>
                                        </span>
                                      </Tooltip>
                                      <Tooltip title={canFill ? '删除占位' : '需要预测录入/编辑权限'}>
                                        <span>
                                          <IconButton size="small" disabled={!canFill || phDeleting} onClick={() => void deleteOnePlaceholder(r.id)}>
                                            <DeleteOutline sx={{ fontSize: 17, color: canFill ? '#c25b5b' : '#b0b8c4' }} />
                                          </IconButton>
                                        </span>
                                      </Tooltip>
                                    </TableCell>
                                  </TableRow>
                                ))}
                                {!rows.length && (
                                  <TableRow><TableCell colSpan={10} align="center" sx={{ color: '#8a94a3', py: 3 }}>
                                    {!phData ? '请设置筛选条件后点击「查询」' : '没有匹配的占位记录'}
                                  </TableCell></TableRow>
                                )}
                              </TableBody>
                            </Table>
                          </div>
                          {phData && (
                            <TablePager total={phData.total} page={phPage} pageSize={phPageSize}
                              onChange={(p, s) => { void loadPlaceholders(p, s); }} />
                          )}
                        </>
                      );
                    })()}
                  </div>
                </>
              )}
            </main>
          </div>
        </div>
  );
}
