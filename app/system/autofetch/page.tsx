'use client';
// 系统管理 → 自动采集（重构版）
//   Tab1 数据源：来自「平台信息」列表，按栏目配置接口获取开关（URL 即 platform_info.plat_web_url）
//   Tab2 手动采集：左侧时间目录（与「预测数据（录入）」同款 DayNav）→ 获取最新/指定期 → 逐条确认 → 单条/一键保存
//   Tab3 任务日志：保存批次记录
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, LinearProgress, Link, MenuItem, Select, Snackbar, Stack, Switch, Tab, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import Refresh from '@mui/icons-material/Refresh';
import Edit from '@mui/icons-material/Edit';
import PlayArrow from '@mui/icons-material/PlayArrow';
import Save from '@mui/icons-material/Save';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import DayNav from '@/components/DayNav';
import { localToday } from '@/lib/dates';
import PendingTab from './PendingTab';
import MonitorTab from './MonitorTab';
import TablePager from '@/components/TablePager';
import { TYPE_STAT, TYPE_ORDER } from './typeStats';
import { PARSE_MODE_OPTIONS, normalizeParseModes } from '@/lib/fetch/parseModes';

/* ---------------- 类型 ---------------- */
type Channel = {
  id: number; platName: string; channelName: string; channelUrlName: string | null;
  predictType: string; sourceSheet: string; webUrl: string;
  effUrl: string;
  apiEnabled: boolean; apiMethod: string | null;
  urlKind: 'forum' | 'topic' | 'none';
  contentLabel: string | null; perPage: number;
  baseUrl: string | null; userId: number | null; topicUrl: string | null;
  typeSupported: boolean;
  lastFetchAt: string | null; lastDraw: number | null;
  fetchTag: string | null; fetchMessage: string | null; parseModes: string[]; platStatus: number;
};

/* 采集能力标签配色（浅色底 + 饱和字 + 同色描边，与 lib/fetch/task.ts FETCH_TAGS 同口径） */
const TAG_BG: Record<string, string> = {
  可自动获取: '#e8f6ec', 自动获取失败: '#fdecea', 地址待适配: '#fef4e6', 连接失败: '#eef1f4', 不支持采集: '#f2f4f6',
};
const TAG_FG: Record<string, string> = {
  可自动获取: '#1e8e4e', 自动获取失败: '#c0392b', 地址待适配: '#b26a1b', 连接失败: '#46586c', 不支持采集: '#6b7684',
};
const TAG_BD: Record<string, string> = {
  可自动获取: '#7fd0a0', 自动获取失败: '#f0a9a2', 地址待适配: '#f3c98b', 连接失败: '#b9c6d2', 不支持采集: '#cfd6dd',
};
const TAG_OPTIONS = ['可自动获取', '自动获取失败', '地址待适配', '连接失败', '不支持采集'];
type ReviewRow = {
  key: string; platformId: number; platformName: string; channelName: string; channelUrlName: string | null;
  predictType: string; sourceSheet: string; postId: number; drawYear: number; drawNo: number;
  zodiacs: string; killed: string; contentLabel: string; labelHit: boolean;
  drawDate: string | null; dbStatus: 'new' | 'same' | 'diff' | null; dbContent: string | null;
  urlDisplay: string; urlTarget: string;
  publishedAt: string; rawLine: string;
};
type SaveItemBody = Omit<ReviewRow, 'key' | 'contentLabel' | 'labelHit' | 'drawDate' | 'dbStatus' | 'dbContent' | 'publishedAt' | 'rawLine'>;

const C = { text: '#3b4656', muted: '#8a94a3', line: '#e5e9ef', primary: '#4f7fc0', soft: '#e9f0fa', warn: '#b7791f', bad: '#b23a3a', ok: '#2e7d5b' };
const DB_META: Record<string, { t: string; c: string }> = {
  new: { t: '新增', c: C.ok }, same: { t: '未变', c: C.muted }, diff: { t: '更新', c: C.warn }, null: { t: '挂起', c: C.warn },
};
const SNACK: Record<string, 'success' | 'info' | 'warning' | 'error'> = { ok: 'success', warn: 'warning', err: 'error' };

// 手动采集结果行：memo 隔离，勾选/全选只重渲染变化的行（几百行时整表重渲染会明显卡顿）
const RunRow = memo(function RunRow({ r, idx, checked, saving, canRun, onToggle, onSave }: {
  r: ReviewRow; idx: number; checked: boolean; saving: boolean; canRun: boolean;
  onToggle: (key: string, on: boolean) => void; onSave: (key: string) => void;
}) {
  const meta = DB_META[String(r.dbStatus)];
  return (
    <TableRow hover>
      <TableCell padding="checkbox">
        <Checkbox size="small" checked={checked} onChange={(e) => onToggle(r.key, e.target.checked)} />
      </TableCell>
      <TableCell sx={{ fontSize: 12, color: C.muted }}>{idx + 1}</TableCell>
      <TableCell sx={{ fontSize: 12.5, fontWeight: 600 }}>{r.drawNo}期</TableCell>
      <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
        {r.channelName}
        {!r.labelHit && <Tooltip title="帖子栏目名与配置不匹配，按数量校验通过"><span style={{ color: C.warn }}> ⚠</span></Tooltip>}
      </TableCell>
      <TableCell sx={{ fontSize: 12.5 }}>{r.predictType}</TableCell>
      <TableCell sx={{ fontSize: 13, letterSpacing: 2, color: C.primary, fontWeight: 600 }}>
        {r.zodiacs}
        {r.dbStatus === 'diff' && <Tooltip title={`库内已有：${r.dbContent}`}><span style={{ color: C.bad, letterSpacing: 0, fontSize: 11 }}>（不同）</span></Tooltip>}
      </TableCell>
      <TableCell sx={{ fontSize: 12.5, letterSpacing: 1, color: C.muted }}>{r.killed}</TableCell>
      <TableCell sx={{ fontSize: 12.5 }}>
        {r.drawDate ?? <Tooltip title="开奖数据未入库，保存后进挂起区，等开奖同步后自动落库"><span style={{ color: C.warn }}>挂起</span></Tooltip>}
      </TableCell>
      <TableCell>
        <Chip size="small" sx={{ height: 19, fontSize: 11, bgcolor: '#eef1f5', color: meta.c }} label={meta.t} />
      </TableCell>
      <TableCell sx={{ fontSize: 11.5, color: C.muted, whiteSpace: 'nowrap' }}>{String(r.publishedAt).slice(5, 16)}</TableCell>
      <TableCell sx={{ whiteSpace: 'nowrap' }}>
        {r.urlTarget && (
          <Link href={r.urlTarget} target="_blank" rel="noreferrer" sx={{ fontSize: 11.5, mr: 1 }}>原帖</Link>
        )}
        {canRun && (
          <Button size="small" sx={{ fontSize: 11.5, p: '2px 10px', minWidth: 0, textTransform: 'none' }}
            disabled={saving} onClick={() => onSave(r.key)}>保存</Button>
        )}
      </TableCell>
    </TableRow>
  );
});

async function post(url: string, body?: unknown, signal?: AbortSignal) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}), signal });
  const d = await r.json().catch(() => ({ error: '响应不是 JSON' }));
  return { ok: r.ok, status: r.status, d };
}
async function putJson(url: string, body: unknown) {
  const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { ok: r.ok, d: await r.json().catch(() => ({})) };
}

export default function AutoFetchPage() {
  const { permissions } = useAuth();
  const TABS = [
    { key: 'monitor', label: '采集监控', perm: 'system.autofetch.monitor' },
    { key: 'sources', label: '数据源', perm: 'system.autofetch.sources' },
    { key: 'run', label: '手动采集', perm: 'system.autofetch.run' },
    { key: 'pending', label: '挂起区', perm: 'system.autofetch.pending' },
    { key: 'logs', label: '任务日志', perm: 'system.autofetch.logs' },
  ] as const;
  const allowed = TABS.filter((t) => permissions.includes(t.perm));
  const [tab, setTab] = useState<string>(allowed[0]?.key ?? 'sources');
  const activeTab = allowed.some((t) => t.key === tab) ? tab : (allowed[0]?.key ?? 'sources');
  if (!allowed.length) {
    return <Alert severity="warning">没有「自动采集」的任何页面权限，请联系超管在「权限配置 → 系统授权」中开通。</Alert>;
  }
  return (
    <div className="ins-page sys-ins-page af-mode">
      <div className="ins-head">
        <div>
          <Typography component="h1" className="ins-title">自动采集 <span>接口获取 · 确认入库</span></Typography>
          <Typography className="ins-sub">【数据源来自平台信息 · 拉取 → 确认 → 保存 · 挂起待开奖自动落库】</Typography>
        </div>
      </div>
      <div className="ins-tabs">
        <Tabs value={activeTab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto"
          sx={{
            minHeight: 32, '& .MuiTabs-indicator': { height: 3, bgcolor: '#4f7fc0' },
            '& .MuiTab-root': { minHeight: 32, minWidth: 0, py: 0, px: 2, fontSize: 13, fontWeight: 400, color: '#5f6b7a', bgcolor: '#f3f5f8', borderRadius: '7px 7px 0 0', mr: 0.5, textTransform: 'none' },
            '& .MuiTab-root.Mui-selected': { color: '#fff', fontWeight: 600, bgcolor: '#4f7fc0' },
          }}>
          {allowed.map((t) => <Tab key={t.key} value={t.key} label={t.label} />)}
        </Tabs>
      </div>
      <div className="ins-main">
        {activeTab === 'monitor' && <MonitorTab canSchedule={permissions.includes('system.autofetch.monitor.schedule')} canRun={permissions.includes('system.autofetch.monitor.run')} />}
        {activeTab === 'sources' && <SourcesTab perms={permissions} canPlatformEdit={permissions.includes('config.platforms.info') || permissions.includes('system.autofetch.sources.edit')} />}
        {activeTab === 'run' && <RunTab canRun />}
        {activeTab === 'pending' && <PendingTab canOperate={permissions.includes('system.autofetch.pending.operate')} />}
        {activeTab === 'logs' && <LogsTab canCleanup={permissions.includes('system.autofetch.logs.cleanup')} />}
      </div>
    </div>
  );
}

/* ============================== Tab1 数据源（来自平台信息） ============================== */
function SourcesTab({ perms, canPlatformEdit }: { perms: string[]; canPlatformEdit: boolean }) {
  const hasPerm = (code: string) => perms.includes(code);
  const canApi = hasPerm('system.autofetch.sources.api');
  const canEdit = hasPerm('system.autofetch.sources.edit');
  const canBatchOn = hasPerm('system.autofetch.sources.batchOn');
  const canBatchOff = hasPerm('system.autofetch.sources.batchOff');
  const canTag = hasPerm('system.autofetch.sources.tag');
  const canTest = hasPerm('system.autofetch.sources.test');
  const canTestBatch = hasPerm('system.autofetch.sources.testBatch');
  const canSelect = canBatchOn || canBatchOff;
  const [nonce, setNonce] = useState(0);
  const { data, loading, error } = useApi<{ channels: Channel[] }>(`/api/system/autofetch/sources?r=${nonce}`);
  const [plat, setPlat] = useState<string[]>([]);
  const [enabledFilter, setEnabledFilter] = useState<'all' | 'on' | 'off'>('all');
  const [platStatusFilter, setPlatStatusFilter] = useState<'all' | 'on' | 'off'>('all');
  const [type, setType] = useState<string[]>([]);
  const [sheet, setSheet] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Channel | null>(null);
  const [notice, setNotice] = useState<{ msg: string; kind: 'success' | 'error' } | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [batching, setBatching] = useState(false);
  const [tagging, setTagging] = useState(false);
  // 数据源列表分页：400+ 行 × MUI 控件一次性渲染会明显卡顿，按页渲染（筛选/重新拉取后回到第 1 页）
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(100);
  const [test, setTest] = useState<{ name: string; loading: boolean; rows?: ReviewRow[]; errors?: { channelName: string; error: string }[]; error?: string } | null>(null);
  const [batchTesting, setBatchTesting] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0 });
  const [batchResults, setBatchResults] = useState<{ name: string; type: string; status: '成功' | '无数据' | '失败' | '跳过'; rows: number; error: string }[] | null>(null);

  const batchToggle = async (enabled: boolean) => {
    const ids = selectedIds.filter((id) => channels.some((c) => c.id === id && c.platStatus === 1));
    if (!ids.length) { setNotice({ msg: '请先勾选启用平台下的栏目', kind: 'error' }); return; }
    if (!confirm(`确认对勾选的 ${ids.length} 个栏目${enabled ? '开启' : '关闭'}接口获取？（直接改库，即时生效）`)) return;
    setBatching(true);
    const r = await post('/api/system/autofetch/sources/batch', { ids, enabled });
    setBatching(false);
    if (!r.ok) { setNotice({ msg: r.d?.error ?? '批量操作失败', kind: 'error' }); return; }
    setSelectedIds([]);
    setNotice({ msg: `批量${enabled ? '开启' : '关闭'}：成功 ${r.d.success} · 失败 ${(r.d.failed ?? []).length}`, kind: (r.d.failed ?? []).length ? 'error' : 'success' });
    setNonce(Date.now());
  };

  const doTag = async () => {
    if (!confirm('将对全部栏目真实抓取+解析并写入「标签」（约 1-2 分钟，只改标签列），确认？')) return;
    setTagging(true);
    const r = await post('/api/system/autofetch/sources/tag', {});
    setTagging(false);
    if (!r.ok) { setNotice({ msg: r.d?.error ?? '打标失败', kind: 'error' }); return; }
    const summary = Object.entries(r.d?.counts ?? {}).map(([k, v]) => `${k} ${v}`).join('、');
    setNotice({ msg: `打标完成：${r.d?.total ?? 0} 个栏目 → ${summary}`, kind: 'success' });
    setNonce(Date.now());
  };

  const doTest = async (c: Channel) => {
    setTest({ name: `${c.platName} / ${c.channelName}`, loading: true });
    const r = await post('/api/system/autofetch/test', { platformId: c.id });
    if (!r.ok) { setTest({ name: `${c.platName} / ${c.channelName}`, loading: false, error: r.d?.error ?? `HTTP ${r.status}` }); return; }
    setTest({ name: `${c.platName} / ${c.channelName}`, loading: false, rows: r.d.rows ?? [], errors: r.d.errors ?? [] });
  };

  // 试采筛选结果：按当前筛选后的全部栏目逐个试采（只拉取解析，不写预测数据）
  const doTestPage = async () => {
    if (batchTesting || !shown.length) return;
    if (!confirm(`对当前筛选结果中的 ${shown.length} 个栏目逐个试采？
只拉取并解析最新 1 期，不写入预测记录。`)) return;
    const list = [...shown];
    const out: { name: string; type: string; status: '成功' | '无数据' | '失败' | '跳过'; rows: number; error: string; order: number }[] = [];
    setBatchTesting(true);
    setBatchProgress({ done: 0, total: list.length });
    let cursor = 0;
    let done = 0;
    const runOne = async (c: Channel, order: number) => {
      const name = `${c.platName} / ${c.channelName}`;
      if (!c.apiEnabled) { out.push({ name, type: c.predictType, status: '跳过', rows: 0, error: '接口获取未开启', order }); return; }
      if (!c.typeSupported) { out.push({ name, type: c.predictType, status: '跳过', rows: 0, error: '类型暂不支持解析', order }); return; }
      if ((c.urlKind === 'forum' ? !c.baseUrl : !c.effUrl)) {
        out.push({ name, type: c.predictType, status: '跳过', rows: 0, error: '没有可用采集地址', order }); return;
      }
      try {
        const r = await post('/api/system/autofetch/test', { platformId: c.id });
        if (!r.ok) { out.push({ name, type: c.predictType, status: '失败', rows: 0, error: r.d?.error ?? `HTTP ${r.status}`, order }); return; }
        const rows = Array.isArray(r.d?.rows) ? r.d.rows : [];
        const errors = Array.isArray(r.d?.errors) ? r.d.errors : [];
        out.push({
          name, type: c.predictType, rows: rows.length, order,
          status: rows.length ? '成功' : '无数据',
          error: errors.map((e: any) => e.error ?? '未知错误').join('；'),
        });
      } catch (e) {
        out.push({ name, type: c.predictType, status: '失败', rows: 0, error: e instanceof Error ? e.message : String(e), order });
      }
    };
    const worker = async () => {
      while (cursor < list.length) {
        const idx = cursor++;
        await runOne(list[idx], idx);
        done++;
        setBatchProgress({ done, total: list.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, list.length) }, worker));
    out.sort((a, b) => a.order - b.order);
    setBatchResults(out.map(({ order, ...x }) => x));
    setBatchTesting(false);
    setNonce(Date.now());
    const ok = out.filter((x) => x.status === '成功').length;
    const bad = out.filter((x) => x.status === '失败').length;
    setNotice({ msg: `试采完成：成功 ${ok} · 失败 ${bad} · 跳过 ${out.length - ok - bad}`, kind: bad ? 'error' : 'success' });
  };

  const channels = data?.channels ?? [];
  const plats = useMemo(() => [...new Set(channels.map((c) => c.platName))], [channels]);
  const types = useMemo(() => [...new Set(channels.map((c) => c.predictType))], [channels]);
  const sheets = useMemo(() => [...new Set(channels.map((c) => c.sourceSheet).filter(Boolean))], [channels]);
  const shown = channels.filter((c) => {
    return (enabledFilter === 'all' ? true : enabledFilter === 'on' ? c.apiEnabled : !c.apiEnabled)
      && (platStatusFilter === 'all' ? true : platStatusFilter === 'on' ? c.platStatus === 1 : c.platStatus !== 1)
      && (!plat.length || plat.includes(c.platName))
      && (!type.length || type.includes(c.predictType))
      && (!sheet.length || sheet.includes(c.sourceSheet))
      && (!tags.length || (tags.includes('未打标') && !c.fetchTag) || (!!c.fetchTag && tags.includes(c.fetchTag)))
      && (!q.trim() || c.channelName.toLowerCase().includes(q.trim().toLowerCase()) || c.platName.toLowerCase().includes(q.trim().toLowerCase()));
  });
  useEffect(() => { setPage(0); setSelectedIds([]); }, [enabledFilter, platStatusFilter, plat, type, sheet, tags, q, data]);
  const totalPages = Math.max(1, Math.ceil(shown.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pagedShown = shown.slice(safePage * pageSize, (safePage + 1) * pageSize);
  // 勾选范围：当前筛选结果中平台仍启用的栏目（含分页），停用平台不可操作接口获取
  const selectableShown = shown.filter((c) => c.platStatus === 1);
  const selectedSet = new Set(selectedIds);
  const allShownSelected = selectableShown.length > 0 && selectableShown.every((c) => selectedSet.has(c.id));
  const someShownSelected = selectableShown.some((c) => selectedSet.has(c.id));
  const toggleSelectAll = (checked: boolean) => {
    const ids = new Set(selectableShown.map((c) => c.id));
    setSelectedIds((prev) => checked ? [...new Set([...prev, ...ids])] : prev.filter((id) => !ids.has(id)));
  };

  const toggle = async (c: Channel, on: boolean) => {
    const r = await putJson(`/api/system/autofetch/sources/${c.id}`, { apiEnabled: on });
    if (!r.ok) { setNotice({ msg: r.d?.error ?? '操作失败', kind: 'error' }); return; }
    setNonce(Date.now());
  };

  return (
    <Box className="ins-card">
      <div className="ins-card-head">
        <h2>数据源
          <Tooltip title={
            <span style={{ fontSize: 12, lineHeight: 1.7 }}>
              数据源来自「配置管理 → 平台信息」。当前支持两类采集（开启开关时按网址格式自动判定）：<br />
              ① <b>论坛接口</b>（17图库）：https://站点/#/users/用户ID/forums/帖子ID —— JSON 接口，一帖一期；<br />
              ② <b>topic 页</b>（123开奖 等）：https://站点/topic/数字.html —— 正文脚本 base64 编码，一页含全部历史期；<br />
              其它平台网址格式各异，需逐个调试新增方式；格式不符时点「编辑」改「完整网页地址」。<br />
              「栏目名匹配」用于同一用户发多个栏目的场景（如 体贴石膏 同时发「四肖中特」和「闪闪四肖」）。
            </span>
          }>
            <InfoOutlined sx={{ fontSize: 15, color: '#4f7fc0', cursor: 'help', ml: 0.5, verticalAlign: 'middle' }} />
          </Tooltip>
        </h2>
        <span className="ins-muted">已选 {selectedIds.length} · 开启 {channels.filter((c) => c.apiEnabled).length} · 支持 {channels.filter((c) => c.urlKind !== 'none' && c.typeSupported).length}/{channels.length}</span>
        <div className="ins-toolbar">
          {canBatchOn && (
            <Tooltip title="对勾选的栏目批量开启接口获取；表头复选框可全选当前筛选结果（含分页）">
              <span>
                <button className="ins-toggle" disabled={batching || !selectedIds.length} onClick={() => batchToggle(true)}
                  style={{ background: '#e8f6ec', borderColor: '#7fd0a0', color: '#1e8e4e', fontWeight: 600 }}>{batching ? '处理中…' : `批量开启${selectedIds.length ? `（${selectedIds.length}）` : ''}`}</button>
              </span>
            </Tooltip>
          )}
          {canBatchOff && (
            <Tooltip title="对勾选的栏目批量停用接口获取；表头复选框可全选当前筛选结果（含分页）">
              <span>
                <button className="ins-toggle" disabled={batching || !selectedIds.length} onClick={() => batchToggle(false)}
                  style={{ background: '#fdecea', borderColor: '#f0a9a2', color: '#b23a3a' }}>批量停用{selectedIds.length ? `（${selectedIds.length}）` : ''}</button>
              </span>
            </Tooltip>
          )}
          {canTag && (
            <Tooltip title="全量打标：不受当前筛选影响，处理数据源全部栏目（可自动获取 / 自动获取失败 / 地址待适配 / 连接失败 / 不支持采集）">
              <button className="ins-toggle" disabled={tagging} onClick={doTag}
                style={{ background: '#f1ecf9', borderColor: '#c9b6e8', color: '#6a1b9a' }}>{tagging ? '打标中…' : '全量打标'}</button>
            </Tooltip>
          )}
          {canTestBatch && (
            <Tooltip title="按当前筛选条件，对筛选后的全部栏目逐个试采（只拉取解析最新 1 期，不写库）">
              <span>
                <button className="ins-toggle" disabled={batchTesting || !shown.length} onClick={doTestPage}
                  style={{ background: '#e8f0fe', borderColor: '#8fb4ff', color: '#2f5fa8', fontWeight: 600 }}>
                  {batchTesting ? `试采中 ${batchProgress.done}/${batchProgress.total}` : '试采筛选结果'}
                </button>
              </span>
            </Tooltip>
          )}
          <button className="ins-toggle" onClick={() => { setType([]); setSheet([]); setPlat([]); setTags([]); setEnabledFilter('all'); setPlatStatusFilter('all'); setQ(''); }}
            style={{ background: '#eef3fa', borderColor: '#b9cdea', color: '#2f5fa8' }}>重置</button>
        </div>
      </div>
      <div className="ins-toolbar" style={{ marginBottom: 8 }}>
        <TextField size="small" placeholder="搜索栏目名 / 平台" value={q} onChange={(e) => setQ(e.target.value)}
          sx={{ width: 170, '& .MuiInputBase-root': { height: 30, fontSize: 12 } }} />
        <span className="ins-muted" style={{ margin: '0 2px 0 6px' }}>接口获取:</span>
        {([
          ['all', '全部'], ['on', '已开启'], ['off', '未开启'],
        ] as const).map(([k, label]) => (
          <button key={k} className={`ins-toggle ${enabledFilter === k ? 'on' : ''}`} onClick={() => setEnabledFilter(k)}>{label}</button>
        ))}
        <span className="ins-muted" style={{ margin: '0 2px 0 10px' }}>平台状态:</span>
        {([
          ['all', '全部'], ['on', '启用'], ['off', '停用'],
        ] as const).map(([k, label]) => (
          <button key={k} className={`ins-toggle ${platStatusFilter === k ? 'on' : ''}`} onClick={() => setPlatStatusFilter(k)}>{label}</button>
        ))}
        <Select multiple size="small" displayEmpty value={type} onChange={(e) => setType(e.target.value as string[])}
          renderValue={(sel) => sel.length ? sel.join('、') : '全部类型'}
          sx={{ minWidth: 110, maxWidth: 200, height: 30, fontSize: 12, '& .MuiSelect-select': { py: '4px', fontSize: 12 } }}>
          {types.map((t) => <MenuItem key={t} value={t} sx={{ fontSize: 12.5 }}><Checkbox size="small" checked={type.includes(t)} sx={{ py: 0, mr: 0.5 }} />{t}</MenuItem>)}
        </Select>
        <Select multiple size="small" displayEmpty value={sheet} onChange={(e) => setSheet(e.target.value as string[])}
          renderValue={(sel) => sel.length ? sel.join('、') : '全部来源'}
          sx={{ minWidth: 110, maxWidth: 220, height: 30, fontSize: 12, '& .MuiSelect-select': { py: '4px', fontSize: 12 } }}>
          {sheets.map((s) => <MenuItem key={s} value={s} sx={{ fontSize: 12.5 }}><Checkbox size="small" checked={sheet.includes(s)} sx={{ py: 0, mr: 0.5 }} />{s}</MenuItem>)}
        </Select>
        <Select multiple size="small" displayEmpty value={plat} onChange={(e) => setPlat(e.target.value as string[])}
          renderValue={(sel) => sel.length ? sel.join('、') : '全部平台'}
          sx={{ minWidth: 110, maxWidth: 220, height: 30, fontSize: 12, '& .MuiSelect-select': { py: '4px', fontSize: 12 } }}>
          {plats.map((p) => <MenuItem key={p} value={p} sx={{ fontSize: 12.5 }}><Checkbox size="small" checked={plat.includes(p)} sx={{ py: 0, mr: 0.5 }} />{p}</MenuItem>)}
        </Select>
        <Select multiple size="small" displayEmpty value={tags} onChange={(e) => setTags(e.target.value as string[])}
          renderValue={(sel) => sel.length ? sel.join('、') : '全部标签'}
          sx={{ minWidth: 110, maxWidth: 240, height: 30, fontSize: 12, '& .MuiSelect-select': { py: '4px', fontSize: 12 } }}>
          {[...TAG_OPTIONS, '未打标'].map((t) => (
            <MenuItem key={t} value={t} sx={{ fontSize: 12.5 }}>
              <Checkbox size="small" checked={tags.includes(t)} sx={{ py: 0, mr: 0.5 }} />
              <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: TAG_BG[t] ?? '#cfd6dd', border: `1px solid ${TAG_BD[t] ?? '#cfd6dd'}`, marginRight: 6 }} />
              {t}
            </MenuItem>
          ))}
        </Select>
        <Tooltip title="按当前筛选条件重新加载数据源">
          <button className="ins-toggle" onClick={() => setNonce(Date.now())}>刷新</button>
        </Tooltip>
      </div>
      {notice && (
        <Alert severity={notice.kind} sx={{ mb: 1, py: 0, minHeight: 30, alignItems: 'center', '& .MuiAlert-message': { py: 0.4, fontSize: 12 } }}
          onClose={() => setNotice(null)}>{notice.msg}</Alert>
      )}
      {loading && <CircularProgress size={22} />}
      {error && <Alert severity="error">{error}</Alert>}

      {!!shown.length && (
        <TableContainer className="ins-table-wrap af-fill">
          <Table stickyHeader size="small" sx={{ minWidth: 1050 }}>
            <TableHead>
              <TableRow>
                {canSelect && (
                  <TableCell padding="checkbox" sx={{ bgcolor: '#f8f9fb' }}>
                    <Tooltip title="全选当前筛选结果中平台启用的栏目（含分页）">
                      <span>
                        <Checkbox size="small" checked={allShownSelected}
                          indeterminate={someShownSelected && !allShownSelected}
                          disabled={!selectableShown.length}
                          onChange={(e) => toggleSelectAll(e.target.checked)} />
                      </span>
                    </Tooltip>
                  </TableCell>
                )}
                {['接口获取', '平台', '栏目', '平台状态', '类型', '解析方式', '标签', '来源sheet', '网址地址', '拉取条数', '上次拉取', '最近结果', '操作'].map((h) => (
                  <TableCell key={h} sx={{ fontSize: 12.5, fontWeight: 700, bgcolor: '#f8f9fb', whiteSpace: 'nowrap', textAlign: h === '网址地址' ? 'right' : undefined }}>{h}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {pagedShown.map((c) => {
                return (
                  <TableRow key={c.id} hover>
                    {canSelect && (
                      <TableCell padding="checkbox">
                        <Tooltip title={c.platStatus === 1 ? '勾选后可批量开启/停用' : '平台已停用，无法操作接口获取'}>
                          <span>
                            <Checkbox size="small" disabled={c.platStatus !== 1}
                              checked={selectedSet.has(c.id)}
                              onChange={(e) => setSelectedIds((prev) => e.target.checked ? [...new Set([...prev, c.id])] : prev.filter((id) => id !== c.id))} />
                          </span>
                        </Tooltip>
                      </TableCell>
                    )}
                    <TableCell padding="checkbox">
                      <Tooltip title={`${c.apiMethod === 'topic_html' ? 'topic 页采集' : c.apiMethod === 'forum_api' ? '论坛接口采集' : '网址格式待适配'}${c.apiEnabled ? '，点击关闭' : '，点击开启'}`}>
                        <span>
                          <Switch size="small" checked={c.apiEnabled} disabled={!canApi || c.platStatus !== 1}
                            onChange={(e) => toggle(c, e.target.checked)} />
                        </span>
                      </Tooltip>
                    </TableCell>
                    <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{c.platName}</TableCell>
                    <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{c.channelName}</TableCell>
                    <TableCell sx={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                      {c.platStatus === 1
                        ? <Chip size="small" label="启用" sx={{ height: 20, fontSize: 11, bgcolor: '#d9f0d5', color: '#2e6b12' }} />
                        : <Chip size="small" label="停用" sx={{ height: 20, fontSize: 11, bgcolor: '#e9ecef', color: '#6b7788' }} />}
                    </TableCell>
                    <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{c.predictType}</TableCell>
                    <TableCell sx={{ maxWidth: 180, whiteSpace: 'nowrap' }}>
                      <Tooltip title={(c.parseModes ?? []).join(' → ')}>
                        <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {(c.parseModes ?? []).map((k) => PARSE_MODE_OPTIONS.find((x) => x.key === k)?.label ?? k).join(' → ') || '自动解析'}
                        </span>
                      </Tooltip>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {c.fetchTag ? (
                        <Chip size="small" variant="outlined" label={c.fetchTag} sx={{ fontSize: 11.5, height: 22, bgcolor: TAG_BG[c.fetchTag] ?? '#f2f4f6', color: TAG_FG[c.fetchTag] ?? '#6b7684', borderColor: TAG_BD[c.fetchTag] ?? '#cfd6dd', fontWeight: 700, letterSpacing: 0.3, '& .MuiChip-label': { px: 1 } }} />
                      ) : (
                        <Chip size="small" variant="outlined" label="未打标" sx={{ fontSize: 11, height: 22, color: '#8a94a0', borderColor: '#cfd6dd', bgcolor: '#f4f6f8' }} />
                      )}
                    </TableCell>
                    <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{c.sourceSheet}</TableCell>
                    <TableCell sx={{ width: 230, maxWidth: 230, minWidth: 70, px: 0.5, textAlign: 'right' }}>
                      {c.effUrl ? (
                        <Tooltip title={c.effUrl}>
                          <Link href={c.effUrl} target="_blank" rel="noreferrer"
                            sx={{ fontSize: 11.5, color: C.primary, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>
                            {c.effUrl}
                          </Link>
                        </Tooltip>
                      ) : <span style={{ color: C.bad, fontSize: 11.5 }}>无网址</span>}
                    </TableCell>
                    <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{c.perPage}</TableCell>
                    <TableCell sx={{ fontSize: 12, color: C.muted, whiteSpace: 'nowrap' }}>
                      {c.lastFetchAt ? String(c.lastFetchAt).slice(5, 16) : '—'}{c.lastDraw ? `（${c.lastDraw}期）` : ''}
                    </TableCell>
                    <TableCell sx={{ maxWidth: 280, minWidth: 180, fontSize: 11.5, color: c.fetchMessage?.startsWith('成功') ? '#1e8e4e' : c.fetchMessage?.startsWith('失败') || c.fetchMessage?.startsWith('无数据') ? '#b23a3a' : '#8a94a3' }}>
                      {c.fetchMessage ? (
                        <Tooltip title={c.fetchMessage}>
                          <span style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.fetchMessage}</span>
                        </Tooltip>
                      ) : '—'}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {canTest && (
                        <Tooltip title="试采：拉取该栏目最新 1 期并解析（不写库），即时验证配置">
                          <Button size="small" sx={{ fontSize: 11.5, p: '2px 8px', minWidth: 0, textTransform: 'none' }} onClick={() => doTest(c)}>试采</Button>
                        </Tooltip>
                      )}
                      {canEdit && (
                        <Tooltip title="编辑（基础信息 / 链接信息 / 展示信息 / 采集配置）">
                          <IconButton size="small" onClick={() => setEdit(c)}><Edit fontSize="small" /></IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {!!shown.length && (
        <TablePager total={shown.length} page={safePage} pageSize={pageSize} pageSizeOptions={[50, 100, 200, 500]}
          onChange={(p, s) => { setPage(p); setPageSize(s); }} />
      )}
      <EditPlatformDialog
        channelId={edit?.id ?? null}
        channelName={edit ? `${edit.platName} / ${edit.channelName}` : ''}
        canPlatformEdit={canPlatformEdit}
        onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); setNonce(Date.now()); }}
      />

      <Dialog open={!!batchResults} onClose={() => setBatchResults(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontSize: 15.5 }}>试采结果（筛选结果）</DialogTitle>
        <DialogContent dividers>
          {batchResults && (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12.5, color: '#5b6673', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <span>共 <b>{batchResults.length}</b> 个栏目</span>
                <span style={{ color: '#1e8e4e' }}>成功 {batchResults.filter((x) => x.status === '成功').length}</span>
                <span style={{ color: '#b7791f' }}>无数据 {batchResults.filter((x) => x.status === '无数据').length}</span>
                <span style={{ color: '#b23a3a' }}>失败 {batchResults.filter((x) => x.status === '失败').length}</span>
                <span style={{ color: '#6b7788' }}>跳过 {batchResults.filter((x) => x.status === '跳过').length}</span>
              </div>
              <div style={{ overflow: 'auto', maxHeight: 440, border: '1px solid #e5e9ef', borderRadius: 8 }}>
                <Table size="small" sx={{ width: '100%', minWidth: 700 }}>
                  <TableHead><TableRow>
                    {['平台 / 栏目', '类型', '结果', '解析', '说明'].map((h) => (
                      <TableCell key={h} sx={{ fontSize: 12, fontWeight: 600, bgcolor: '#f8f9fb', whiteSpace: 'nowrap' }}>{h}</TableCell>
                    ))}
                  </TableRow></TableHead>
                  <TableBody>
                    {batchResults.map((x, i) => (
                      <TableRow key={`${x.name}-${i}`} hover>
                        <TableCell sx={{ fontSize: 12 }}>{x.name}</TableCell>
                        <TableCell sx={{ fontSize: 12 }}>{x.type}</TableCell>
                        <TableCell sx={{ fontSize: 12, color: x.status === '成功' ? '#1e8e4e' : x.status === '失败' ? '#b23a3a' : x.status === '无数据' ? '#b7791f' : '#6b7788' }}>{x.status}</TableCell>
                        <TableCell sx={{ fontSize: 12 }}>{x.rows} 条</TableCell>
                        <TableCell sx={{ fontSize: 11.5, color: '#8a94a3', maxWidth: 320, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={x.error}>{x.error || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </DialogContent>
        <DialogActions><Button size="small" onClick={() => setBatchResults(null)}>关闭</Button></DialogActions>
      </Dialog>

      <Dialog open={!!test} onClose={() => setTest(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: 15.5 }}>试采结果 · {test?.name}</DialogTitle>
        <DialogContent dividers>
          {test?.loading ? <div style={{ padding: 24, textAlign: 'center' }}><CircularProgress size={24} /></div>
            : test?.error ? <Alert severity="error">{test.error}</Alert>
              : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {(test?.errors ?? []).length > 0 && <Alert severity="warning">解析失败：{(test?.errors ?? []).map((e) => e.error).join('；')}</Alert>}
                  {(test?.rows ?? []).length > 0 ? (test?.rows ?? []).map((r) => (
                    <div key={r.key} style={{ border: '1px solid #e5e9ef', borderRadius: 8, padding: '8px 10px', fontSize: 12.5 }}>
                      <div style={{ fontWeight: 600 }}>{r.drawNo}期 · {r.predictType} · {r.dbStatus === 'new' ? '新增' : r.dbStatus === 'same' ? '未变' : r.dbStatus === 'diff' ? '更新' : '挂起'}</div>
                      <div style={{ color: C.primary, letterSpacing: 1, marginTop: 2 }}>推荐：{r.zodiacs}</div>
                      <div style={{ color: C.muted }}>杀：{r.killed} · 开奖日期 {r.drawDate ?? '未入库（挂起）'}</div>
                    </div>
                  )) : !(test?.errors ?? []).length ? <Alert severity="info">未解析到可识别的期</Alert> : null}
                </div>
              )}
        </DialogContent>
        <DialogActions><Button onClick={() => setTest(null)}>关闭</Button></DialogActions>
      </Dialog>
    </Box>
  );
}

/* ---------- 编辑弹窗：布局对齐「平台信息-编辑平台信息」（基础/链接/展示/采集配置，无 AI 字段） ---------- */

const PLAT_TYPES = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '大小', '单双', '家野', '波色', '杀4肖', '杀2肖'];
const SHEETS = ['9肖-精选版', '9肖-普通版01', '9肖-普通版02', '4肖6肖7肖', '其它预测'];

const formFieldSx = {
  '& .MuiInputBase-root': { height: 32, fontSize: 13, color: '#111827', bgcolor: '#fff' },
  '& .MuiInputBase-input': { height: 32, padding: '0 8px', boxSizing: 'border-box', color: '#111827' },
  '& .MuiInputBase-multiline': { height: 'auto', padding: '4px 8px' },
  '& .MuiSelect-select': { height: '32px !important', padding: '0 28px 0 8px !important', display: 'flex', alignItems: 'center', color: '#111827' },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: '#dfe5ec' },
} as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#111827', mb: 0.75 }}>{title}</Typography>
      <div style={{ display: 'grid', gap: 8 }}>{children}</div>
    </div>
  );
}

function FormRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pf-form-row">
      <span className="pf-form-label">{label}</span>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

function EditPlatformDialog({ channelId, channelName, canPlatformEdit, onClose, onSaved }: {
  channelId: number | null;
  channelName: string;
  canPlatformEdit: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (channelId == null) { setForm(null); setErr(''); return; }
    let alive = true;
    setLoading(true); setErr('');
    fetch(`/api/system/autofetch/sources/${channelId}`, { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
        if (!alive) return;
        // null → 空串，方便表单受控。采集地址只用完整网页地址 plat_web_url（api_url 已废弃）
        const p = d.platform;
        const f: Record<string, any> = {};
        for (const k of Object.keys(p)) f[k] = p[k] ?? '';
        f.api_enabled = Number(p.api_enabled) === 1;
        f.parse_modes = normalizeParseModes(p.parse_modes);
        setForm(f);
      })
      .catch((e) => { if (alive) setErr(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [channelId]);

  const set = (k: string, v: any) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const save = async () => {
    if (!form || channelId == null) return;
    if (!String(form.plat_type || '').trim()) { setErr('请选择平台类型'); return; }
    if (!String(form.plat_name || '').trim()) { setErr('平台名称不能为空'); return; }
    if (!String(form.plat_predict_name || '').trim()) { setErr('栏目名称不能为空'); return; }
    setSaving(true); setErr('');
    try {
      // ① 平台基础/链接/展示字段 → 复用「平台信息」保存接口（含名称联动历史记录）
      if (canPlatformEdit) {
        const r1 = await fetch(`/api/config/platforms/${channelId}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            plat_type: form.plat_type, source_sheet: form.source_sheet,
            plat_name: form.plat_name, plat_predict_name: form.plat_predict_name,
            plat_status: Number(form.plat_status ?? 1), plat_sort_no: form.plat_sort_no === '' || form.plat_sort_no == null ? null : Number(form.plat_sort_no),
            plat_url_name: form.plat_url_name, plat_url_display: form.plat_url_display, plat_web_url: form.plat_web_url,
            plat_remark: form.plat_remark, plat_reminder: form.plat_reminder,
            plat_hist_max_hit: form.plat_hist_max_hit, plat_hist_max_miss: form.plat_hist_max_miss,
            personal_remark: form.personal_remark,
          }),
        });
        const d1 = await r1.json().catch(() => ({}));
        if (!r1.ok) throw new Error(d1?.error || '平台信息保存失败');
      }
      // ② 采集配置（api_*）→ 自动采集的接口；采集地址统一用 plat_web_url（api_url 已废弃）
      const r2 = await fetch(`/api/system/autofetch/sources/${channelId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentLabel: form.api_content_label ?? '',
          perPage: Number(form.api_per_page ?? 30),
          fetchTag: form.fetch_tag ?? '',
          parseModes: form.parse_modes ?? ['auto'],
        }),
      });
      const d2 = await r2.json().catch(() => ({}));
      if (!r2.ok) throw new Error(d2?.error || '采集配置保存失败');
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const effUrl = String(form?.plat_web_url ?? '');
  const urlKind = effUrl.match(/^https?:\/\/[^/]+\/?#\/users\/\d+\/forums\//) ? 'forum'
    : effUrl.match(/^https?:\/\/[^/]+\/topic\/\d+\.html$/) ? 'topic' : null;
  const urlOk = urlKind !== null;

  return (
    <Dialog open={channelId != null} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: 16, fontWeight: 600, color: '#111827' }}>
        编辑平台信息{channelName ? ` · ${channelName}` : ''}
      </DialogTitle>
      <DialogContent dividers>
        {loading ? <div style={{ padding: 24, textAlign: 'center' }}><CircularProgress size={26} /></div>
          : err && !form ? <Alert severity="error">{err}</Alert>
            : form ? (
              <div style={{ display: 'grid', gap: 14 }}>
                <Section title="基础信息">
                  <FormRow label="平台类型">
                    <TextField select size="small" fullWidth value={form.plat_type ?? ''} onChange={(e) => set('plat_type', e.target.value)} sx={formFieldSx}>
                      {PLAT_TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                    </TextField>
                  </FormRow>
                  <FormRow label="来源 sheet">
                    <TextField select size="small" fullWidth value={form.source_sheet ?? ''} onChange={(e) => set('source_sheet', e.target.value)} sx={formFieldSx}>
                      <MenuItem value="">（未设置）</MenuItem>
                      {SHEETS.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
                    </TextField>
                  </FormRow>
                  <FormRow label="平台名称">
                    <TextField size="small" fullWidth value={form.plat_name ?? ''} onChange={(e) => set('plat_name', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="栏目名称">
                    <TextField size="small" fullWidth value={form.plat_predict_name ?? ''} onChange={(e) => set('plat_predict_name', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="状态">
                    <TextField select size="small" fullWidth value={String(form.plat_status ?? 1)} onChange={(e) => { const v = Number(e.target.value); set('plat_status', v); if (v === 0) set('api_enabled', false); }} sx={formFieldSx}>
                      <MenuItem value="1">启用</MenuItem>
                      <MenuItem value="0">停用</MenuItem>
                    </TextField>
                  </FormRow>
                  <FormRow label="排序号">
                    <TextField size="small" fullWidth type="number" value={form.plat_sort_no ?? ''} onChange={(e) => set('plat_sort_no', e.target.value)}
                      slotProps={{ htmlInput: { min: 0, max: 65535, step: 1 } }} sx={formFieldSx} />
                  </FormRow>
                </Section>

                <Section title="链接信息">
                  <FormRow label="栏目原始路径">
                    <TextField size="small" fullWidth value={form.plat_url_name ?? ''} onChange={(e) => set('plat_url_name', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="展示网址">
                    <TextField size="small" fullWidth value={form.plat_url_display ?? ''} onChange={(e) => set('plat_url_display', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="完整网页地址">
                    <TextField size="small" fullWidth value={form.plat_web_url ?? ''} onChange={(e) => set('plat_web_url', e.target.value)} placeholder="https://站点/#/users/用户ID/forums/帖子ID"
                      helperText={`接口获取即用此地址。${urlOk ? (urlKind === 'forum' ? '论坛接口格式 ✓（17图库方式）' : 'topic 页格式 ✓（123开奖方式）') : '格式待适配（可先开启，后续逐步支持）'}`}
                      sx={formFieldSx} />
                  </FormRow>
                </Section>

                <Section title="展示信息">
                  <FormRow label="备注">
                    <TextField size="small" fullWidth value={form.plat_remark ?? ''} onChange={(e) => set('plat_remark', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="提醒">
                    <TextField size="small" fullWidth value={form.plat_reminder ?? ''} onChange={(e) => set('plat_reminder', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="历史连中">
                    <TextField size="small" fullWidth value={form.plat_hist_max_hit ?? ''} onChange={(e) => set('plat_hist_max_hit', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="历史连断">
                    <TextField size="small" fullWidth value={form.plat_hist_max_miss ?? ''} onChange={(e) => set('plat_hist_max_miss', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="个人备注">
                    <TextField size="small" fullWidth value={form.personal_remark ?? ''} onChange={(e) => set('personal_remark', e.target.value)} sx={formFieldSx} />
                  </FormRow>
                </Section>

                <Section title="采集配置">
                  <FormRow label="栏目名匹配">
                    <TextField size="small" fullWidth value={form.api_content_label ?? ''} onChange={(e) => set('api_content_label', e.target.value)}
                      placeholder="如：四肖中特（可空，多栏目用户防采错）" sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="单次拉取条数">
                    <TextField size="small" fullWidth type="number" value={form.api_per_page ?? 30} onChange={(e) => set('api_per_page', Number(e.target.value))}
                      slotProps={{ htmlInput: { min: 5, max: 5000 } }} sx={formFieldSx} />
                  </FormRow>
                  <FormRow label="解析方案">
                    <Select multiple size="small" fullWidth displayEmpty
                      value={Array.isArray(form.parse_modes) ? form.parse_modes : normalizeParseModes(form.parse_modes)}
                      onChange={(e) => set('parse_modes', e.target.value as string[])}
                      renderValue={(sel) => {
                        const keys = sel as string[];
                        if (!keys.length) return '自动解析';
                        return keys.map((k) => PARSE_MODE_OPTIONS.find((x) => x.key === k)?.label ?? k).join(' → ');
                      }}
                      sx={{ fontSize: 12, minHeight: 32, '& .MuiSelect-select': { py: '6px', fontSize: 12 } }}>
                      {PARSE_MODE_OPTIONS.map((m) => (
                        <MenuItem key={m.key} value={m.key} sx={{ fontSize: 12.5 }}>
                          <Checkbox size="small" checked={(form.parse_modes ?? []).includes(m.key)} sx={{ py: 0, mr: 0.5 }} />
                          <span>{m.label}</span>
                          <span style={{ marginLeft: 6, color: '#8a94a3', fontSize: 11 }}>{m.key}</span>
                        </MenuItem>
                      ))}
                    </Select>
                    <div style={{ fontSize: 11, color: '#8a94a3', marginTop: 3 }}>按选择顺序尝试；`skip` 表示不采集。默认自动解析。</div>
                  </FormRow>
                  <FormRow label="标签">
                    <Select size="small" fullWidth displayEmpty value={form.fetch_tag ?? ''} onChange={(e) => set('fetch_tag', e.target.value)}
                      sx={{ fontSize: 12, height: 32, '& .MuiSelect-select': { py: '6px', fontSize: 12 } }}>
                      <MenuItem value="" sx={{ fontSize: 12.5 }}>未打标</MenuItem>
                      {TAG_OPTIONS.map((t) => <MenuItem key={t} value={t} sx={{ fontSize: 12.5 }}>{t}</MenuItem>)}
                    </Select>
                  </FormRow>
                  <FormRow label="接口获取开关">
                    <Switch size="small" checked={!!form.api_enabled}
                      onChange={async (e) => {
                        // 开关即时生效（单独调接口），失败回显错误
                        const r = await fetch(`/api/system/autofetch/sources/${channelId}`, {
                          method: 'PUT', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ apiEnabled: e.target.checked }),
                        });
                        const d = await r.json().catch(() => ({}));
                        if (!r.ok) { setErr(d?.error || '开关操作失败'); return; }
                        set('api_enabled', e.target.checked);
                        setErr('');
                      }} />
                    <Typography component="span" sx={{ fontSize: 12, color: C.muted, ml: 1 }}>
                      开启按网址格式自动判定采集方式（论坛 / topic 页）；其它格式待逐步适配
                    </Typography>
                  </FormRow>
                </Section>

                {err && <Alert severity="error">{err}</Alert>}
                {!canPlatformEdit && <Alert severity="info">你没有「平台信息」编辑权限，仅保存采集配置。</Alert>}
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
  );
}

/* ============================== Tab2 手动采集（拉取 → 确认 → 保存） ============================== */
function RunTab({ canRun }: { canRun: boolean }) {
  const today = localToday();
  const nav = useApi<any>(`/api/system/autofetch/daynav`);
  const channels = useApi<{ channels: Channel[] }>(`/api/system/autofetch/sources`);
  const [date, setDate] = useState(today);
  const [openYm, setOpenYm] = useState<string | null>(today.slice(0, 7));
  const [plat, setPlat] = useState('');          // 默认全部启用栏目
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  // 结果表分页（几百~几千行时避免一次性渲染卡顿；全选/保存仍作用于全部行）
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(100);
  const [fetching, setFetching] = useState(false);
  // 仅补未获取：按本次日期区间跳过已有预测数据的平台（平台信息 id 维度）
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [preparingCoverage, setPreparingCoverage] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; name: string; rows: number; errors: number } | null>(null);
  // 终止采集：只停止后续栏目并中断当前请求，已解析的行保留（不回滚）
  const cancelRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const [holding, setHolding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fetchInfo, setFetchInfo] = useState<string>('');
  const [errors, setErrors] = useState<{ channelName: string; error: string }[]>([]);
  const [snack, setSnack] = useState<{ msg: string; kind: 'success' | 'warning' | 'error' } | null>(null);
  const [saveResult, setSaveResult] = useState<any>(null);
  // 已入库数据刷新信号（点击当前日期 / 切日期后强制重新拉取）
  const [storedNonce, setStoredNonce] = useState(0);
  // 未拉取时展示所选日期已入库的历史数据
  const stored = useApi<{ date: string; issue: string | null; rows: any[] }>(!fetching && rows.length === 0 ? `/api/system/autofetch/daydata?date=${date}&r=${storedNonce}` : null);

  const enabledChannels = (channels.data?.channels ?? []).filter((c) => c.platStatus === 1 && c.apiEnabled && c.typeSupported && (c.urlKind === 'forum' ? !!c.baseUrl : !!c.effUrl));
  const plats = useMemo(() => [...new Set(enabledChannels.map((c) => c.platName))], [enabledChannels]);
  const targetChannels = enabledChannels.filter((c) => !plat || c.platName === plat);
  // 右侧列表统计行：按数据源全部栏目统计「已获取/总数」 + 尚未录入栏目数
  const statSource: { type: string; pid: number }[] = rows.length
    ? rows.map((r) => ({ type: r.predictType, pid: r.platformId }))
    : (stored.data?.rows ?? []).map((r: any) => ({ type: String(r.predict_type ?? ''), pid: Number(r.platform_id) }));
  // 统计按「数据源全部栏目」算，而不是按已解析条数；这样 0 条的类型也能显示 0/N，总数与数据源 Tab 对齐
  const allChannels = channels.data?.channels ?? [];
  const statChannels = allChannels.filter((c) => c.platStatus === 1 && (!plat || c.platName === plat));
  const enteredPids = new Set(statSource.map((x) => x.pid).filter((n) => Number.isFinite(n) && n > 0));
  const typeStats = (() => {
    const m = new Map<string, { got: number; total: number }>();
    for (const c of statChannels) {
      const t = c.predictType;
      if (!t) continue;
      const cur = m.get(t) ?? { got: 0, total: 0 };
      cur.total++;
      if (enteredPids.has(c.id)) cur.got++;
      m.set(t, cur);
    }
    const known = TYPE_ORDER.filter((t) => m.has(t)).map((t) => ({ type: t, ...m.get(t)! }));
    const extra = [...m.keys()].filter((t) => !TYPE_ORDER.includes(t)).map((t) => ({ type: t, ...m.get(t)! }));
    return [...known, ...extra];
  })();
  const unenteredCount = statChannels.filter((c) => !enteredPids.has(c.id)).length;

  // 逐栏目拉取：每完成一个栏目就追加到结果表并更新进度；整批结束后写一条任务日志
  const fetchSequential = async (
    list: Channel[],
    range: { onlyDraw?: number; maxDraws?: number; dateFrom?: string; dateTo?: string },
    label: string,
    opts?: { reset?: boolean; replaceNames?: Set<string> },
  ) => {
    if (!canRun || fetching || !list.length) return null;
    const reset = opts?.reset !== false;
    const replaceNames = opts?.replaceNames;
    setFetching(true);
    setSaveResult(null);
    setErrors([]);
    setPage(0);
    cancelRef.current = false;
    abortRef.current = new AbortController();
    setProgress({ done: 0, total: list.length, name: '', rows: 0, errors: 0 });
    if (reset) { setRows([]); setChecked(new Set()); }
    else if (replaceNames) {
      const removeKeys = new Set(rows.filter((r) => replaceNames.has(r.channelName)).map((r) => r.key));
      setRows((prev) => prev.filter((r) => !replaceNames.has(r.channelName)));
      setChecked((prev) => { const x = new Set(prev); removeKeys.forEach((k) => x.delete(k)); return x; });
    }

    const allRows: ReviewRow[] = [];
    const allErrors: { channelName: string; error: string }[] = [];
    const detail: { platformId: number; platformName: string; channelName: string; parsed: number; error: string }[] = [];
    let done = 0;
    for (const c of list) {
      if (cancelRef.current) break;
      setProgress({ done, total: list.length, name: `${c.platName} / ${c.channelName}`, rows: allRows.length, errors: allErrors.length });
      let nr: ReviewRow[] = [];
      let err = '';
      try {
        const r = await post('/api/system/autofetch/fetch', { platformIds: [c.id], ...range, log: false }, abortRef.current?.signal);
        if (!r.ok) {
          err = r.d?.error ?? `HTTP ${r.status}`;
        } else {
          nr = Array.isArray(r.d?.rows) ? r.d.rows : [];
          const es = Array.isArray(r.d?.errors) ? r.d.errors : [];
          if (es.length) err = es.map((x: any) => x.error ?? '未知错误').join('；');
        }
      } catch (e) {
        // 用户终止时中断当前请求：不记为失败，直接结束整批
        if (cancelRef.current) break;
        err = e instanceof Error ? e.message : String(e);
      }
      if (err) allErrors.push({ channelName: c.channelName, error: err });
      detail.push({ platformId: c.id, platformName: c.platName, channelName: c.channelName, parsed: nr.length, error: err });
      if (nr.length) {
        allRows.push(...nr);
        setRows((prev) => [...prev, ...nr]);
        setChecked((prev) => {
          const x = new Set(prev);
          nr.forEach((row) => { if (row.dbStatus !== 'same') x.add(row.key); });
          return x;
        });
      }
      done++;
      setProgress({ done, total: list.length, name: `${c.platName} / ${c.channelName}`, rows: allRows.length, errors: allErrors.length });
      if (cancelRef.current) break;
    }

    const terminated = cancelRef.current;
    abortRef.current = null;
    setFetching(false);
    setProgress(null);
    setErrors(allErrors);
    setFetchInfo(`${label}${terminated ? '（已终止）' : ''}：已完成 ${done}/${list.length} 个栏目，解析 ${allRows.length} 条，失败 ${allErrors.length} 个栏目`);
    if (terminated) {
      setSnack({ msg: `已终止采集：保留已解析 ${allRows.length} 条（不回滚）`, kind: 'warning' });
    }
    try {
      if (done > 0) {
        const lr = await post('/api/system/autofetch/fetch-log', {
          label: `${label}${terminated ? '（已终止）' : ''}`, channels: done, rows: allRows.length, errors: allErrors, byChannel: detail,
        });
        if (!lr.ok) setSnack({ msg: `采集完成，但任务日志写入失败：${lr.d?.error ?? `HTTP ${lr.status}`}`, kind: 'warning' });
      }
    } catch (e) {
      setSnack({ msg: `采集完成，但任务日志写入失败：${e instanceof Error ? e.message : String(e)}`, kind: 'warning' });
    }
    return { rows: allRows.length, errors: allErrors.length };
  };

  const doFetch = async (range: { onlyDraw?: number; maxDraws?: number; dateFrom?: string; dateTo?: string }, label: string) => {
    if (fetching || preparingCoverage) return;
    let list = targetChannels;
    let suffix = '';
    if (onlyMissing && range.dateFrom) {
      const from = range.dateFrom;
      const to = range.dateTo ?? from;
      setPreparingCoverage(true);
      try {
        const r = await fetch(`/api/system/autofetch/coverage?dateFrom=${encodeURIComponent(from)}&dateTo=${encodeURIComponent(to)}`);
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { setSnack({ msg: d?.error ?? '读取已获取数据失败', kind: 'error' }); return; }
        const covered = new Set<number>((Array.isArray(d.covered) ? d.covered : []).map(Number));
        list = targetChannels.filter((c) => !covered.has(c.id));
        suffix = ' · 仅补未获取';
      } catch (e) {
        setSnack({ msg: `读取已获取数据失败：${e instanceof Error ? e.message : String(e)}`, kind: 'error' });
        return;
      } finally {
        setPreparingCoverage(false);
      }
      if (!list.length) {
        setSnack({ msg: `${from} ~ ${to} 所有平台都已有预测数据，无需重复采集`, kind: 'warning' });
        return;
      }
    }
    await fetchSequential(list, range, `${label}${suffix}`);
  };

  // 日期范围助手（基于左侧所选日期 date）
  const fmtD = (dt: Date) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const shiftDays = (d: string, n: number) => { const dt = new Date(`${d}T00:00:00`); dt.setDate(dt.getDate() + n); return fmtD(dt); };
  const monthStart = `${date.slice(0, 7)}-01`;
  const monthEnd = fmtD(new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0));
  const monthLabel = `${Number(date.slice(5, 7))}月`;
  const dayLabel = `${Number(date.slice(8, 10))}日`;

  const toSaveItem = (r: ReviewRow): SaveItemBody => ({
    platformId: r.platformId, platformName: r.platformName, channelName: r.channelName,
    channelUrlName: r.channelUrlName, sourceSheet: r.sourceSheet, predictType: r.predictType,
    postId: r.postId, drawYear: r.drawYear, drawNo: r.drawNo, zodiacs: r.zodiacs, killed: r.killed,
    urlDisplay: r.urlDisplay, urlTarget: r.urlTarget,
  });

  // 切换左侧日期：当前还有未处理（未保存/未勾选）的采集结果时，先确认并移入「挂起区」，再刷新右侧
  const pickDate = async (d: string) => {
    if (d === date) {
      // 再次点击当前日期 = 刷新右侧已入库数据
      if (!fetching && !rows.length) setStoredNonce((n) => n + 1);
      return;
    }
    if (fetching) { setSnack({ msg: '采集进行中，请先终止后再切换日期', kind: 'warning' }); return; }
    // 「未变」行内容与库内一致，无需挂起，切日期时直接丢弃
    const pendingRows = rows.filter((r) => r.dbStatus !== 'same');
    if (pendingRows.length) {
      if (!confirm(`当前还有 ${pendingRows.length} 条未处理数据。\n切换日期会把这些数据移入「挂起区」（已获取内容不回滚），是否继续？`)) return;
      setHolding(true);
      const r = await post('/api/system/autofetch/hold', { items: pendingRows.map(toSaveItem) });
      setHolding(false);
      if (!r.ok) { setSnack({ msg: r.d?.error ?? `移入挂起区失败（HTTP ${r.status}）`, kind: 'error' }); return; }
      setSnack({ msg: `已把 ${r.d?.held ?? pendingRows.length} 条未处理数据移入挂起区`, kind: 'success' });
    }
    // 清空本次采集结果，右侧回到「所选日期已入库数据」
    setRows([]);
    setChecked(new Set());
    setErrors([]);
    setFetchInfo('');
    setProgress(null);
    setSaveResult(null);
    setPage(0);
    setStoredNonce((n) => n + 1);
    setDate(d);
  };

  const doSave = async (keys: string[], allowEstimated = false) => {
    if (!keys.length) { setSnack({ msg: '请先勾选要保存的条目', kind: 'warning' }); return; }
    const items = rows.filter((r) => keys.includes(r.key)).map(toSaveItem);
    if (!confirm(`确认保存 ${items.length} 条到预测记录？（挂起条目会等开奖数据后自动落库）`)) return;
    setSaving(true);
    const r = await post('/api/system/autofetch/save', { items, allowEstimated });
    setSaving(false);
    if (!r.ok) { setSnack({ msg: r.d?.error ?? `保存失败（HTTP ${r.status}）`, kind: 'error' }); return; }
    setSaveResult(r.d);
    const rs = r.d.results ?? [];
    const ins = rs.filter((x: any) => x.status === 'inserted').length;
    const upd = rs.filter((x: any) => x.status === 'updated').length;
    const pend = rs.filter((x: any) => x.status === 'pending').length;
    setSnack({ msg: `保存完成：新增 ${ins} · 更新 ${upd} · 挂起 ${pend}`, kind: 'success' });
    // 已保存的移出待保存列表
    const savedKeys = new Set(rs.filter((x: any) => x.status !== 'error').map((x: any) => rows.find((r2) => r2.channelName === x.channelName && r2.drawNo === x.drawNo)?.key).filter(Boolean) as string[]);
    setRows((prev) => prev.filter((r) => !savedKeys.has(r.key)));
    setChecked(new Set());
    setPage(0); // 已保存行移出列表，回到第 1 页继续下一批
  };
  // 稳定回调：配合 RunRow memo，勾选/全选时只重渲染受影响行
  const doSaveRef = useRef(doSave);
  doSaveRef.current = doSave;
  const toggleOne = useCallback((key: string, on: boolean) => setChecked((prev) => { const x = new Set(prev); if (on) x.add(key); else x.delete(key); return x; }), []);
  const saveOne = useCallback((key: string) => { void doSaveRef.current([key]); }, []);

  const shownRows = rows;
  // 页号夹取：切到更大的每页条数/重新拉取后行数变少时，page 可能超出总页数，避免出现空白页
  const totalPages = Math.max(1, Math.ceil(shownRows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pagedRows = shownRows.slice(safePage * pageSize, (safePage + 1) * pageSize);
  // 分页工作流：勾选本页（跳过"未变"行）→ 保存本页勾选
  const pageCheckedKeys = pagedRows.filter((r) => checked.has(r.key)).map((r) => r.key);
  const selectPage = () => setChecked((prev) => { const x = new Set(prev); pagedRows.forEach((r) => { if (r.dbStatus !== 'same') x.add(r.key); }); return x; });

  const retryFailed = async () => {
    const failedNames = new Set(errors.map((e) => e.channelName));
    const list = targetChannels.filter((c) => failedNames.has(c.channelName));
    if (!list.length || fetching) return;
    const res = await fetchSequential(list, { maxDraws: 10 }, '重试失败栏目', { reset: false, replaceNames: failedNames });
    if (res) setSnack({ msg: `重试完成：解析 ${res.rows} 条，剩余失败 ${res.errors} 个`, kind: res.errors ? 'warning' : 'success' });
  };

  return (
    <Box className="ins-card af-runcard">
      {/* 顶部操作条：左平台（小药丸可换行）+ 右获取按钮（固定不被挤） */}
      <div className="af-runbar">
        <div className="af-runbar-plats">
          <span className="ins-muted" style={{ flex: 'none' }}>平台:</span>
          <button className={`ins-toggle ${plat === '' ? 'on' : ''}`} onClick={() => setPlat('')}>全部启用</button>
          {plats.map((p) => (
            <button key={p} className={`ins-toggle ${plat === p ? 'on' : ''}`} onClick={() => setPlat(p)}>{p}</button>
          ))}
        </div>
        <Tooltip title={<span style={{ whiteSpace: 'pre-line', fontSize: 12, lineHeight: 1.6 }}>
          {'保存逻辑：\n· 默认：开奖库已有该期日期才写入预测记录；没有日期则进入挂起区，等开奖后自动落库。\n· 点击「保存勾选(含未开奖)」：没有开奖日期时，按“最新开奖日期 + 期号差”推算日期，仅“今天及过去”的期直接写入预测记录（结果=待开奖）；未来日期仍留在挂起区。\n· 开奖数据到达后自动校正真实日期并结算命中。'}
        </span>}>
          <InfoOutlined sx={{ fontSize: 16, color: '#4f7fc0', cursor: 'help', flex: 'none', ml: 0.25 }} />
        </Tooltip>
        {canRun && (
          <div className="af-runbar-actions">
            <Button size="small" variant="outlined" startIcon={fetching ? <CircularProgress size={14} color="inherit" /> : <Refresh />}
              disabled={fetching || preparingCoverage || !targetChannels.length}
              onClick={() => doFetch({ dateFrom: shiftDays(date, -9), dateTo: date }, `近10天 ${shiftDays(date, -9)}~${date}`)}
              sx={{ textTransform: 'none', fontSize: 12 }}>获取近10天</Button>
            <Button size="small" variant="outlined" disabled={fetching || preparingCoverage || !targetChannels.length}
              onClick={() => doFetch({ dateFrom: shiftDays(date, -3), dateTo: shiftDays(date, -1) }, `前3天 ${shiftDays(date, -3)}~${shiftDays(date, -1)}`)}
              sx={{ textTransform: 'none', fontSize: 12 }}>获取前3天</Button>
            <Button size="small" variant="outlined" disabled={fetching || preparingCoverage || !targetChannels.length}
              onClick={() => doFetch({ dateFrom: monthStart, dateTo: monthEnd }, `${monthLabel} ${monthStart}~${monthEnd}`)}
              sx={{ textTransform: 'none', fontSize: 12 }}>获取{monthLabel}</Button>
            <Button size="small" variant="outlined" disabled={fetching || preparingCoverage || !targetChannels.length}
              onClick={() => doFetch({ dateFrom: date, dateTo: date }, `${date} 当天`)}
              sx={{ textTransform: 'none', fontSize: 12 }}>获取{dayLabel}</Button>
            <Tooltip title="开启后：点上述任一获取按钮时，只拉取该日期区间内还没有预测数据的平台；关闭 = 每次全量重拉">
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 11.5, color: onlyMissing ? '#2f5fa8' : '#6b7788', cursor: 'pointer', whiteSpace: 'nowrap', flex: 'none' }}>
                <Switch size="small" checked={onlyMissing} disabled={fetching || preparingCoverage}
                  onChange={(e) => setOnlyMissing(e.target.checked)} sx={{ ml: 0.25, mr: 0.25 }} />
                仅补未获取
              </label>
            </Tooltip>
          </div>
        )}
      </div>

      {fetching && progress && (
        <Box sx={{ px: 0.25, mb: 1 }}>
          <LinearProgress variant="determinate"
            value={progress.total ? Math.round((progress.done / progress.total) * 100) : 0}
            sx={{ height: 6, borderRadius: 3 }} />
          <Stack direction="row" spacing={1} sx={{ mt: 0.5, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="af-fetchinfo">
              正在获取 {progress.done}/{progress.total}{progress.name ? `：${progress.name}` : ''}
            </span>
            <span className="ins-muted">已解析 {progress.rows} 条 · 失败 {progress.errors} 个栏目</span>
            <Button size="small" color="error" variant="outlined" onClick={() => { cancelRef.current = true; abortRef.current?.abort(); }}
              sx={{ textTransform: 'none', fontSize: 11.5, py: 0, height: 24 }}>终止</Button>
          </Stack>
        </Box>
      )}

      {/* 左侧时间目录加宽到 210px，容纳「12-02（336期）今天 299」这类三位数条数；日期文字强制不换行。
          !important 说明：Dev 模式下存在来源不明的 .side-nav{width:150px} 压制（更高特异性规则不生效，
          仅 !important 可覆盖，实测注入验证）；仅本页面，不影响共享样式 */}
      <Box className="side-layout" sx={{
        '& .side-nav': { width: '210px !important', ...(fetching || holding ? { pointerEvents: 'none', opacity: 0.55 } : {}) },
        '& .pe-d': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 },
        '& .pe-day b': { flex: 'none' },
        '@media (max-width: 900px)': {
          '& .side-nav': { width: '100% !important' },
          // 窄屏 pills 模式：日期文字不换行，按钮按内容自动撑宽
          '& .pe-d': { whiteSpace: 'nowrap !important' },
        },
      }}>
        <DayNav data={nav.data ?? {}} date={date} openYm={openYm} today={today}
          onPick={(d) => { void pickDate(d); }} onToggle={setOpenYm} />
        <div className="side-body" style={{ opacity: fetching ? 0.6 : 1, transition: 'opacity .15s', minWidth: 0 }}>
          {/* 信息行 */}
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1, flexWrap: 'nowrap' }}>
            {fetchInfo && (
              <Tooltip title={<span style={{ whiteSpace: 'pre-line', fontSize: 12 }}>{fetchInfo.replace(/：/g, '：\n').replace(/，/g, '\n')}</span>}>
                <span className="af-fetchinfo">{fetchInfo}</span>
              </Tooltip>
            )}
            {rows.length > 0 && <Chip size="small" sx={{ flex: 'none' }} label={`待处理 ${rows.length} 条，已勾选 ${checked.size}`} />}
            <Box sx={{ flex: 1 }} />
            {rows.length > 0 && canRun && (
              <>
                <Tooltip title="勾选当前页的全部可保存行（跳过「未变」）">
                  <Button size="small" disabled={saving || fetching} onClick={selectPage} sx={{ textTransform: 'none' }}>勾选本页</Button>
                </Tooltip>
                <Button size="small" variant="outlined" startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <Save />}
                  disabled={saving || fetching || !pageCheckedKeys.length} onClick={() => doSave(pageCheckedKeys)} sx={{ textTransform: 'none' }}>
                  {saving ? '保存中…' : `保存本页（${pageCheckedKeys.length}）`}
                </Button>
                <Button size="small" variant="contained" startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <Save />}
                  disabled={saving || fetching || !checked.size} onClick={() => doSave([...checked])} sx={{ textTransform: 'none' }}>
                  {saving ? '保存中…' : `保存勾选（${checked.size}）`}
                </Button>
                <Tooltip title="保存勾选的条目；没有开奖日期的按推算日期直接落库（待开奖），仅限今天及过去，未来期仍进挂起区">
                  <Button size="small" variant="outlined" color="warning" startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <Save />}
                    disabled={saving || fetching || !checked.size} onClick={() => doSave([...checked], true)} sx={{ textTransform: 'none' }}>
                    {saving ? '保存中…' : `保存勾选(含未开奖)（${checked.size}）`}
                  </Button>
                </Tooltip>
              </>
            )}
          </Stack>
          {errors.length > 0 && (
            <Alert severity="warning" sx={{ mb: 1, py: 0.25, alignItems: 'center', '& .MuiAlert-message': { flex: 1, minWidth: 0, overflow: 'hidden', py: 0.5 } }}
              action={canRun ? <Button size="small" color="inherit" disabled={fetching} onClick={retryFailed} sx={{ textTransform: 'none', flex: 'none' }}>{fetching ? '重试中…' : '重试失败栏目'}</Button> : undefined}>
              <Tooltip title={<span style={{ whiteSpace: 'pre-line', fontSize: 12 }}>{errors.map((e, i) => `${i + 1}. ${e.channelName}：${e.error}`).join('\n')}</span>}>
                <span className="af-errline">{errors.length} 个栏目获取失败：{errors.map((e) => e.channelName).join('、')}</span>
              </Tooltip>
            </Alert>
          )}

          {statChannels.length > 0 && (
            <Box sx={{
              display: 'flex', alignItems: 'center', gap: 0.5, height: 30, maxHeight: 30, mb: 0.75,
              overflowX: 'auto', overflowY: 'hidden', whiteSpace: 'nowrap', flexWrap: 'nowrap',
            }}>
              <span className="ins-muted" style={{ flex: 'none', fontSize: 11.5, marginRight: 2 }}>统计</span>
              {typeStats.map((x) => (
                <Box key={x.type} title={`${x.type}：已获取 ${x.got} 个栏目 / 数据源共 ${x.total} 个栏目`} sx={{
                  flex: 'none', height: 22, px: 0.85, borderRadius: '6px', fontSize: 11, fontWeight: 600,
                  display: 'inline-flex', alignItems: 'center',
                  bgcolor: TYPE_STAT[x.type]?.bg ?? '#eef1f5', color: TYPE_STAT[x.type]?.fg ?? '#3b4656',
                }}>{x.type} {x.got}/{x.total}</Box>
              ))}
              <Box title="按数据源全部栏目统计；未开启接口/网址不可用/不支持采集的栏目也会计入" sx={{
                flex: 'none', height: 22, px: 0.85, borderRadius: '6px', fontSize: 11, fontWeight: 600,
                display: 'inline-flex', alignItems: 'center', bgcolor: '#fdf0cf', color: '#9a6200',
              }}>未录入 {unenteredCount}</Box>
            </Box>
          )}

          {/* 结果表：获取 → 逐条确认 → 保存 */}
          {fetching && !rows.length && <CircularProgress size={20} />}
          {!fetching && !rows.length && (
            <>
              <Alert severity="info" sx={{ mb: 1, py: 0.25, fontSize: 12 }}>
                当前展示 <b>{date}</b>{stored.data?.issue ? `（${stored.data.issue}期）` : ''} 已入库的历史数据（{stored.data?.rows.length ?? 0} 条）。点上方「获取近10天 / 获取前3天 / 获取X月 / 获取X日」拉取站点最新数据并确认保存。
              </Alert>
              {stored.loading ? <CircularProgress size={20} /> : (stored.data?.rows.length ?? 0) > 0 ? (
                <TableContainer className="ins-table-wrap af-fill">
                  <Table stickyHeader size="small">
                    <TableHead>
                      <TableRow>
                        {['序号', '平台', '栏目', '类型', '来源sheet', '期号', '预测内容', '被杀内容', '结果', '来源'].map((h, i) => (
                          <TableCell key={i} sx={{ fontSize: 12.5, fontWeight: 700, bgcolor: '#f8f9fb', whiteSpace: 'nowrap' }}>{h}</TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {stored.data!.rows.map((r: any, idx: number) => (
                        <TableRow key={r.id} hover>
                          <TableCell sx={{ fontSize: 12, color: C.muted }}>{idx + 1}</TableCell>
                          <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{r.platform_name}</TableCell>
                          <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{r.channel_name}</TableCell>
                          <TableCell sx={{ fontSize: 12.5 }}>{r.predict_type}</TableCell>
                          <TableCell sx={{ fontSize: 12 }}>{r.source_sheet}</TableCell>
                          <TableCell sx={{ fontSize: 12.5 }}>{r.issue_number}期</TableCell>
                          <TableCell sx={{ fontSize: 13, letterSpacing: 1, color: C.primary, fontWeight: 600 }}>{r.prediction_content}</TableCell>
                          <TableCell sx={{ fontSize: 12.5, color: C.muted }}>{r.killed_content}</TableCell>
                          <TableCell sx={{ fontSize: 12 }}>{r.hit_result}</TableCell>
                          <TableCell sx={{ fontSize: 11, color: C.muted }}>{String(r.source_file).startsWith('api:') ? '接口采集' : '导入'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : (
                <Box sx={{ py: 5, textAlign: 'center', border: `1px dashed ${C.line}`, borderRadius: '10px' }}>
                  <Typography sx={{ fontSize: 13, color: C.muted }}>该日期暂无已入库数据。点上方按钮拉取站点数据。</Typography>
                </Box>
              )}
            </>
          )}
          {!!shownRows.length && (
            <TableContainer className="ins-table-wrap af-fill">
              <Table stickyHeader size="small">
                <TableHead>
                  <TableRow>
                    <TableCell padding="checkbox" sx={{ bgcolor: '#f8f9fb' }}>
                      <Checkbox size="small"
                        checked={shownRows.length > 0 && shownRows.every((r) => checked.has(r.key))}
                        indeterminate={checked.size > 0 && !shownRows.every((r) => checked.has(r.key))}
                        onChange={(e) => {
                          const next = new Set(checked);
                          if (e.target.checked) shownRows.forEach((r) => { if (r.dbStatus !== 'same') next.add(r.key); });
                          else shownRows.forEach((r) => next.delete(r.key));
                          setChecked(next);
                        }} />
                    </TableCell>
                    {['序号', '期号', '栏目', '类型', '预测内容', '被杀内容', '开奖日期', '库内', '发帖时间', '操作'].map((h, i) => (
                      <TableCell key={i} sx={{ fontSize: 12.5, fontWeight: 700, bgcolor: '#f8f9fb', whiteSpace: 'nowrap' }}>{h}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pagedRows.map((r, idx) => (
                    <RunRow key={r.key} r={r} idx={safePage * pageSize + idx} checked={checked.has(r.key)} saving={saving || fetching} canRun={canRun}
                      onToggle={toggleOne} onSave={saveOne} />
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {/* 分页栏常驻：即使当前每页条数已能展示全部数据也保留，便于再调小每页条数/跳页 */}
          {!!shownRows.length && (
            <TablePager total={shownRows.length} page={safePage} pageSize={pageSize} pageSizeOptions={[50, 100, 200, 500, 1000]}
              onChange={(p, s) => { setPage(p); setPageSize(s); }} />
          )}
          <Typography sx={{ fontSize: 11.5, color: C.muted, mt: 0.75 }}>
            「新增/更新/挂起」默认勾选，「未变」不勾选（内容与库内一致，无需保存）。保存后写入预测记录并自动结算历史待开奖数据。
          </Typography>
        </div>
      </Box>

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={snack?.kind ?? 'info'} onClose={() => setSnack(null)}>{snack?.msg}</Alert>
      </Snackbar>

      {/* 保存结果明细 */}
      <Dialog open={!!saveResult} onClose={() => setSaveResult(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: 15.5 }}>保存结果：{saveResult?.taskNo}</DialogTitle>
        <DialogContent>
          {saveResult && (
            <Stack spacing={1} sx={{ pt: 0.5 }}>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                <Chip size="small" label={`新增 ${(saveResult.results ?? []).filter((x: any) => x.status === 'inserted').length}`} />
                <Chip size="small" label={`更新 ${(saveResult.results ?? []).filter((x: any) => x.status === 'updated').length}`} />
                <Chip size="small" label={`未变 ${(saveResult.results ?? []).filter((x: any) => x.status === 'skipped').length}`} />
                <Chip size="small" label={`挂起 ${(saveResult.results ?? []).filter((x: any) => x.status === 'pending').length}`} />
                <Chip size="small" color="error" label={`失败 ${(saveResult.results ?? []).filter((x: any) => x.status === 'error').length}`} />
                <Chip size="small" variant="outlined" label={`结算历史待开奖 ${saveResult.settled}`} />
              </Stack>
              {(saveResult.results ?? []).filter((x: any) => x.status === 'error').map((x: any, i: number) => (
                <Alert key={i} severity="error">{x.channelName}（{x.drawNo}期）：{x.error}</Alert>
              ))}
            </Stack>
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setSaveResult(null)}>关闭</Button></DialogActions>
      </Dialog>
    </Box>
  );
}

/* ============================== Tab3 任务日志 ============================== */
function LogsTab({ canCleanup }: { canCleanup: boolean }) {
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState('');
  const [nonce, setNonce] = useState(0);
  const { data, loading, error } = useApi<any>(`/api/system/autofetch/tasks?page=${page + 1}&size=15&status=${status}&r=${nonce}`);
  const [detailId, setDetailId] = useState<number | null>(null);
  const detail = useApi<any>(detailId ? `/api/system/autofetch/tasks?id=${detailId}` : null);
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<any>(null);
  const [cleanErr, setCleanErr] = useState('');
  const doCleanup = async () => {
    if (!confirm('清理历史数据？仅删除 90 天前的：已落库的挂起记录、任务及其明细（未落库的挂起数据不受影响）。')) return;
    setCleaning(true); setCleanErr('');
    const r = await post('/api/system/autofetch/cleanup');
    setCleaning(false);
    if (!r.ok) { setCleanErr(r.d?.error ?? `清理失败（HTTP ${r.status}）`); return; }
    setCleanResult(r.d);
    setNonce(Date.now()); setPage(0);
  };
  const STATUS: Record<string, { label: string; color: 'success' | 'warning' | 'error' | 'info' }> = {
    success: { label: '成功', color: 'success' }, partial: { label: '部分成功', color: 'warning' },
    failed: { label: '失败', color: 'error' }, running: { label: '进行中', color: 'info' },
  };
  return (
    <Box className="ins-card">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.5, flexWrap: 'wrap' }}>
        <Typography sx={{ fontSize: 12.5, color: C.muted }}>
          每次保存/拉取都会产生记录；建议定期清理 90 天前的历史（挂起区已落库记录、任务日志）。
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Select size="small" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}
          sx={{ minWidth: 110, height: 30, fontSize: 12, bgcolor: '#fff' }}>
          <MenuItem value="" sx={{ fontSize: 12.5 }}>全部状态</MenuItem>
          <MenuItem value="success" sx={{ fontSize: 12.5 }}>成功</MenuItem>
          <MenuItem value="partial" sx={{ fontSize: 12.5 }}>部分成功</MenuItem>
          <MenuItem value="failed" sx={{ fontSize: 12.5 }}>失败</MenuItem>
          <MenuItem value="running" sx={{ fontSize: 12.5 }}>进行中</MenuItem>
        </Select>
        {canCleanup && (
          <Button size="small" variant="outlined" disabled={cleaning} onClick={doCleanup} sx={{ textTransform: 'none' }}>
            {cleaning ? '清理中…' : '清理 90 天前历史'}
          </Button>
        )}
      </Stack>
      {cleanErr && <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setCleanErr('')}>{cleanErr}</Alert>}
      {cleanResult && (
        <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setCleanResult(null)}>
          清理完成（截止 {cleanResult.cutoff}）：挂起历史 {cleanResult.pending} 条 · 任务 {cleanResult.tasks} 个 · 任务明细 {cleanResult.logs} 条
        </Alert>
      )}
      <TableContainer className="ins-table-wrap">
        <Table size="small">
          <TableHead>
            <TableRow>
              {['任务号', '触发', '状态', '平台数', '新增', '更新', '未变', '挂起', '失败', '结算', '操作人', '开始时间', ''].map((h, i) => (
                <TableCell key={i} sx={{ fontSize: 12.5, fontWeight: 700, bgcolor: '#f8f9fb', whiteSpace: 'nowrap' }}>{h}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {loading && <TableRow><TableCell colSpan={13}><CircularProgress size={18} /></TableCell></TableRow>}
            {error && <TableRow><TableCell colSpan={13}><Alert severity="error">{error}</Alert></TableCell></TableRow>}
            {!loading && !error && !data?.tasks?.length && (
              <TableRow><TableCell colSpan={13} align="center" sx={{ py: 4, color: C.muted, fontSize: 12.5 }}>暂无符合条件的任务</TableCell></TableRow>
            )}
            {data?.tasks?.map((t: any) => (
              <TableRow key={t.id} hover>
                <TableCell sx={{ fontSize: 12, fontFamily: 'monospace' }}>{t.task_no}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>{t.trigger_type === 'manual' ? '手动' : t.trigger_type === 'cron' ? '定时' : '重试'}</TableCell>
                <TableCell>
                  <Chip size="small" color={STATUS[t.status]?.color ?? 'default'} sx={{ height: 20, fontSize: 11 }} label={STATUS[t.status]?.label ?? t.status} />
                </TableCell>
                <TableCell sx={{ fontSize: 12 }}>{t.source_total}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>{t.inserted}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>{t.updated}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>{t.skipped}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>{t.pending}</TableCell>
                <TableCell sx={{ fontSize: 12, color: t.failed ? C.bad : undefined, fontWeight: t.failed ? 700 : 400 }}>{t.failed}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>{t.settled}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>{t.operator ?? '—'}</TableCell>
                <TableCell sx={{ fontSize: 12, whiteSpace: 'nowrap' }}>{t.started_fmt}</TableCell>
                <TableCell>
                  <Button size="small" sx={{ fontSize: 11.5, p: '2px 8px', minWidth: 0, textTransform: 'none' }} onClick={() => setDetailId(t.id)}>明细</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {data?.total > 15 && (
        <Box sx={{ mt: 1, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ fontSize: 12.5, color: C.muted }}>{page + 1} / {Math.ceil(data.total / 15)} 页（共 {data.total} 条）</Typography>
          <Button size="small" disabled={page === 0} onClick={() => setPage(page - 1)}>上一页</Button>
          <Button size="small" disabled={(page + 1) * 15 >= data.total} onClick={() => setPage(page + 1)}>下一页</Button>
        </Box>
      )}
      <Dialog open={!!detailId} onClose={() => setDetailId(null)} maxWidth="lg" fullWidth>
        <DialogTitle sx={{ fontSize: 15.5 }}>任务明细：{detail.data?.task?.task_no ?? ''}
          {detail.data?.task?.message && <Typography color={C.bad} sx={{ fontSize: 12, display: 'block' }}>{detail.data.task.message}</Typography>}
        </DialogTitle>
        <DialogContent>
          {detail.loading ? <CircularProgress size={18} /> : detail.error ? <Alert severity="error">{detail.error}</Alert> : (
            <TableContainer sx={{ border: `1px solid ${C.line}`, borderRadius: '8px', maxHeight: '60vh', overflow: 'auto' }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    {['平台', '栏目', '处理', '新增', '更新', '未变', '挂起', '失败'].map((h, i) => (
                      <TableCell key={i} sx={{ fontSize: 12, fontWeight: 700, bgcolor: '#f8f9fb', whiteSpace: 'nowrap' }}>{h}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {detail.data?.logs?.map((l: any) => {
                    // 历史行把失败数 0 存成了字符串 '0'，需按数值判断，否则成功行也会标红
                    const failN = Number(l.error);
                    const bad = l.error != null && l.error !== '' && !(Number.isFinite(failN) && failN === 0);
                    return (
                    <TableRow key={l.id} hover sx={bad ? { bgcolor: '#fdf2f2' } : undefined}>
                      <TableCell sx={{ fontSize: 12, whiteSpace: 'nowrap' }}>{l.platform_name}</TableCell>
                      <TableCell sx={{ fontSize: 12, whiteSpace: 'nowrap' }}>{l.channel_name}</TableCell>
                      <TableCell sx={{ fontSize: 12 }}>{l.parsed_count}</TableCell>
                      <TableCell sx={{ fontSize: 12 }}>{l.inserted}</TableCell>
                      <TableCell sx={{ fontSize: 12 }}>{l.updated}</TableCell>
                      <TableCell sx={{ fontSize: 12 }}>{l.skipped}</TableCell>
                      <TableCell sx={{ fontSize: 12 }}>{l.pending}</TableCell>
                      <TableCell sx={{ fontSize: 12, color: bad ? C.bad : undefined, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' }} title={bad ? String(l.error) : undefined}>{bad ? l.error : 0}</TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setDetailId(null)}>关闭</Button></DialogActions>
      </Dialog>
    </Box>
  );
}
