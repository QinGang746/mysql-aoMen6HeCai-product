'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  MenuItem, Snackbar, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { useAuth } from '@/components/AuthProvider';
import { SHEET_ORDER } from '@/lib/platform';
import { localToday } from '@/lib/dates';
import { checkContent } from '@/lib/entry';
import type { PredictionStatus } from '@/lib/predictionValidate';
import { BLOCK_TABS_SX } from '@/components/PlatformTypeTabs';
import PredictionHistoryDialog from '@/components/PredictionHistoryDialog';
import ParseModesTab from './ParseModesTab';
import InfoTab from './InfoTab';
import CleanTab from './CleanTab';
import { useConfirm } from '@/components/ConfirmProvider';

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
  source: 'validate' | 'preview' | 'placeholder';
  platformId?: number | null; platform?: string; channel?: string | null; issue?: string; sheet?: string | null;
};
type CleanSection = 'overview' | 'maintain' | 'fill' | 'detect' | 'placeholder' | 'conflict';
type PlaceholderRow = {
  id: number; drawDate: string; issue: string; type: string; platform: string;
  channel: string | null; content: string; hit: string; sourceFile: string | null;
  sheet: string | null; remark: string | null; status: 'placeholder' | 'legacy';
};
type PlaceholderResp = { ok: boolean; total: number; page: number; pageSize: number; rows: PlaceholderRow[] };
type CleanSummary = {
  counts: {
    total: number; placeholder: number; legacy: number; empty: number; future: number;
    orphan: number; dup: number; mismatch: number; disabled: number; pending: number;
  };
  generatedAt: string;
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
  const confirm = useConfirm();
  const { permissions } = useAuth();
  const canFill = permissions.includes('admin.predictions') && permissions.includes('admin.predictions.edit');
  // 页内 Tab 权限：平台信息=业务；解析方案/数据清洗=系统维度，需在「系统授权」单独授予
  const canInfoTab = permissions.includes('config.platforms.info');
  const canParseTab = permissions.includes('config.platforms.parse');
  const canCleanTab = permissions.includes('config.platforms.clean');
  const allowedTabs = useMemo(() => ([
    ...(canInfoTab ? [{ value: 'info' as const, label: '平台信息' }] : []),
    ...(canParseTab ? [{ value: 'parse' as const, label: '解析方案' }] : []),
    ...(canCleanTab ? [{ value: 'clean' as const, label: '数据清洗' }] : []),
  ]), [canInfoTab, canParseTab, canCleanTab]);
  const today = localToday();
  const [pageTab, setPageTab] = useState<'info' | 'parse' | 'clean'>('info');
  const [tick, setTick] = useState(0);
  const [editId, setEditId] = useState<number | null>(null);
  const [toast, setToast] = useState('');
  const [hist, setHist] = useState<{ id: number; platform: string; channel: string } | null>(null);

  // 权限异步加载/变更后，当前 Tab 若已无权限则切到第一个可用 Tab
  useEffect(() => {
    if (!allowedTabs.length) return;
    if (!allowedTabs.some((t) => t.value === pageTab)) setPageTab(allowedTabs[0].value);
  }, [allowedTabs, pageTab]);

  // 数据清洗 → 补录与结算

  // 手工编辑预测内容（检测结果 / 补录查询共用）
  const [predEdit, setPredEdit] = useState<PredEdit | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editRemark, setEditRemark] = useState('');
  const [editErr, setEditErr] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [cleanRefresh, setCleanRefresh] = useState(0);

  // 数据清洗 → 数据检测

  // 数据清洗 · 左侧导航 / 概览 / 维护筛选 / 占位清理 / 批量选择

  // 列表清空时恢复展开，避免空列表被上一次的“收起”状态遮住

  // 历史连中/连断三态排序：默认 → 降序 → 升序 → 默认；服务端全局排序（跨分页）



  // 补默认值后直接就地更新当前列表，不重新查询

  const openPredEdit = (r: { id: number | null; type: string; drawDate: string; content: string | null; remark: string | null; platformId?: number | null; platform?: string; channel?: string | null; issue?: string; sheet?: string | null }, source: 'validate' | 'preview' | 'placeholder') => {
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

      // 编辑保存后让数据清洗 Tab 自行刷新对应列表（通过 cleanRefresh 计数）
      setCleanRefresh((k) => k + 1);
      setToast(creating ? '已补录' : '已保存');
      setPredEdit(null);
    } catch (e) {
      setEditErr(String(e));
    } finally {
      setEditSaving(false);
    }
  };

  const deletePredEdit = async () => {
    if (!predEdit?.id || editSaving) return;
    if (!canFill) { setEditErr('需要「预测数据录入 / 编辑」权限'); return; }
    if (!await confirm(`删除这条预测记录？\n${predEdit.date} · ${predEdit.type} · ${predEdit.platform ?? ''}${predEdit.channel ? ` / ${predEdit.channel}` : ''}`)) return;
    setEditSaving(true);
    setEditErr('');
    const source = predEdit.source;
    try {
      const r = await fetch(`/api/admin/predictions?id=${predEdit.id}`, { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setEditErr(d.error || '删除失败'); return; }
      setPredEdit(null);
      setToast('已删除');
      setCleanRefresh((k) => k + 1);
    } catch (e) {
      setEditErr(String(e));
    } finally {
      setEditSaving(false);
    }
  };





  // 顶部 Tab 按类型分类；顺序沿用 TYPES（9肖 → 8肖 → …），未在 TYPES 里的排最后

  // sheet 多选下拉：接口按当前类型返回可用 sheet；排序沿用 SHEET_ORDER

  const pageTabs = (
    <Tabs value={pageTab} onChange={(_, v) => setPageTab(v)} sx={BLOCK_TABS_SX}>
      {allowedTabs.map((t) => <Tab key={t.value} value={t.value} label={t.label} />)}
    </Tabs>
  );


  return (
    <div className="dash-page">
      {!allowedTabs.length && (
        <div className="dash-card" style={{ padding: 16 }}>
          <Alert severity="warning">当前账号没有「平台信息」页内 Tab 权限，请联系管理员在「用户授权」或「系统授权」中配置。</Alert>
        </div>
      )}
      {pageTab === 'info' && canInfoTab && (
        <InfoTab
          pageTabs={pageTabs}
          onEdit={(id) => setEditId(id)}
          onHist={(r) => setHist(r)}
          onToast={(msg) => setToast(msg)}
        />
      )}

      {pageTab === 'parse' && canParseTab && (
        <div className="dash-card">
          <div style={{ marginBottom: 12 }}>{pageTabs}</div>
          <ParseModesTab />
        </div>
      )}

      {pageTab === 'clean' && canCleanTab && (
        <CleanTab
          pageTabs={pageTabs}
          canFill={canFill}
          refreshKey={cleanRefresh}
          setToast={setToast}
          openPredEdit={(r, source) => openPredEdit(r, source)}
          onRefreshMain={() => setTick((t) => t + 1)}
        />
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
                  {predEdit.source === 'validate' ? '（数据检测）' : predEdit.source === 'placeholder' ? '（占位清理）' : '（补录查询）'}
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
          {predEdit?.id != null && (
            <Button size="small" color="error" onClick={() => void deletePredEdit()} disabled={editSaving || !canFill}
              startIcon={<DeleteOutline />} sx={{ mr: 'auto' }}>删除</Button>
          )}
          <Button size="small" onClick={() => setPredEdit(null)} disabled={editSaving}>取消</Button>
          <Button size="small" variant="contained" onClick={savePredEdit} disabled={editSaving || !canFill}
            startIcon={editSaving ? <CircularProgress size={14} /> : undefined}>{predEdit?.id == null ? '补录' : '保存'}</Button>
        </DialogActions>
      </Dialog>

      <EditPlatformDialog
        editId={editId}
        types={TYPES}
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
