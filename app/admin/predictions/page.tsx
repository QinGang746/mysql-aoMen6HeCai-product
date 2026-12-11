'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Alert, Autocomplete, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Checkbox, FormControlLabel, IconButton, MenuItem, Radio, RadioGroup, Snackbar, TextField, ToggleButton, ToggleButtonGroup, Tooltip,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import HelpOutlined from '@mui/icons-material/HelpOutlined';
import UploadFile from '@mui/icons-material/UploadFile';
import Autorenew from '@mui/icons-material/Autorenew';
import LibraryAddCheckOutlined from '@mui/icons-material/LibraryAddCheckOutlined';
import PredictionExcelImport from '@/components/PredictionExcelImport';
import PredictionHistoryDialog from '@/components/PredictionHistoryDialog';
import PlatformTypeTabs, { FOCUS_TAB, ALL_TAB } from '@/components/PlatformTypeTabs';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import { PLATFORM_TYPE_TABS, THICK as T } from '@/lib/platform';
import { ENTRY_TYPES, CHOICE, isChoice, zodCountOf, killedOf } from '@/lib/entry';
import { isPlaceholderContent } from '@/lib/predictionValidate';
import { localToday } from '@/lib/dates';
import DayNav from '@/components/DayNav';
import { downloadCsv } from '@/lib/csv';
import { logExport } from '@/lib/exportAudit';
import { useConfirm } from '@/components/ConfirmProvider';

const HITS = ['待开奖', '命中', '未命中'];
const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const HIT_BG: Record<string, string> = { 命中: '#c1e87f', 未命中: '#ffb8b8', 待开奖: '#e9ecef' };
const HIT_FG: Record<string, string> = { 命中: '#1f3d0a', 未命中: '#c62828', 待开奖: '#6b7788' };
const KEY_BG = '#ffd966'; // 重点列表头底色
const GRAY = '#d9d9d9';
// 类型 Tab → 新增预测时默认来源 sheet
const TYPE_SHEET: Record<string, string> = {
  '9肖': '9肖-精选版', '8肖': '9肖-精选版',
  '7肖': '4肖6肖7肖', '6肖': '4肖6肖7肖', '4肖': '4肖6肖7肖',
  '2肖': '其它预测', '波色': '其它预测', '大小': '其它预测', '单双': '其它预测', '家野': '其它预测',
};

type Opt = { id: number; type: string; platform: string; name: string; path: string | null; sheet: string | null; url: string | null; target: string | null; web: string | null; display: string | null; added?: boolean };
type Form = { id?: number; opt: Opt | null; sheet: string; issue: string; content: string; hit: string; remark: string; url: string | null; target: string | null };

// 平台栏目属于哪个分类：直接取 platform_info.source_sheet
const inSheet = (o: Opt, sheet: string) => o.sheet === sheet;
const label = (o: Opt) => `${o.platform} · ${o.name}`;
// 网址：优先取实际网址；没有时展示网址本身是完整 http 链接才可点，否则只显示文字
const isHttp = (u: string | null) => !!u && /^https?:\/\//.test(u);
const linkOf = (url: string | null, target: string | null) => (isHttp(target) ? target : isHttp(url) ? url : null);
// 其它预测分类里的 4肖/2肖 实际是"杀"某几肖，与「平台预测」页保持一致
const typeLabel = (r: any) => (r.source_sheet === '其它预测' && (r.predict_type === '4肖' || r.predict_type === '2肖') ? `杀${r.predict_type}` : r.predict_type);

// 表单行：左侧标签（必填带红星），右侧控件，下方可带提示
function FormRow({ label, required, hint, error, children }: { label: string; required?: boolean; hint?: string; error?: boolean; children: React.ReactNode }) {
  return (
    <div className="pe-row">
      <label className="pe-label">{required && <i>*</i>}{label}</label>
      <div className="pe-ctl">
        {children}
        {hint && <div className={`pe-hint${error ? ' err' : ''}`}>{hint}</div>}
      </div>
    </div>
  );
}

// 列表列：b 决定表头分块与粗边框（同一块的外框加粗，块内细线）
const COLS = [
  { k: 'idx', t: '序号', b: 0, w: 48 }, { k: 'issue', t: '期号', b: 0, w: 72 }, { k: 'sheet', t: '分类', b: 0, w: 100 }, { k: 'type', t: '类型', b: 0, w: 64 },
  { k: 'platform', t: '平台', b: 1, w: 90 }, { k: 'channel', t: '栏目', b: 1, w: 110 },
  { k: 'content', t: '预测内容', b: 2, w: 190 }, { k: 'killed', t: '被杀', b: 2, w: 110 }, { k: 'hit', t: '结果', b: 2, w: 84 },
  { k: 'remark', t: '备注', b: 3, w: 100 }, { k: 'src', t: '来源', b: 3, w: 56 },
  { k: 'op', t: '操作', b: 4, w: 84 },
];
const BLOCKS = [
  { t: '基本信息', bg: '#b4c7e7', sub: '#dfe6f3' }, { t: '平台信息', bg: '#c9d3ea', sub: '#e4e9f5' },
  { t: '预测与结果（重点）', bg: '#F4B183', sub: KEY_BG }, { t: '其它', bg: GRAY, sub: '#ececec' }, { t: '', bg: GRAY, sub: '#ececec' },
];
const isLast = (i: number) => i === COLS.length - 1 || COLS[i + 1].b !== COLS[i].b;

export default function PredictionEntry() {
  const confirm = useConfirm();
  const { permissions } = useAuth();
  const canEdit = permissions.includes('admin.predictions.edit');
  const canImport = permissions.includes('admin.predictions.import');
  const canExportCsv = permissions.includes('admin.predictions.csv');
  const canFillDefault = permissions.includes('admin.predictions.fillDefault');
  const canRecalc = permissions.includes('admin.predictions.recalc');
  const cols = canEdit ? COLS : COLS.filter((c) => c.k !== 'op');
  const blocks = canEdit ? BLOCKS : BLOCKS.slice(0, 4);

  // 权限被撤销后立即关闭已经打开的表单/删除确认/导入弹窗，避免继续提交
  useEffect(() => { if (!canEdit) { setForm(null); setDel(null); } }, [canEdit]);
  useEffect(() => { if (!canImport) setImportOpen(false); }, [canImport]);

  const [date, setDate] = useState(localToday); // 默认选中当天
  const [openYm, setOpenYm] = useState<string | null>(() => localToday().slice(0, 7)); // 展开的月份，null = 全部折叠
  const [tab, setTab] = useState(FOCUS_TAB);
  const focusFallback = useRef(false);
  const [tick, setTick] = useState(0);
  const [hit, setHit] = useState('');
  const [kw, setKw] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [del, setDel] = useState<any | null>(null);
  const [toast, setToast] = useState('');
  const [updating, setUpdating] = useState(false);
  const [filling, setFilling] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [hist, setHist] = useState<{ platformId: number; platformName: string; channelName: string | null } | null>(null);

  const activeType = tab === FOCUS_TAB || tab === ALL_TAB ? '' : tab;
  const scopeGroup = tab === FOCUS_TAB ? FOCUS_TAB : ALL_TAB;
  const { data, loading, error } = useApi(`/api/admin/predictions?date=${date}&group=${encodeURIComponent(scopeGroup)}&type=${encodeURIComponent(activeType)}&today=${localToday()}&_=${tick}`);
  const opts = useApi(canEdit || canImport ? `/api/admin/predictions/options?date=${date}&_=${tick}` : null);
  const options: Opt[] = opts.data?.options ?? [];
  const allSheets: string[] = opts.data?.sheets ?? [];
  const groupLabel = tab === FOCUS_TAB ? '重点关注平台' : tab === ALL_TAB ? '全部' : tab;
  const defaultSheet = activeType && allSheets.includes(TYPE_SHEET[activeType]) ? TYPE_SHEET[activeType] : allSheets[0] ?? '';
  // 重点关注平台为空时，首次加载自动落到「全部」，避免录入页默认空白
  useEffect(() => {
    if (focusFallback.current || tab !== FOCUS_TAB || !data) return;
    focusFallback.current = true;
    if (Number(data.focusCount ?? 0) === 0) setTab(ALL_TAB);
  }, [tab, data]);
  const cur = date;
  const rows: any[] = data?.rows ?? [];
  // 占位行：当日无预测记录的启用平台（仅展示不入库；填写内容保存才创建）
  const placeholders: any[] = data?.placeholders ?? [];
  const today = localToday();

  const shown = [...rows, ...placeholders].filter((r) =>
    (!activeType || r.predict_type === activeType) && (!hit || (r.hit_result === hit && (hit === '命中' || !isPlaceholderContent(r.prediction_content)))) &&
    (!kw || `${r.platform_name}${r.channel_name ?? ''}${r.prediction_content}${r.killed_content ?? ''}${r.remark ?? ''}`.includes(kw)));
  const stat = {
    hit: rows.filter((r) => r.hit_result === '命中').length,
    miss: rows.filter((r) => r.hit_result === '未命中' && !isPlaceholderContent(r.prediction_content)).length,
    wait: rows.filter((r) => r.hit_result === '待开奖' && !isPlaceholderContent(r.prediction_content)).length,
    skip: rows.filter((r) => isPlaceholderContent(r.prediction_content)).length,
  };

  // CSV 导出当前日期 + 分组 + 筛选后的列表（与 HTML 导出同口径）
  const exportCsv = () => {
    const real = shown.filter((r) => !r.placeholder);
    if (!real.length) return;
    downloadCsv(`预测数据-${cur}-${groupLabel}.csv`,
      ['日期', '期号', '分类', '类型', '平台', '栏目', '预测内容', '被杀', '结果', '备注', '来源'],
      real.map((r) => [
        cur, r.issue_number, r.source_sheet, typeLabel(r), r.platform_name, r.channel_name,
        r.prediction_content, r.killed_content, isPlaceholderContent(r.prediction_content) ? '不计' : r.hit_result, r.remark, r.source_file === '手工录入' ? '手工' : '导入',
      ]));
    logExport({ page: '/admin/predictions', title: '预测数据', format: 'csv', actionCode: 'admin.predictions.csv', scope: `${cur} · ${groupLabel}`, rows: real.length });
  };

  const reload = () => setTick((t) => t + 1);
  const fillDefaults = async () => {
    if (filling) return;
    const n = placeholders.length;
    if (!await confirm(`给 ${cur}（${groupLabel}）未录入的平台补默认值「不确定」${n ? `（当前占位 ${n} 个）` : ''}？
补录后可点「更新结果」结算命中状态。`)) return;
    setFilling(true);
    try {
      const r = await fetch('/api/admin/predictions/fill-default', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: cur, group: tab, type: activeType }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '补默认值失败'); return; }
      setToast(`已补录 ${d.inserted} 条默认值「不确定」${d.missing > d.inserted ? `（${d.missing - d.inserted} 条已存在）` : ''}`);
      reload();
    } catch (e) {
      setToast(String(e));
    } finally {
      setFilling(false);
    }
  };

  const updateResults = async () => {
    if (updating) return;
    if (!await confirm(`按开奖数据重算 ${cur} 的预测结果（含待开奖 → 命中/未命中）？`)) return;
    setUpdating(true);
    try {
      const r = await fetch('/api/predictions/recalc', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: cur }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setToast(d.error || '更新失败'); return; }
      setToast(`已更新 ${d.changed} 条结果${d.settled ? `（其中待开奖结算 ${d.settled} 条）` : ''}`);
      reload();
    } catch (e) {
      setToast(String(e));
    } finally {
      setUpdating(false);
    }
  };
  const resetFilter = () => { setHit(''); setKw(''); };
  const go = (d: string) => { setDate(d); setOpenYm(d.slice(0, 7)); resetFilter(); };
  const openAdd = () => {
    setFormErr('');
    setForm({ opt: null, sheet: defaultSheet, issue: data?.issue ?? '', content: '', hit: '待开奖', remark: '', url: null, target: null });
  };
  const openEdit = (r: any) => {
    setFormErr('');
    const o = options.find((x) => x.id === r.platform_id) ?? null;
    // 平台信息里的「完整网页地址 / 展示网址」优先；没有时才回退到该条预测记录快照
    const url = o?.web ?? o?.display ?? r.url_display ?? o?.url ?? null;
    const target = o?.web ?? (r.target ?? o?.target ?? null);
    setForm({
      id: r.id,
      opt: o ?? { id: r.platform_id, type: r.predict_type, platform: r.platform_name, name: r.channel_name ?? '', path: null, sheet: r.source_sheet, url: null, target: null, web: null, display: null },
      sheet: r.source_sheet, issue: r.issue_number, content: r.prediction_content, hit: r.hit_result, remark: r.remark ?? '',
      url, target,
    });
  };
  // 选分类：平台随之过滤，已选平台不在该分类下则清空
  const pickSheet = (sheet: string) => setForm((f) => f && ({ ...f, sheet, ...(f.opt && !inSheet(f.opt, sheet) ? { opt: null, content: '', url: null, target: null } : {}) }));
  // 选平台：类型、网址随之带出；类型变了则清空预测内容
  const pickPlatform = (o: Opt | null) => setForm((f) => f && ({
    ...f, opt: o, content: o && f.opt?.type === o.type ? f.content : '',
    url: o?.web ?? o?.display ?? o?.url ?? null,
    target: o?.web ?? o?.target ?? null,
  }));
  // 当前分类下可选的平台栏目
  const dialogOptions = form ? options.filter((o) => inSheet(o, form.sheet)) : [];
  // 分类下拉：来源于 platform_info.source_sheet 的全部取值（编辑时若记录分类不在其中也要能显示）
  const sheetChoices = form && form.sheet && !allSheets.includes(form.sheet) ? [...allSheets, form.sheet] : allSheets;

  async function save(keepOpen: boolean) {
    if (!form) return;
    if (!form.id && !form.opt) { setFormErr('请选择平台栏目'); return; }
    setSaving(true); setFormErr('');
    try {
      const body = { id: form.id, date: cur, platformId: form.opt?.id, issue: form.issue, sheet: form.sheet, content: form.content, hit: form.hit, remark: form.remark };
      const res = await fetch('/api/admin/predictions', { method: form.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setFormErr(j.error ?? `保存失败（${res.status}）`); return; }
      setToast(form.id ? '已保存修改' : j.restored ? '已新增（恢复了同一栏目之前删除的记录）' : '已新增');
      reload();
      if (keepOpen) setForm({ ...form, opt: null, content: '', remark: '', url: null, target: null, hit: '待开奖' });
      else setForm(null);
    } catch (e) { setFormErr(String(e)); } finally { setSaving(false); }
  }

  async function remove() {
    if (!del) return;
    const res = await fetch(`/api/admin/predictions?id=${del.id}`, { method: 'DELETE' });
    const j = await res.json().catch(() => ({}));
    setDel(null);
    if (!res.ok) { setToast(j.error ?? '删除失败'); return; }
    setToast('已删除'); reload();
  }

  const typeN = form?.opt?.type ?? '';
  const nz = zodCountOf(typeN);
  const choice = isChoice(typeN);
  const zodPicked = form && !choice ? new Set([...form.content].filter((c) => '鼠牛虎兔龙蛇马羊猴鸡狗猪'.includes(c))).size : 0;
  const vague = form?.content.trim() === '不明确' || form?.content.trim() === '不确定';
  const killedNow = form?.opt && form.content && !vague ? killedOf(typeN, form.content) : '';

  const cell = (c: typeof COLS[number], i: number, r: any, idx: number, last: boolean): [React.ReactNode, React.CSSProperties] => {
    const st: React.CSSProperties = { ...(i === 0 ? { borderLeft: T } : {}), ...(isLast(i) ? { borderRight: T } : {}), ...(last ? { borderBottom: T } : {}) };
    switch (c.k) {
      case 'idx': return [idx + 1, st];
      case 'issue': return [`${r.issue_number}期`, st];
      case 'sheet': return [r.source_sheet, st];
      case 'type': return [typeLabel(r), st];
      case 'platform': return [r.platform_name, st];
      case 'channel': return [r.channel_name ? (
        <button type="button" className="pe-channel-link" title="查看该平台栏目的历史预测内容"
          onClick={() => {
            const pid = Number(r.platform_id);
            if (Number.isInteger(pid) && pid > 0) setHist({ platformId: pid, platformName: r.platform_name, channelName: r.channel_name });
          }}>{r.channel_name}</button>
      ) : '—', { ...st, textAlign: 'left' }];
      case 'content': {
        const skip = !r.placeholder && isPlaceholderContent(r.prediction_content);
        return [r.placeholder ? <span style={{ color: '#9aa5b1', fontStyle: 'italic' }}>未录入</span> : skip ? <span style={{ color: '#9aa5b1', fontStyle: 'italic' }}>{r.prediction_content}</span> : r.prediction_content, { ...st, letterSpacing: 1, fontSize: 12, background: !skip && r.hit_result === '未命中' ? GRAY : undefined }];
      }
      case 'killed': return [r.killed_content, { ...st, fontSize: 12 }];
      case 'hit': {
        const skip = !r.placeholder && isPlaceholderContent(r.prediction_content);
        return [skip ? '不计' : r.hit_result, { ...st, fontSize: 12, background: skip ? '#f1f3f7' : HIT_BG[r.hit_result], color: skip ? '#6b7788' : HIT_FG[r.hit_result] }];
      }
      case 'remark': return [r.remark, { ...st, textAlign: 'left' }];
      case 'src': return [r.placeholder ? '占位' : (r.source_file === '手工录入' ? '手工' : '导入'), { ...st, color: '#6b7788' }];
      default: return [
        <>
          <Tooltip title={r.placeholder ? '录入预测内容（保存后才入库）' : '编辑'}><IconButton size="small" sx={{ padding: '2px' }} onClick={() => openEdit(r)}><EditOutlined sx={{ fontSize: 16 }} /></IconButton></Tooltip>
          {!r.placeholder && (
            <Tooltip title="删除"><IconButton size="small" color="error" sx={{ padding: '2px' }} onClick={() => setDel(r)}><DeleteOutline sx={{ fontSize: 16 }} /></IconButton></Tooltip>
          )}
        </>, st];
    }
  };

  return (
    <div className="ref-card pe-card">
      <div className="sticky-bar pf-compact pe-sticky">
        <div className="subtab-bar sheet-tabs" style={{ marginBottom: 0, borderBottom: 'none' }}>
          <PlatformTypeTabs
            value={tab}
            onChange={(v) => { setTab(v); resetFilter(); }}
            types={PLATFORM_TYPE_TABS}
            focusCount={data?.focusCount}
          />
          <Tooltip
            placement="bottom-start"
            slotProps={{
              tooltip: {
                sx: {
                  maxWidth: 880, bgcolor: '#fff', color: '#3b4656', border: '1px solid #e5e9ef',
                  boxShadow: '0 10px 28px rgba(47,58,74,.18)', p: 1.25, borderRadius: '10px',
                },
              },
            }}
            title={
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6, color: '#2f3a4a' }}>预测数据 Excel 导入格式</div>
                <img
                  src="/prediction-excel-guide.png"
                  alt="预测数据 Excel 导入格式说明"
                  style={{ display: 'block', width: 840, maxWidth: '100%', height: 'auto', borderRadius: 6, border: '1px solid #edf0f4' }}
                />
                <div style={{ fontSize: 11.5, color: '#8a94a3', marginTop: 6, lineHeight: 1.6 }}>
                  A/B/C 列固定：序号 / 时间 / 期数；从 D 列起每个平台通常 3 列：预测、结果、被杀。
                  波色平台的预测占 2 列（整块 4 列）。最多 5 个 sheet：9肖-精选版、9肖-普通版01、9肖-普通版02、4肖6肖7肖、其它预测。
                </div>
              </div>
            }
          >
            <span
              role="button"
              tabIndex={0}
              aria-label="查看 Excel 导入格式说明"
              style={{ marginLeft: 6, display: 'inline-flex', alignItems: 'center', color: '#8a94a3', cursor: 'help', alignSelf: 'center' }}
            >
              <HelpOutlined sx={{ fontSize: 17 }} />
            </span>
          </Tooltip>
        </div>
        <div className="year-btns" style={{ marginBottom: 6 }}>
          <span className="pe-today" title="期号按开奖库推算，仅供参考">
            今天 <b>{today.slice(5).replace('-', '月')}日</b>
            {data?.today?.issue ? <> 是第 <b>{data.today.issue}</b> 期{!data.today.hasDraw && <em>（推算）</em>}</> : ' 暂无期号'}
          </span>
          <span className="pin-sep" />
          <span className="pf-flabel">结果</span>
          <button className={`year-btn${hit === '' ? ' active' : ''}`} onClick={() => setHit('')}>全部</button>
          {HITS.map((h) => <button key={h} className={`year-btn${hit === h ? ' active' : ''}`} onClick={() => setHit(hit === h ? '' : h)}>{h}</button>)}
          <span className="pin-sep" />
          <TextField size="small" placeholder="搜索平台 / 栏目 / 内容" value={kw} onChange={(e) => setKw(e.target.value)} sx={{ width: 200, '& input': { py: '4px', fontSize: 12.5 } }} />
          <span style={{ flex: 1 }} />
          {canExportCsv && (
            <Button size="small" variant="outlined" onClick={exportCsv} disabled={loading || !shown.length} sx={{ mr: 1 }}>导出 CSV</Button>
          )}
          {canImport && (
            <Button size="small" variant="outlined" startIcon={<UploadFile />} onClick={() => setImportOpen(true)} disabled={loading} sx={{ mr: 1 }}>Excel导入</Button>
          )}
          {canFillDefault && (
            <Button size="small" variant="outlined" startIcon={filling ? <CircularProgress size={14} /> : <LibraryAddCheckOutlined />}
              onClick={fillDefaults} disabled={filling || loading || cur > today} sx={{ mr: 1 }}>补默认值</Button>
          )}
          {canRecalc && (
            <Button size="small" variant="outlined" startIcon={updating ? <CircularProgress size={14} /> : <Autorenew />}
              onClick={updateResults} disabled={updating || loading} sx={{ mr: 1 }}>更新结果</Button>
          )}
          {canEdit && (
            <Button size="small" variant="contained" startIcon={<AddIcon />} onClick={openAdd} disabled={loading}>新增预测</Button>
          )}
        </div>
      </div>

      {error && <Alert severity="error">{error}</Alert>}
      {loading && !data && <CircularProgress />}
      {data && (
        <div className="side-layout">
          <DayNav data={data} date={date} openYm={openYm} today={today} onPick={go} onToggle={setOpenYm} />
          <div className="side-body pe-body" style={{ opacity: loading ? 0.5 : 1, transition: 'opacity .15s' }}>
            <div className="pf-hint" style={{ margin: '0 0 8px' }}>
              {cur}（{groupLabel}）：共 {rows.length} 条（命中 {stat.hit} · 未命中 {stat.miss} · 待开奖 {stat.wait}{stat.skip ? ` · 不计 ${stat.skip}` : ''}）{placeholders.length ? ` · 占位 ${placeholders.length} 条` : ''}，当前显示 {shown.length} 条。
              {!data.hasDraw && rows.length > 0 && ' 该日期开奖库暂无开奖结果。'}
            </div>
            <div className="pf-scroll pe-scroll">
              <table className="pf-tb pf-grid" style={{ minWidth: canEdit ? 1100 : 1016, width: '100%' }}>
                <thead>
                  <tr>
                    {blocks.map((b, bi) => {
                      const n = COLS.filter((c) => c.b === bi).length;
                      return (
                        <th key={bi} colSpan={n} style={{ top: 0, height: 30, background: b.bg, borderTop: T, borderRight: T, ...(bi === 0 ? { borderLeft: T } : {}), ...(bi === 2 ? { fontSize: 14, color: '#5a2d00' } : {}) }}>{b.t}</th>
                      );
                    })}
                  </tr>
                  <tr>
                    {cols.map((c, i) => {
                      const key = c.b === 2;
                      return (
                        <th key={c.k} style={{ top: 30, minWidth: c.w, height: key ? 34 : 30, background: BLOCKS[c.b].sub, borderBottom: T, ...(i === 0 ? { borderLeft: T } : {}), ...(isLast(COLS.indexOf(c)) ? { borderRight: T } : {}), ...(key ? { fontSize: 14.5, fontWeight: 800, color: '#7a3b00', letterSpacing: 1 } : {}) }}>{c.t}</th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, idx) => (
                    <tr key={r.id ?? `ph-${r.platform_id}`}>
                      {cols.map((c, i) => { const [node, st] = cell(c, COLS.indexOf(c), r, idx, idx === shown.length - 1); return <td key={c.k} style={{ height: 24, ...st }}>{node}</td>; })}
                    </tr>
                  ))}
                  {shown.length === 0 && <tr><td colSpan={cols.length} style={{ padding: 28, color: '#888', borderLeft: T, borderRight: T, borderBottom: T }}>{rows.length === 0 ? (canEdit ? '这一天在该分组下还没有预测记录，点右上角「新增预测」录入' : canImport ? '这一天在该分组下还没有预测记录；可通过右上角「Excel导入」批量录入' : '这一天在该分组下还没有预测记录') : '没有符合筛选条件的记录'}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 新增 / 编辑：表单样式（左标签右控件，分组展示） */}
      <Dialog open={!!form} onClose={() => !saving && setForm(null)} fullWidth maxWidth={false} slotProps={{ paper: { sx: { width: 620, maxWidth: 'calc(100vw - 32px)', borderRadius: '14px' } } }}>
        <div className="pe-head">
          <span className="pe-title">{form?.id ? '编辑预测' : '新增预测'}</span>
        </div>
        <DialogContent sx={{ pt: 0, pb: 1, px: 2 }}>
          {form && (
            <form className="pe-form" onSubmit={(e) => { e.preventDefault(); save(false); }} noValidate>
              {formErr && <Alert severity="error" sx={{ mb: 1.5 }}>{formErr}</Alert>}

              <div className="pe-group">基本信息</div>
              <FormRow label="栏目地址">
                <span className="pe-static pe-link">
                  {!form.url ? <span className="pe-muted">{form.opt ? '该栏目暂无栏目地址' : '选择平台后自动带出'}</span>
                    : linkOf(form.url, form.target)
                      ? <a href={linkOf(form.url, form.target)!} target="_blank" rel="noopener noreferrer" title={linkOf(form.url, form.target)!}>{form.url}</a>
                      : <span title="该网址不是完整链接，无法跳转">{form.url}</span>}
                </span>
              </FormRow>
              <FormRow label="日期">
                <span className="pe-static"><b>{cur}</b></span>
              </FormRow>
              <FormRow label="期号">
                <span className="pe-static"><b>{form.issue ? `${form.issue} 期` : '—'}</b>{!data?.hasDraw && !form.id && <em className="pe-est">（推算，开奖库暂无此期）</em>}</span>
              </FormRow>
              <FormRow label="分类" required={!form.id}>
                {form.id ? <span className="pe-static">{form.sheet || '—'}</span> : (
                  <TextField select size="small" fullWidth value={form.sheet} onChange={(e) => pickSheet(e.target.value)}>
                    {sheetChoices.map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
                  </TextField>
                )}
              </FormRow>
              <FormRow label="平台" required={!form.id} hint={form.id ? undefined : `列出「${form.sheet}」下的平台栏目，${cur} 已添加的显示为灰色不可选；可输入平台名或栏目名搜索`}>
                {form.id ? <span className="pe-static">{form.opt ? label(form.opt) : '—'}</span> : (
                  <Autocomplete
                    size="small" fullWidth options={dialogOptions} value={form.opt} onChange={(_, o) => pickPlatform(o)}
                    getOptionDisabled={(o) => !!o.added}
                    renderOption={(props, o) => { const { key, ...rest } = props as any; return <li key={key} {...rest}>{label(o)}{o.added && <em className="pe-added">已添加</em>}</li>; }}
                    groupBy={(o) => o.type} getOptionLabel={label} isOptionEqualToValue={(a, b) => a.id === b.id}
                    noOptionsText="该分类下没有匹配的平台栏目" loading={opts.loading}
                    renderInput={(p) => <TextField {...p} placeholder="请选择平台栏目" />}
                  />
                )}
              </FormRow>
              <FormRow label="类型" hint={form.opt ? undefined : '类型由所选平台栏目决定'}>
                <span className="pe-static">
                  {ENTRY_TYPES.map((t) => <span key={t} className={`pe-type${form.opt?.type === t ? ' on' : ''}`}>{t}</span>)}
                </span>
              </FormRow>

              <div className="pe-group">预测内容</div>
              <FormRow label="预测内容" required
                hint={!form.opt ? '请先选择平台' : vague ? '「不确定 / 不明确」按占位内容保存，被杀内容留空' : nz ? `已输入 ${zodPicked} 个生肖（${typeN}应为 ${nz} 个）` : typeN === '波色' ? '请勾选两种颜色' : undefined}
                error={!vague && !!nz && !!form.content && zodPicked !== nz}>
                {!form.opt ? <TextField size="small" fullWidth disabled placeholder="请先选择平台" />
                  : typeN === '波色' ? (
                    <div className="pe-checks">
                      {CHOICE['波色'].map((c) => {
                        const picked = form.content.split('、').filter(Boolean);
                        const on = picked.includes(c);
                        return (
                          <FormControlLabel key={c} label={c} control={
                            <Checkbox size="small" checked={on} disabled={!on && picked.length >= 2}
                              onChange={(e) => { const n = e.target.checked ? [...picked, c] : picked.filter((x) => x !== c); setForm({ ...form, content: CHOICE['波色'].filter((x) => n.includes(x)).join('、') }); }} />} />
                        );
                      })}
                    </div>
                  ) : choice ? (
                    <RadioGroup row value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })}>
                      {CHOICE[typeN].map((c) => <FormControlLabel key={c} value={c} control={<Radio size="small" />} label={c} />)}
                    </RadioGroup>
                  ) : (
                    <TextField size="small" fullWidth value={form.content} placeholder="如 鼠牛虎兔龙蛇马羊猴" onChange={(e) => setForm({ ...form, content: e.target.value })}
                      error={!vague && !!nz && !!form.content && zodPicked !== nz} />
                  )}
              </FormRow>
              <FormRow label="被杀内容" hint={form.opt ? (choice ? '预测内容的反面，选择后自动生成' : '12 个生肖里去掉预测内容后剩下的，输入后自动生成') : undefined}>
                <span className="pe-static pe-killed">{killedNow || <span className="pe-muted">{form.opt ? '选择 / 输入预测内容后自动生成' : '—'}</span>}</span>
              </FormRow>
              <FormRow label="备注">
                <TextField size="small" fullWidth value={form.remark} placeholder="如 可上午" onChange={(e) => setForm({ ...form, remark: e.target.value })} />
              </FormRow>
              <FormRow label="结果">
                {form.id ? (
                  <span className="pe-static">
                    <span className="pe-hit" style={{ background: HIT_BG[form.hit], color: HIT_FG[form.hit] }}>{form.hit}</span>
                  </span>
                ) : (
                  <ToggleButtonGroup exclusive size="small" value={form.hit} onChange={(_, v) => v && setForm({ ...form, hit: v })}
                    sx={{ '& .MuiToggleButton-root': { px: 2, py: 0.5, fontSize: 12.5 },
                      '& .Mui-selected[value="命中"]': { bgcolor: '#c1e87f !important', color: '#1f3d0a' },
                      '& .Mui-selected[value="未命中"]': { bgcolor: '#ffb8b8 !important', color: '#c62828' },
                      '& .Mui-selected[value="待开奖"]': { bgcolor: '#e9ecef !important', color: '#3b4656' } }}>
                    {HITS.map((h) => <ToggleButton key={h} value={h}>{h}</ToggleButton>)}
                  </ToggleButtonGroup>
                )}
              </FormRow>
              <button type="submit" hidden />
            </form>
          )}
        </DialogContent>
        <DialogActions className="pe-foot">
          <Button onClick={() => setForm(null)} disabled={saving}>取消</Button>
          {form && !form.id && <Button variant="outlined" onClick={() => save(true)} disabled={saving}>保存并继续新增</Button>}
          <Button variant="contained" onClick={() => save(false)} disabled={saving}>{saving ? '保存中…' : '保存'}</Button>
        </DialogActions>
      </Dialog>

      {/* 删除确认 */}
      <Dialog open={!!del} onClose={() => setDel(null)}>
        <DialogTitle sx={{ fontSize: 16 }}>确认删除这条记录？</DialogTitle>
        <DialogContent>
          {del && <div style={{ fontSize: 13.5, lineHeight: 1.8 }}>
            {del.draw_date} · {del.issue_number}期<br />{del.predict_type} · {del.platform_name} · {del.channel_name}<br />预测：{del.prediction_content}
            <div style={{ color: '#888', marginTop: 8 }}>为软删除（记录标记为已删除，不再显示和统计），之后在同一栏目重新新增会恢复它。</div>
          </div>}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDel(null)}>取消</Button>
          <Button color="error" variant="contained" onClick={remove}>删除</Button>
        </DialogActions>
      </Dialog>

      {canImport && (
        <PredictionExcelImport
          open={importOpen}
          onClose={() => setImportOpen(false)}
          options={options}
          onImported={() => { reload(); setToast('Excel 导入已处理，列表已刷新'); }}
        />
      )}

      <PredictionHistoryDialog
        open={!!hist}
        onClose={() => setHist(null)}
        platformId={hist?.platformId ?? null}
        platformName={hist?.platformName}
        channelName={hist?.channelName}
      />
      <Snackbar open={!!toast} autoHideDuration={2800} onClose={() => setToast('')} message={toast} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </div>
  );
}
