'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  IconButton, MenuItem, Select, Snackbar, Tab, Table, TableBody, TableCell, TableHead, TableRow,
  Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import EditOutlined from '@mui/icons-material/EditOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import CalculateOutlined from '@mui/icons-material/CalculateOutlined';
import ChecklistOutlined from '@mui/icons-material/ChecklistOutlined';
import AutoFixHighOutlined from '@mui/icons-material/AutoFixHighOutlined';
import LibraryAddCheckOutlined from '@mui/icons-material/LibraryAddCheckOutlined';
import Autorenew from '@mui/icons-material/Autorenew';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Star from '@mui/icons-material/Star';
import StarBorder from '@mui/icons-material/StarBorder';
import HistoryIcon from '@mui/icons-material/History';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import TablePager from '@/components/TablePager';
import { SHEET_ORDER } from '@/lib/platform';
import { addDays, localToday } from '@/lib/dates';
import { ENTRY_TYPES, checkContent } from '@/lib/entry';
import { VALIDATE_STATUS_LABEL, validatePredictionContent, type PredictionStatus } from '@/lib/predictionValidate';
import PlatformTypeTabs, { FOCUS_TAB, ALL_TAB, BLOCK_TABS_SX } from '@/components/PlatformTypeTabs';
import PredictionHistoryDialog from '@/components/PredictionHistoryDialog';
import ParseModesTab from './ParseModesTab';

const TYPES = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '大小', '单双', '家野', '波色', '杀4肖', '杀2肖'];
const VALIDATE_TYPES = ['9肖', '8肖', '7肖', '6肖', '5肖', '4肖', '3肖', '2肖', '大小', '单双', '家野', '波色', '杀4肖', '杀2肖'];
const fmtTime = (s: string | null | undefined) => (s ? String(s).slice(0, 16) : '—');

type HistSortKey = 'histHit' | 'histMiss';
const SortMark = ({ active, dir }: { active: boolean; dir: 'asc' | 'desc' }) => (
  <span style={{ marginLeft: 3, fontSize: 11, opacity: active ? 1 : 0.4, color: active ? '#4f7fc0' : undefined }}>
    {active ? (dir === 'asc' ? '▲' : '▼') : '⇅'}
  </span>
);

// 与登录检查一致：30px 高的紧凑筛选控件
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

const VALIDATE_COLOR: Record<PredictionStatus, { bg: string; fg: string }> = {
  normal: { bg: '#d9f0d5', fg: '#2e6b12' },
  placeholder: { bg: '#eef3fa', fg: '#2f5fa8' },
  legacy: { bg: '#fff3cd', fg: '#8a6100' },
  empty: { bg: '#ffe8d6', fg: '#a64b00' },
  invalid: { bg: '#fde0e0', fg: '#c62828' },
  unknown: { bg: '#ece7f7', fg: '#5e35b1' },
};

type PlatformRow = {
  id: number; plat_type: string; plat_name: string; plat_predict_name: string;
  source_sheet: string | null; plat_status: number; api_enabled: number; plat_sort_no: number | null; plat_focus: number;
  plat_hist_max_hit: string | null; plat_hist_max_miss: string | null;
  plat_web_url: string | null;
  updated_at: string; prediction_count: number;
};

type PlatformDetail = PlatformRow & {
  plat_url_name: string | null; plat_web_url: string | null; plat_url_display: string | null;
  plat_remark: string | null; plat_reminder: string | null;
  ai_01_pingtai_dengji_fenxi: string | null; ai_02_jinqi_qushi: string | null;
  ai_03_wendingxing_pingfen: string | number | null; ai_04_fengxian_dengji: string | null;
  ai_05_lianzhong_wendingxing: string | null; ai_06_yuedu_bodong: string | null;
  ai_07_tuijian_zhishu: string | null; ai_08_shiyong_changjing: string | null;
  ai_09_shuju_wanzhengdu: string | null; ai_10_zonghe_paiming: number | null;
  ai_11_hexin_youshi: string | null; personal_remark: string | null;
  prediction_active_count: number; created_at: string;
};

type ListResp = {
  page: number; pageSize: number; total: number;
  rows: PlatformRow[]; types: string[]; sheets: string[]; focusCount: number;
};

type ValidateRow = {
  id: number; drawDate: string; issue: string; type: string; platform: string; channel: string | null;
  sheet: string | null; content: string | null; remark: string | null; status: PredictionStatus; statusLabel: string;
  reason: string; suggestion: string;
};
type ValidateResp = {
  scanned: number; truncated: boolean; pending: number;
  summary: Record<PredictionStatus, number>;
  byType: ({ type: string; total: number } & Record<PredictionStatus, number>)[];
  rows: ValidateRow[];
};

type PreviewRow = {
  key: string; id: number | null; placeholder: boolean;
  drawDate: string; issue: string; type: string; platformId: number | null;
  platform: string; channel: string | null; content: string | null; hit: string;
  remark: string | null; sheet: string | null;
  status: 'invalid' | 'empty' | 'legacy' | 'missing' | 'filled'; statusLabel: string; reason: string;
};
type PreviewResp = {
  mode: 'date' | 'month'; from: string; to: string; fillFrom: string; fillTo: string;
  total: number; platforms: number; problemCount: number; missing: number;
  summary: { invalid: number; empty: number; legacy: number; missing: number; filled: number };
  page: number; pageSize: number; rows: PreviewRow[];
};
type PredEdit = {
  id: number | null; type: string; date: string; content: string; remark: string;
  source: 'validate' | 'preview';
  platformId?: number | null; platform?: string; channel?: string | null; issue?: string; sheet?: string | null;
};
const previewColor = (s: PreviewRow['status']) => (
  s === 'missing' ? { bg: '#fff3cd', fg: '#8a6100' }
    : s === 'filled' ? { bg: '#e8f0fe', fg: '#2f5fa8' }
      : VALIDATE_COLOR[s]
);

const TEXT_KEYS = [
  'plat_url_name', 'plat_web_url', 'plat_url_display', 'plat_remark', 'plat_reminder',
  'plat_hist_max_hit', 'plat_hist_max_miss',
  'ai_01_pingtai_dengji_fenxi', 'ai_02_jinqi_qushi', 'ai_04_fengxian_dengji',
  'ai_05_lianzhong_wendingxing', 'ai_06_yuedu_bodong', 'ai_07_tuijian_zhishu',
  'ai_08_shiyong_changjing', 'ai_09_shuju_wanzhengdu', 'ai_11_hexin_youshi', 'personal_remark',
];

const AI_TEXT_FIELDS: { key: string; label: string }[] = [
  { key: 'ai_01_pingtai_dengji_fenxi', label: 'AI-01 平台等级分析' },
  { key: 'ai_02_jinqi_qushi', label: 'AI-02 近期趋势' },
  { key: 'ai_04_fengxian_dengji', label: 'AI-04 风险等级' },
  { key: 'ai_05_lianzhong_wendingxing', label: 'AI-05 连中稳定性' },
  { key: 'ai_06_yuedu_bodong', label: 'AI-06 月度波动' },
  { key: 'ai_07_tuijian_zhishu', label: 'AI-07 推荐指数' },
  { key: 'ai_08_shiyong_changjing', label: 'AI-08 使用场景' },
  { key: 'ai_09_shuju_wanzhengdu', label: 'AI-09 数据完整度' },
  { key: 'ai_11_hexin_youshi', label: 'AI-11 核心优势' },
];

function fromDetail(p: PlatformDetail): Record<string, any> {
  const f: Record<string, any> = {
    plat_type: p.plat_type,
    plat_name: p.plat_name,
    plat_predict_name: p.plat_predict_name,
    source_sheet: p.source_sheet ?? '',
    plat_status: p.plat_status,
    api_enabled: p.api_enabled,
    plat_focus: p.plat_focus,
    plat_sort_no: p.plat_sort_no == null ? '' : String(p.plat_sort_no),
    ai_03_wendingxing_pingfen: p.ai_03_wendingxing_pingfen == null ? '' : String(p.ai_03_wendingxing_pingfen),
    ai_10_zonghe_paiming: p.ai_10_zonghe_paiming == null ? '' : String(p.ai_10_zonghe_paiming),
  };
  for (const k of TEXT_KEYS) f[k] = (p as any)[k] ?? '';
  return f;
}

function Chip({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return (
    <span className="k-chip" style={{ background: bg, color: fg, minWidth: 0, padding: '2px 8px', fontSize: 11.5, whiteSpace: 'nowrap' }}>
      {text}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#111827', mb: 0.75 }}>{title}</Typography>
      <div style={{ display: 'grid', gap: 8 }}>{children}</div>
    </div>
  );
}

// 紧凑表单：桌面左标签右输入，手机上下排列；输入文字统一黑色
const formFieldSx = {
  '& .MuiInputBase-root': { height: 32, fontSize: 13, color: '#111827', bgcolor: '#fff' },
  '& .MuiInputBase-input': { height: 32, padding: '0 8px', boxSizing: 'border-box', color: '#111827' },
  '& .MuiSelect-select': {
    height: '32px !important', padding: '0 28px 0 8px !important',
    display: 'flex', alignItems: 'center', color: '#111827',
  },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: '#dfe5ec' },
} as const;

function FormRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pf-form-row">
      <span className="pf-form-label">{label}</span>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

// 多行输入不要套用单行固定高度，否则 label / 内容会重叠
const multilineFieldSx = {
  '& .MuiInputBase-root': { fontSize: 13, color: '#111827', bgcolor: '#fff' },
  '& .MuiInputBase-input': { padding: '8px 10px', boxSizing: 'border-box', color: '#111827' },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: '#dfe5ec' },
} as const;

// 左标签右输入的顶部对齐表单行（多行文本框用）
function FormRowTop({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr)', gap: 10, alignItems: 'start' }}>
      <span style={{ fontSize: 13, color: '#111827', textAlign: 'right', lineHeight: '32px' }}>{label}</span>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

export default function PlatformInfoPage() {
  const { permissions } = useAuth();
  const canFill = permissions.includes('admin.predictions') && permissions.includes('admin.predictions.edit');
  const today = localToday();
  const [pageTab, setPageTab] = useState<'info' | 'parse' | 'clean'>('info');
  const [kw, setKw] = useState('');
  const [typeFilter, setTypeFilter] = useState(ALL_TAB);
  const [sheetFilter, setSheetFilter] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [histSort, setHistSort] = useState<{ key: HistSortKey; dir: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [tick, setTick] = useState(0);
  const [editId, setEditId] = useState<number | null>(null);
  const [toast, setToast] = useState('');
  const [recalc, setRecalc] = useState(false);
  const [recalcHit, setRecalcHit] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [maintLoading, setMaintLoading] = useState<'clean' | 'hit' | null>(null);
  const [maintQuery, setMaintQuery] = useState<{ kind: 'clean' | 'hit'; data: any } | null>(null);
  const [hist, setHist] = useState<{ id: number; platform: string; channel: string } | null>(null);

  // 数据清洗 → 补录与结算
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

  // 手工编辑预测内容（检测结果 / 补录查询共用）
  const [predEdit, setPredEdit] = useState<PredEdit | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editRemark, setEditRemark] = useState('');
  const [editErr, setEditErr] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // 数据清洗 → 数据检测
  const [vType, setVType] = useState('__all__');
  const [vFrom, setVFrom] = useState('');
  const [vTo, setVTo] = useState('');
  const [vKw, setVKw] = useState('');
  const [vStatus, setVStatus] = useState<'' | PredictionStatus>('');
  const [vRunning, setVRunning] = useState(false);
  const [vData, setVData] = useState<ValidateResp | null>(null);
  const [vPage, setVPage] = useState(0);
  const [vPageSize, setVPageSize] = useState(20);
  const [vCollapsed, setVCollapsed] = useState(false);
  const [dupData, setDupData] = useState<any>(null);
  const [dupLoading, setDupLoading] = useState(false);

  // 列表清空时恢复展开，避免空列表被上一次的“收起”状态遮住
  useEffect(() => { if (!pvData) setPvCollapsed(false); }, [pvData]);
  useEffect(() => { if (!vData) setVCollapsed(false); }, [vData]);

  const cleanData = async () => {
    if (cleaning) return;
    setCleaning(true);
    try {
      const r = await fetch('/api/config/platforms/clean', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: false }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '检查失败'); return; }
      const typeText = Object.entries(d.byType ?? {}).map(([k, v]) => `${k} ${v}`).join('、');
      const lines: string[] = [];
      if (d.fixable) lines.push(`· 预测内容/被杀内容可修复 ${d.fixable} 条${typeText ? `（${typeText}）` : ''}${d.contentFixed ? `，其中内容规范化 ${d.contentFixed} 条` : ''}${d.jiayeFixed ? `（家野单字 ${d.jiayeFixed} 条）` : ''}${d.placeholderFixed ? `，清空占位被杀 ${d.placeholderFixed} 条` : ''}`);
      if (d.invalid) lines.push(`· 预测内容无法识别 ${d.invalid} 条（不修改）`);
      if (d.mismatch) lines.push(`· 预测类型与平台信息不一致 ${d.mismatch} 条（不修改）`);
      if (!d.fixable) { setToast(`检查 ${d.scanned} 条：${lines.join('；') || '数据正常'}`); return; }
      if (!window.confirm(`检查 ${d.scanned} 条预测：\n${lines.join('\n')}\n\n确认规范化预测内容（「不明确」统一为「不确定」并清空被杀；家野统一为「家禽/野兽」）并按玩法更正「被杀内容」吗？`)) return;
      const r2 = await fetch('/api/config/platforms/clean', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: true }),
      });
      const d2 = await r2.json().catch(() => ({}));
      if (!r2.ok || d2.error) { setToast(d2.error || '清洗失败'); return; }
      setToast(`已清洗 ${d2.fixed} 条（内容规范化 ${d2.contentFixed ?? 0} 条${d2.jiayeFixed ? `，其中家野 ${d2.jiayeFixed} 条` : ''}、清空占位被杀 ${d2.placeholderFixed ?? 0} 条）；未识别 ${d2.invalid} 条、类型不一致 ${d2.mismatch} 条未修改`);
      setTick((t) => t + 1);
    } catch (e) {
      setToast(String(e));
    } finally {
      setCleaning(false);
    }
  };

  // 历史连中/连断三态排序：默认 → 降序 → 升序 → 默认；服务端全局排序（跨分页）
  const toggleHistSort = (key: HistSortKey) => {
    setPage(0);
    setHistSort((v) => {
      if (!v || v.key !== key) return { key, dir: 'desc' };
      return v.dir === 'desc' ? { key, dir: 'asc' } : null;
    });
  };

  const recalcHistoryHit = async () => {
    if (recalcHit) return;
    setRecalcHit(true);
    try {
      const r = await fetch('/api/config/platforms/recalc-hit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: false }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '检查失败'); return; }
      if (!d.changed) { setToast(`命中口径已一致：检查 ${d.scanned} 条，无需修改`); return; }
      const detail = Object.entries(d.byType ?? {}).map(([k, v]) => `${k} ${v} 条`).join('、');
      if (!window.confirm(`检查 ${d.scanned} 条预测记录，发现 ${d.changed} 条命中结果不一致：\n${detail}\n\n确认按玩法重算并写库？写库后会自动刷新平台历史连势。`)) return;
      const r2 = await fetch('/api/config/platforms/recalc-hit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: true }),
      });
      const d2 = await r2.json().catch(() => ({}));
      if (!r2.ok || d2.error) { setToast(d2.error || '重算失败'); return; }
      setToast(`已重算命中 ${d2.changed} 条；历史连势更新 ${d2.streak?.updated ?? 0} 个平台`);
      setTick((t) => t + 1);
    } catch (e) {
      setToast(String(e));
    } finally {
      setRecalcHit(false);
    }
  };

  const recalcHist = async () => {
    if (recalc) return;
    setRecalc(true);
    try {
      const r = await fetch('/api/config/platforms/recalc', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '计算失败'); return; }
      setToast(`已更新 ${d.updated} 个平台的历史连中/连断（无结算记录 ${d.noData} 个）`);
      setTick((t) => t + 1);
    } catch (e) {
      setToast(String(e));
    } finally {
      setRecalc(false);
    }
  };

  const queryMaint = async (kind: 'clean' | 'hit') => {
    if (maintLoading) return;
    setMaintLoading(kind);
    try {
      const r = await fetch(`/api/config/platforms/${kind === 'clean' ? 'clean' : 'recalc-hit'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apply: false }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '查询失败'); return; }
      setMaintQuery({ kind, data: d });
    } catch (e) { setToast(String(e)); } finally { setMaintLoading(null); }
  };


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
  };

  const applyDupConflicts = async () => {
    if (dupLoading || !dupData?.renames) return;
    if (!window.confirm(`发现 ${dupData.groups?.length ?? 0} 组同名栏目冲突，将保留每组 id 最小的栏目，其余按类型加后缀：\n${(dupData.groups ?? []).map((g: any) => `· ${g.platName} / ${g.channel} → ${g.items.filter((x: any) => x.action === 'rename').map((x: any) => x.newChannel).join('、')}`).join('\n')}\n\n确认执行数据改名？不会修改数据库结构。`)) return;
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
  };


  const fillDefaults = async () => {
    if (filling) return;
    if (!pvData) { setToast('请先查询需要处理的数据'); return; }
    if (!canFill) { setToast('补默认值需要「预测数据录入 / 编辑」权限'); return; }
    const scope = opScope === 'focus' ? '重点关注平台' : '全部启用平台';
    const typeText = opType === '__all__' ? '全部类型' : opType;
    const typeParam = opType === '__all__' ? '' : opType;
    if (opMode === 'date') {
      if (opDate > today) { setToast('只能为今天及以前的日期补默认值'); return; }
      if (!window.confirm(`给 ${opDate}（${scope} / ${typeText}）未录入的平台补默认值「不确定」？\n仅补缺失，不覆盖已有记录；补完可点「更新结果」结算。`)) return;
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
      } catch (e) { setToast(String(e)); } finally { setFilling(false); }
      return;
    }

    if (opMonth > today.slice(0, 7)) { setToast('不能为未来月份补默认值'); return; }
    if (!window.confirm(`给 ${opMonth}（${scope} / ${typeText}）未录入的平台补默认值「不确定」？\n历史月份补完整月；当月只补到前天；仅补已有开奖的日期，不覆盖已有记录。\n补完可点「更新结果」结算。`)) return;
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
    } catch (e) { setToast(String(e)); } finally { setFilling(false); }
  };

  const updateResults = async () => {
    if (updating) return;
    if (!pvData) { setToast('请先查询需要处理的数据'); return; }
    const label = opMode === 'date' ? opDate : opMonth;
    const typeParam = opType === '__all__' ? '' : opType;
    if (!window.confirm(`按开奖数据重算 ${label} 当前查询范围内的预测结果（含待开奖 → 命中/未命中）？`)) return;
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
    } catch (e) { setToast(String(e)); } finally { setUpdating(false); }
  };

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
      setToast(`检测完成：扫描 ${d.scanned} 条，异常 ${d.summary.invalid}、空值 ${d.summary.empty}、待清洗 ${d.summary.legacy}`);
    } catch (e) { setToast(String(e)); } finally { setVRunning(false); }
  };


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
    } catch (e) { setToast(String(e)); } finally { setPvLoading(false); }
  };

  const runPreviewQuery = () => {
    // 查询前先清空旧列表，避免把上一次结果误认为本次结果
    setPvData(null);
    setPvPage(0);
    setPvFilledBatch('');
    void loadPreview(0, pvPageSize, '');
  };

  // 补默认值后直接就地更新当前列表，不重新查询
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
  };


  const openPredEdit = (r: { id: number | null; type: string; drawDate: string; content: string | null; remark: string | null; platformId?: number | null; platform?: string; channel?: string | null; issue?: string; sheet?: string | null }, source: 'validate' | 'preview') => {
    setPredEdit({
      id: r.id, type: r.type, date: r.drawDate, content: r.content ?? '', remark: r.remark ?? '', source,
      platformId: r.platformId ?? null, platform: r.platform, channel: r.channel ?? null, issue: r.issue, sheet: r.sheet ?? null,
    });
    setEditContent(r.content ?? '');
    setEditRemark(r.remark ?? '');
    setEditErr('');
  };

  const savePredEdit = async () => {
    if (!predEdit || editSaving) return;
    const content = editContent.trim();
    const ce = checkContent(predEdit.type, content);
    if (ce) { setEditErr(ce); return; }
    setEditSaving(true);
    setEditErr('');
    try {
      const creating = predEdit.id == null;
      if (creating) {
        if (!predEdit.platformId) { setEditErr('缺少平台栏目，无法补录'); return; }
        if (!/^\d{1,10}$/.test(predEdit.issue ?? '')) { setEditErr('缺少有效期号，无法补录'); return; }
      }
      const r = await fetch('/api/admin/predictions', {
        method: creating ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(creating
          ? {
            date: predEdit.date, platformId: predEdit.platformId, issue: predEdit.issue,
            sheet: predEdit.sheet ?? '', content, hit: '待开奖', remark: editRemark,
          }
          : { id: predEdit.id, content, remark: editRemark }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setEditErr(d.error || '保存失败'); return; }

      if (predEdit.source === 'validate') {
        // 只更新当前这一行和统计，不重跑整张检测列表
        setVData((prev) => {
          if (!prev) return prev;
          const old = prev.rows.find((x) => x.id === predEdit.id);
          if (!old) return prev;
          const chk = validatePredictionContent(predEdit.type, content);
          const summary = { ...prev.summary };
          summary[old.status] = Math.max(0, (summary[old.status] ?? 0) - 1);
          summary[chk.status] = (summary[chk.status] ?? 0) + 1;
          const nextRows = prev.rows.map((x) => x.id === predEdit.id
            ? { ...x, content, remark: editRemark, status: chk.status, statusLabel: VALIDATE_STATUS_LABEL[chk.status], reason: chk.reason, suggestion: chk.suggestion }
            : x);
          return { ...prev, summary, rows: nextRows };
        });
      }
      if (predEdit.source === 'preview' && pvData) await loadPreview(pvPage);
      setToast(creating ? '已补录' : '已保存');
      setPredEdit(null);
    } catch (e) {
      setEditErr(String(e));
    } finally {
      setEditSaving(false);
    }
  };


  const setValidateRange = (kind: '7' | '30' | 'month' | 'all') => {
    if (kind === 'all') { setVFrom(''); setVTo(''); }
    else if (kind === 'month') { setVFrom(`${today.slice(0, 7)}-01`); setVTo(today); }
    else { setVFrom(addDays(today, kind === '7' ? -6 : -29)); setVTo(today); }
    setVData(null);
    setVPage(0);
  };


  const toggleFocus = async (p: PlatformRow) => {
    try {
      const r = await fetch(`/api/config/platforms/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plat_focus: p.plat_focus ? 0 : 1 }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '更新失败'); return; }
      setToast(p.plat_focus ? '已取消重点关注' : '已设为重点关注');
      setTick((t) => t + 1);
    } catch (e) {
      setToast(String(e));
    }
  };

  const qs = useMemo(() => {
    const q = new URLSearchParams();
    q.set('page', String(page + 1));
    q.set('pageSize', String(pageSize));
    if (kw.trim()) q.set('keyword', kw.trim());
    if (typeFilter === FOCUS_TAB) q.set('focus', '1');
    else if (typeFilter && typeFilter !== ALL_TAB) q.set('type', typeFilter);
    if (sheetFilter.length) q.set('sheets', sheetFilter.join(','));
    if (status !== '') q.set('status', status);
    if (histSort) { q.set('sort', histSort.key); q.set('dir', histSort.dir); }
    q.set('_', String(tick));
    return q.toString();
  }, [kw, typeFilter, sheetFilter, status, histSort, page, pageSize, tick]);

  const { data, loading, error } = useApi<ListResp>(`/api/config/platforms?${qs}`);
  const rows = data?.rows ?? [];
  const vRows = (vData?.rows ?? []).filter((r) => !vStatus || r.status === vStatus);
  const vShown = vRows.slice(vPage * vPageSize, vPage * vPageSize + vPageSize);

  // 顶部 Tab 按类型分类；顺序沿用 TYPES（9肖 → 8肖 → …），未在 TYPES 里的排最后
  const typeTabs = useMemo(() => {
    const raw = data?.types?.length ? data.types : TYPES;
    const order = [...TYPES, ...raw.filter((t) => !TYPES.includes(t))];
    return order.filter((t) => raw.includes(t));
  }, [data?.types]);

  // sheet 多选下拉：接口按当前类型返回可用 sheet；排序沿用 SHEET_ORDER
  const sheets = useMemo(() => {
    const raw = data?.sheets?.length ? data.sheets : SHEET_ORDER;
    return [
      ...SHEET_ORDER.filter((s) => raw.includes(s)),
      ...raw.filter((s) => !SHEET_ORDER.includes(s)),
    ];
  }, [data?.sheets]);

  const pageTabs = (
    <Tabs value={pageTab} onChange={(_, v) => setPageTab(v)} sx={BLOCK_TABS_SX}>
      <Tab value="info" label="平台信息" />
      <Tab value="parse" label="解析方案" />
      <Tab value="clean" label="数据清洗" />
    </Tabs>
  );

  return (
    <div className="dash-page">
      {pageTab === 'info' && (
      <div className="dash-card">
        <div style={{ marginBottom: 12 }}>{pageTabs}</div>
        <div style={{ marginBottom: 10 }}>
          <PlatformTypeTabs
            value={typeFilter}
            onChange={(v) => { setTypeFilter(v); setSheetFilter([]); setPage(0); }}
            types={typeTabs}
            focusCount={data?.focusCount}
          />
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <TextField
            size="small" placeholder="搜索平台/栏目名称" value={kw}
            onChange={(e) => { setKw(e.target.value); setPage(0); }}
            slotProps={{ input: { startAdornment: <SearchIcon sx={{ fontSize: 14, color: '#8a94a3', mr: '2px' }} /> } }}
            sx={{ ...filterFieldSx, width: { xs: '100%', sm: 180 } }}
          />
          <span className="pf-flabel">来源 sheet</span>
          <Select
            multiple
            size="small"
            displayEmpty
            value={sheetFilter}
            onChange={(e) => {
              const v = e.target.value;
              setSheetFilter(typeof v === 'string' ? v.split(',') : (v as string[]));
              setPage(0);
            }}
            renderValue={(selected) => {
              const arr = selected as string[];
              return arr.length ? arr.join('、') : '全部 sheet';
            }}
            sx={{ ...filterFieldSx, width: { xs: '100%', sm: 220 } }}
          >
            {sheets.map((s) => (
              <MenuItem key={s} value={s} dense>
                <Checkbox checked={sheetFilter.includes(s)} size="small" sx={{ p: 0, mr: 1 }} />
                {s}
              </MenuItem>
            ))}
          </Select>
          {sheetFilter.length > 0 && (
            <Button
              size="small"
              onClick={() => { setSheetFilter([]); setPage(0); }}
              sx={{ minWidth: 0, px: 1, fontSize: 12 }}
            >
              清空
            </Button>
          )}
          <span className="pf-flabel">状态</span>
          <div className="pill-row">
            <button className={`pill${status === '' ? ' active' : ''}`} onClick={() => { setStatus(''); setPage(0); }}>全部</button>
            <button className={`pill${status === '1' ? ' active' : ''}`} onClick={() => { setStatus(status === '1' ? '' : '1'); setPage(0); }}>启用</button>
            <button className={`pill${status === '0' ? ' active' : ''}`} onClick={() => { setStatus(status === '0' ? '' : '0'); setPage(0); }}>停用</button>
          </div>
          <Button size="small" variant="outlined" startIcon={<RefreshIcon />} onClick={() => setTick((t) => t + 1)}
            sx={{ ml: 'auto' }}>刷新</Button>
        </div>

        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        {loading && !data && <CircularProgress size={22} />}
        {data && (
          <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .15s' }}>
            <div className="pf-hint" style={{ margin: '0 0 10px' }}>
              共 {data.total} 个平台栏目
              {histSort ? ` · 按历史${histSort.key === 'histHit' ? '连中' : '连断'}${histSort.dir === 'desc' ? '降序' : '升序'}（全部数据）` : ''}
            </div>
            <div style={{ overflow: 'auto', border: '1px solid #e5e9ef', borderRadius: 10 }}>
              <Table
                size="small"
                sx={{
                  width: '100%', minWidth: 1080, tableLayout: 'fixed',
                  '& th': { whiteSpace: 'nowrap', background: '#f3f6fa', fontWeight: 600, color: '#5b6673', fontSize: 12.5 },
                  '& td': { fontSize: 12, fontWeight: 400, color: '#4a5563' },
                  '& th, & td': { px: 1.1, py: 0.65 },
                }}
              >
                <TableHead><TableRow>
                  <TableCell width="4%">ID</TableCell>
                  <TableCell width="5%">类型</TableCell>
                  <TableCell width="10%">平台名称</TableCell>
                  <TableCell width="10%">栏目名称</TableCell>
                  <TableCell width="8%">来源 sheet</TableCell>
                  <TableCell width="12%">网址地址</TableCell>
                  <TableCell width="6%">状态
                    <Tooltip title={
                      <span style={{ fontSize: 12, lineHeight: 1.7 }}>
                        <b>停用后立即隐藏</b>（启用立即恢复，历史数据不删除）：<br />
                        · 预测数据(录入) 列表/分组/日期条数<br />
                        · 生肖提取器、重点关注、平台优劣、历史比例<br />
                        · 自动采集：手动采集已入库历史、挂起区、采集监控、数据源候选<br />
                        · 预测数据录入的平台/栏目下拉<br />
                        并停止参与自动采集。平台信息列表仍可见（带停用标记）。
                      </span>
                    }>
                      <InfoOutlinedIcon sx={{ fontSize: 14, color: '#4f7fc0', cursor: 'help', ml: 0.3, verticalAlign: 'middle' }} />
                    </Tooltip>
                  </TableCell>
                  <TableCell width="8%" sx={{ whiteSpace: 'nowrap' }}>接口获取</TableCell>
                  <TableCell width="5%">排序
                    <Tooltip title={
                      <span style={{ fontSize: 12, lineHeight: 1.7 }}>
                        排序号：越小越靠前，空值排最后。<b>影响以下展示顺序</b>：<br />
                        · 平台信息列表（启用优先→排序号）<br />
                        · 自动采集·数据源列表（同平台+同来源内）<br />
                        · 预测数据(录入) 列表 + 平台/栏目下拉<br />
                        · 平台优劣的栏目顺序与【NN】序号<br />
                        · 历史比例、生肖提取器、重点关注
                      </span>
                    }>
                      <InfoOutlinedIcon sx={{ fontSize: 14, color: '#4f7fc0', cursor: 'help', ml: 0.3, verticalAlign: 'middle' }} />
                    </Tooltip>
                  </TableCell>
                  <TableCell width="8%" onClick={() => toggleHistSort('histHit')}
                    sx={{ cursor: 'pointer', userSelect: 'none' }}>
                    历史连中<SortMark active={histSort?.key === 'histHit'} dir={histSort?.dir ?? 'desc'} />
                  </TableCell>
                  <TableCell width="8%" onClick={() => toggleHistSort('histMiss')}
                    sx={{ cursor: 'pointer', userSelect: 'none' }}>
                    历史连断<SortMark active={histSort?.key === 'histMiss'} dir={histSort?.dir ?? 'desc'} />
                  </TableCell>
                  <TableCell width="6%" align="center">预测记录</TableCell>
                  <TableCell width="9%" sx={{ pr: 1.5 }}>更新时间</TableCell>
                  <TableCell width="9%" align="center" sx={{ pl: 1.5 }}>操作</TableCell>
                </TableRow></TableHead>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p.id} hover>
                      <TableCell>{p.id}</TableCell>
                      <TableCell><Chip text={p.plat_type} bg="#eef3fa" fg="#2f5fa8" /></TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.plat_name}>{p.plat_name}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.plat_predict_name}>{p.plat_predict_name}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.source_sheet || '—'}</TableCell>
                      <TableCell sx={{ maxWidth: 260, minWidth: 120 }}>
                        {p.plat_web_url ? (
                          <Tooltip title={p.plat_web_url}>
                            <a href={p.plat_web_url} target="_blank" rel="noreferrer"
                              style={{ display: 'block', fontSize: 11.5, color: '#2f5fa8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {p.plat_web_url}
                            </a>
                          </Tooltip>
                        ) : <span style={{ color: '#c0392b', fontSize: 11.5 }}>无网址</span>}
                      </TableCell>
                      <TableCell>
                        {p.plat_status === 1
                          ? <Chip text="启用" bg="#d9f0d5" fg="#2e6b12" />
                          : <Chip text="停用" bg="#e9ecef" fg="#6b7788" />}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {p.api_enabled === 1
                          ? <Chip text="已开启" bg="#e8f0fe" fg="#2f5fa8" />
                          : <Chip text="未开启" bg="#f3f5f8" fg="#8a94a3" />}
                      </TableCell>
                      <TableCell>{p.plat_sort_no ?? '—'}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.plat_hist_max_hit ?? ''}>{p.plat_hist_max_hit || '—'}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.plat_hist_max_miss ?? ''}>{p.plat_hist_max_miss || '—'}</TableCell>
                      <TableCell align="center">{p.prediction_count}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', pr: 1.5 }} title={fmtTime(p.updated_at)}>{fmtTime(p.updated_at)}</TableCell>
                      <TableCell align="center" sx={{ whiteSpace: 'nowrap', pl: 1.5 }}>
                        <Tooltip title="查看历史预测内容">
                          <IconButton size="small" onClick={() => setHist({ id: p.id, platform: p.plat_name, channel: p.plat_predict_name })}>
                            <HistoryIcon sx={{ fontSize: 17, color: '#4f7fc0' }} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title={p.plat_focus ? '取消重点关注' : '设为重点关注'}>
                          <IconButton size="small" onClick={() => toggleFocus(p)}>
                            {p.plat_focus
                              ? <Star sx={{ fontSize: 17, color: '#f5a623' }} />
                              : <StarBorder sx={{ fontSize: 17, color: '#8a94a3' }} />}
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="编辑平台信息">
                          <IconButton size="small" onClick={() => setEditId(p.id)}><EditOutlined sx={{ fontSize: 17 }} /></IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                  {rows.length === 0 && <TableRow><TableCell colSpan={13} align="center" sx={{ color: '#8a94a3', py: 3 }}>没有匹配的平台</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
            <TablePager
              total={data.total} page={page} pageSize={pageSize}
              onChange={(p, s) => { setPage(p); setPageSize(s); }}
            />
          </div>
        )}
      </div>
      )}

      {pageTab === 'parse' && (
        <div className="dash-card">
          <div style={{ marginBottom: 12 }}>{pageTabs}</div>
          <ParseModesTab />
        </div>
      )}

      {pageTab === 'clean' && (
        <div className="dash-card" style={{ padding: '14px 18px' }}>
          <div style={{ marginBottom: 12 }}>{pageTabs}</div>
          <span style={{ fontSize: 12.5, color: '#8a94a3' }}>先检查、确认后写库；检测为只读，不修改数据。</span>
          <div style={{ marginTop: 16, fontSize: 13, fontWeight: 700, color: '#3b4656' }}>一、数据维护</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <Tooltip title="按预测类型规范化预测内容、「不明确」统一为「不确定」、重算被杀内容；并检查无法识别和类型不一致的记录">
              <Button size="small" variant="outlined" disabled={cleaning} onClick={cleanData}
                startIcon={cleaning ? <CircularProgress size={14} /> : <AutoFixHighOutlined />}>数据清洗</Button>
            </Tooltip>
            <Button size="small" variant="text" disabled={!!maintLoading} onClick={() => queryMaint('clean')}
              startIcon={maintLoading === 'clean' ? <CircularProgress size={12} /> : undefined}
              sx={{ minWidth: 0, px: 0.8, fontSize: 12 }}>查询</Button>
            <Tooltip title="按玩法重新判定所有已结算及待开奖记录的命中/未命中（先检查、确认后再写库），并自动刷新历史连势">
              <Button size="small" variant="outlined" disabled={recalcHit} onClick={recalcHistoryHit}
                startIcon={recalcHit ? <CircularProgress size={14} /> : <ChecklistOutlined />}>重算历史命中</Button>
            </Tooltip>
            <Button size="small" variant="text" disabled={!!maintLoading} onClick={() => queryMaint('hit')}
              startIcon={maintLoading === 'hit' ? <CircularProgress size={12} /> : undefined}
              sx={{ minWidth: 0, px: 0.8, fontSize: 12 }}>查询</Button>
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
              {!maintQuery ? '尚未查询，点击「数据清洗」或「重算历史命中」右侧的「查询」查看待处理明细。'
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

          <div style={{ marginTop: 20, borderTop: '1px solid #edf0f4', paddingTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#3b4656' }}>二、补录与结算</div>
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
            </div>
            <p className="dash-note" style={{ margin: '8px 0 0' }}>
              按日补默认值只能选今天及以前；按月补默认值历史月份补完整月，当月只补到前天，且只补已有开奖的日期。补默认值与更新结果均只作用于当前查询结果范围，请先查询再操作；更新结果不按内容状态筛选。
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
                        <TableRow key={r.key} hover>
                          <TableCell><Chip text={r.statusLabel} bg={pc.bg} fg={pc.fg} /></TableCell>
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
                        <TableRow><TableCell colSpan={9} align="center" sx={{ color: !pvData ? '#8a94a3' : '#2e6b12', py: 3 }}>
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

          <div style={{ marginTop: 20, borderTop: '1px solid #edf0f4', paddingTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#3b4656' }}>三、数据检测</div>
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
                <button className="pill" onClick={() => setValidateRange('7')}>近7天</button>
                <button className="pill" onClick={() => setValidateRange('30')}>近30天</button>
                <button className="pill" onClick={() => setValidateRange('month')}>本月</button>
                <button className="pill" onClick={() => setValidateRange('all')}>全部</button>
              </div>
              <TextField size="small" type="date" label="开始日期" value={vFrom} onChange={(e) => setVFrom(e.target.value)}
                sx={{ ...filterFieldSx, width: 165 }} slotProps={{ inputLabel: { shrink: true } }} />
              <span style={{ color: '#8a94a3' }}>~</span>
              <TextField size="small" type="date" label="结束日期" value={vTo} onChange={(e) => setVTo(e.target.value)}
                sx={{ ...filterFieldSx, width: 165 }} slotProps={{ inputLabel: { shrink: true } }} />
              <TextField size="small" placeholder="平台/栏目/内容关键字" value={vKw}
                onChange={(e) => setVKw(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void runValidate(); }}
                sx={{ ...filterFieldSx, width: 200 }} />
              <Button size="small" variant="contained" disabled={vRunning} onClick={runValidate}
                startIcon={vRunning ? <CircularProgress size={14} /> : <SearchIcon />}>开始检测</Button>
              <Button size="small" variant="outlined" disabled={vRunning}
                onClick={() => { setVType('__all__'); setVFrom(''); setVTo(''); setVKw(''); setVStatus(''); setVData(null); setVPage(0); setVCollapsed(false); }}>重置</Button>
            </div>

            {vData && (
              <>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
                  <span style={{ fontSize: 12.5, color: '#5b6673' }}>扫描 <b>{vData.scanned}</b> 条</span>
                  {(['normal', 'placeholder', 'legacy', 'empty', 'invalid', 'unknown'] as PredictionStatus[]).map((s) => {
                    const c = VALIDATE_COLOR[s];
                    if (s === 'normal' || s === 'placeholder') {
                      return (
                        <span key={s} className="pill" style={{ background: c.bg, color: c.fg, borderColor: c.bg }}>
                          {VALIDATE_STATUS_LABEL[s]} {vData.summary[s]}
                        </span>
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
                      <TableCell width="7%">状态</TableCell>
                      <TableCell width="6%">类型</TableCell>
                      <TableCell width="8%">日期</TableCell>
                      <TableCell width="6%">期号</TableCell>
                      <TableCell width="11%">平台</TableCell>
                      <TableCell width="11%">栏目</TableCell>
                      <TableCell width="15%">预测内容</TableCell>
                      <TableCell width="16%" sx={{ color: '#7a8699', fontWeight: 500 }}>问题说明</TableCell>
                      <TableCell width="13%" sx={{ color: '#7a8699', fontWeight: 500 }}>建议</TableCell>
                      <TableCell width="7%" align="center">操作</TableCell>
                    </TableRow></TableHead>
                    <TableBody>
                      {vShown.map((r) => (
                        <TableRow key={r.id} hover>
                          <TableCell><Chip text={VALIDATE_STATUS_LABEL[r.status]} bg={VALIDATE_COLOR[r.status].bg} fg={VALIDATE_COLOR[r.status].fg} /></TableCell>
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
                        <TableRow><TableCell colSpan={10} align="center" sx={{ color: '#8a94a3', py: 3 }}>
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

          <div style={{ marginTop: 20, borderTop: '1px solid #edf0f4', paddingTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#3b4656' }}>四、同名栏目冲突</div>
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
      )}

      <Dialog open={!!predEdit} onClose={() => { if (!editSaving) setPredEdit(null); }} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 600, color: '#111827' }}>
          {predEdit?.id == null ? '补录预测内容' : '编辑预测内容'}
        </DialogTitle>
        <DialogContent dividers>
          {predEdit && (
            <div style={{ display: 'grid', gap: 14 }}>
              <FormRowTop label="记录">
                <div style={{ fontSize: 12.5, color: '#5b6673', lineHeight: '32px' }}>
                  {predEdit.id != null ? `#${predEdit.id} · ` : ''}{predEdit.date} · {predEdit.type}
                  {predEdit.platform ? ` · ${predEdit.platform}${predEdit.channel ? ` / ${predEdit.channel}` : ''}` : ''}
                  {predEdit.source === 'validate' ? '（数据检测）' : '（补录查询）'}
                </div>
              </FormRowTop>
              <FormRowTop label="预测内容">
                <TextField
                  size="small" fullWidth multiline minRows={3} value={editContent}
                  onChange={(e) => { setEditContent(e.target.value); setEditErr(''); }}
                  sx={multilineFieldSx}
                  helperText={predEdit.type === '波色' ? '两种不同波色，如：红波、蓝波；也可填「不确定 / 不明确」' : '按该类型的规则填写；也可填「不确定 / 不明确」'}
                />
              </FormRowTop>
              <FormRowTop label="备注">
                <TextField size="small" fullWidth value={editRemark}
                  onChange={(e) => setEditRemark(e.target.value)} sx={formFieldSx} />
              </FormRowTop>
              {editErr && <Alert severity="error">{editErr}</Alert>}
            </div>
          )}
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setPredEdit(null)} disabled={editSaving}>取消</Button>
          <Button size="small" variant="contained" onClick={savePredEdit} disabled={editSaving || !canFill}
            startIcon={editSaving ? <CircularProgress size={14} /> : undefined}>{predEdit?.id == null ? '补录' : '保存'}</Button>
        </DialogActions>
      </Dialog>

      <EditPlatformDialog
        editId={editId}
        types={typeTabs}
        onClose={() => setEditId(null)}
        onSaved={(msg) => { setToast(msg); setTick((t) => t + 1); }}
      />
      <PredictionHistoryDialog
        open={!!hist}
        onClose={() => setHist(null)}
        platformId={hist?.id ?? null}
        platformName={hist?.platform}
        channelName={hist?.channel}
      />
      <Snackbar open={!!toast} autoHideDuration={3500} onClose={() => setToast('')} message={toast} />
    </div>
  );
}

function EditPlatformDialog({
  editId, types, onClose, onSaved,
}: {
  editId: number | null;
  types: string[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [detail, setDetail] = useState<PlatformDetail | null>(null);
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (editId == null) {
      setDetail(null); setForm(null); setErr(''); setConfirmOpen(false); setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true); setErr(''); setConfirmOpen(false);
    fetch(`/api/config/platforms/${editId}`, { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
        if (alive) {
          setDetail(d.platform);
          setForm(fromDetail(d.platform));
        }
      })
      .catch((e) => { if (alive) setErr(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [editId]);

  const set = (k: string, v: any) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const nameChanged = !!(form && detail && (
    String(form.plat_name).trim() !== detail.plat_name
    || String(form.plat_predict_name).trim() !== detail.plat_predict_name
  ));

  const typeOptions = useMemo(() => {
    const arr = [...types, ...TYPES];
    if (form?.plat_type) arr.push(form.plat_type);
    return [...new Set(arr)];
  }, [types, form?.plat_type]);

  const sheetOptions = useMemo(() => {
    const arr = [...SHEET_ORDER];
    if (form?.source_sheet) arr.push(form.source_sheet);
    return [...new Set(arr)];
  }, [form?.source_sheet]);

  const validate = () => {
    if (!form) return '表单未加载';
    if (!String(form.plat_type || '').trim()) return '请选择平台类型';
    if (!String(form.plat_name || '').trim()) return '平台名称不能为空';
    if (!String(form.plat_predict_name || '').trim()) return '栏目名称不能为空';
    return '';
  };

  const save = () => {
    const e = validate();
    if (e) { setErr(e); return; }
    if (nameChanged) { setConfirmOpen(true); return; }
    void doSave();
  };

  async function doSave() {
    if (editId == null || !form) return;
    setSaving(true); setErr('');
    try {
      const r = await fetch(`/api/config/platforms/${editId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d?.error || '保存失败'); setConfirmOpen(false); return; }
      setConfirmOpen(false);
      onSaved(d.affectedPredictions ? `已保存，同步更新 ${d.affectedPredictions} 条历史预测记录` : '平台信息已保存');
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog open={editId !== null} onClose={onClose} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 600, color: '#111827' }}>
          编辑平台信息{detail ? ` · ${detail.plat_name} / ${detail.plat_predict_name}` : ''}
        </DialogTitle>
        <DialogContent dividers>
          {loading ? <div style={{ padding: 24, textAlign: 'center' }}><CircularProgress size={26} /></div>
            : err && !form ? <Alert severity="error">{err}</Alert>
              : form && detail ? (
                <div style={{ display: 'grid', gap: 14 }}>
                  {nameChanged && (
                    <Alert severity="warning">
                      平台名称/栏目名称已修改，保存后会同步更新该平台 <b>{detail.prediction_count}</b> 条历史预测记录（含已软删除记录）。
                    </Alert>
                  )}

                  <Section title="基础信息">
                    <FormRow label="平台类型">
                      <TextField select size="small" fullWidth value={form.plat_type} onChange={(e) => set('plat_type', e.target.value)} sx={formFieldSx}>
                        {typeOptions.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                      </TextField>
                    </FormRow>
                    <FormRow label="来源 sheet">
                      <TextField select size="small" fullWidth value={form.source_sheet} onChange={(e) => set('source_sheet', e.target.value)} sx={formFieldSx}>
                        <MenuItem value="">（未设置）</MenuItem>
                        {sheetOptions.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
                      </TextField>
                    </FormRow>
                    <FormRow label="平台名称">
                      <TextField size="small" fullWidth value={form.plat_name} onChange={(e) => set('plat_name', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                    <FormRow label="栏目名称">
                      <TextField size="small" fullWidth value={form.plat_predict_name} onChange={(e) => set('plat_predict_name', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                    <FormRow label="状态">
                      <TextField select size="small" fullWidth value={form.plat_status} onChange={(e) => { const v = Number(e.target.value); set('plat_status', v); if (v === 0) set('api_enabled', 0); }} sx={formFieldSx}>
                        <MenuItem value={1}>启用</MenuItem>
                        <MenuItem value={0}>停用</MenuItem>
                      </TextField>
                    </FormRow>
                    <FormRow label="接口获取">
                      <FormControlLabel
                        control={<Checkbox size="small" checked={Number(form.api_enabled) === 1}
                          disabled={Number(form.plat_status) === 0}
                          onChange={(e) => set('api_enabled', e.target.checked ? 1 : 0)} />}
                        label={Number(form.plat_status) === 0 ? '平台停用时接口获取默认关闭' : '允许自动采集'}
                        sx={formFieldSx}
                      />
                    </FormRow>
                    <FormRow label="重点关注">
                      <FormControlLabel
                        control={<Checkbox size="small" checked={Number(form.plat_focus) === 1} onChange={(e) => set('plat_focus', e.target.checked ? 1 : 0)} />}
                        label="设为重点关注平台"
                        sx={formFieldSx}
                      />
                    </FormRow>
                    <FormRow label="排序号">
                      <TextField size="small" fullWidth type="number" value={form.plat_sort_no} onChange={(e) => set('plat_sort_no', e.target.value)}
                        slotProps={{ htmlInput: { min: 0, max: 65535, step: 1 } }} sx={formFieldSx} />
                    </FormRow>
                  </Section>

                  <Section title="链接信息">
                    <FormRow label="栏目原始路径">
                      <TextField size="small" fullWidth value={form.plat_url_name} onChange={(e) => set('plat_url_name', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                    <FormRow label="展示网址">
                      <TextField size="small" fullWidth value={form.plat_url_display} onChange={(e) => set('plat_url_display', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                    <FormRow label="完整网页地址">
                      <TextField size="small" fullWidth value={form.plat_web_url} onChange={(e) => set('plat_web_url', e.target.value)}
                        placeholder="https://..." sx={formFieldSx} />
                    </FormRow>
                  </Section>

                  <Section title="展示信息">
                    <FormRow label="备注">
                      <TextField size="small" fullWidth value={form.plat_remark} onChange={(e) => set('plat_remark', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                    <FormRow label="提醒">
                      <TextField size="small" fullWidth value={form.plat_reminder} onChange={(e) => set('plat_reminder', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                    <FormRow label="历史连中">
                      <TextField size="small" fullWidth value={form.plat_hist_max_hit} onChange={(e) => set('plat_hist_max_hit', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                    <FormRow label="历史连断">
                      <TextField size="small" fullWidth value={form.plat_hist_max_miss} onChange={(e) => set('plat_hist_max_miss', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                    <FormRow label="个人备注">
                      <TextField size="small" fullWidth value={form.personal_remark} onChange={(e) => set('personal_remark', e.target.value)} sx={formFieldSx} />
                    </FormRow>
                  </Section>

                  <details style={{ border: '1px solid #eef1f5', borderRadius: 8, padding: '8px 12px', background: '#fafbfd' }}>
                    <summary style={{ cursor: 'pointer', fontSize: 13.5, fontWeight: 600, color: '#111827' }}>AI 分析字段（点击展开）</summary>
                    <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                      {AI_TEXT_FIELDS.map(({ key, label }) => (
                        <FormRow key={key} label={label}>
                          <TextField size="small" fullWidth value={form[key]} onChange={(e) => set(key, e.target.value)} sx={formFieldSx} />
                        </FormRow>
                      ))}
                      <FormRow label="AI-03 稳定性评分">
                        <TextField size="small" fullWidth type="number" value={form.ai_03_wendingxing_pingfen}
                          onChange={(e) => set('ai_03_wendingxing_pingfen', e.target.value)}
                          slotProps={{ htmlInput: { min: 0, max: 100, step: 0.1 } }} sx={formFieldSx} />
                      </FormRow>
                      <FormRow label="AI-10 综合排名">
                        <TextField size="small" fullWidth type="number" value={form.ai_10_zonghe_paiming}
                          onChange={(e) => set('ai_10_zonghe_paiming', e.target.value)}
                          slotProps={{ htmlInput: { min: 0, max: 65535, step: 1 } }} sx={formFieldSx} />
                      </FormRow>
                    </div>
                  </details>

                  {err && <Alert severity="error">{err}</Alert>}
                </div>
              ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>取消</Button>
          <Button variant="contained" onClick={save} disabled={saving || loading || !form}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 600, color: '#2f3a4a' }}>确认同步历史记录</DialogTitle>
        <DialogContent>
          <div style={{ fontSize: 13.5, lineHeight: 1.9, color: '#3b4656' }}>
            平台：{detail?.plat_name} / {detail?.plat_predict_name}
            <br />
            修改为：{form?.plat_name} / {form?.plat_predict_name}
            <br />
            将同步更新该平台 <b>{detail?.prediction_count ?? 0}</b> 条历史预测记录（含已软删除），是否继续？
          </div>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)}>取消</Button>
          <Button variant="contained" onClick={() => void doSave()} disabled={saving}>
            {saving ? '保存中…' : '确认修改'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
