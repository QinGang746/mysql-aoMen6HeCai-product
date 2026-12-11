'use client';
// 系统管理 → 平台提取器（通用版，支持 9肖/8肖/7肖/6肖/4肖/2肖/波色/大小/单双/家野）
//   Tab1 采集录入：外层栏目列表（可全选/勾选）→ 期数详情弹窗 → 确认入库（栏目信息 + 期数）
//   Tab2 差异检查：外层只展示栏目（可全选/勾选）→ 详情弹窗看期号/单条勾选 → 强制覆盖
//   Tab3 执行记录：写库批次与数量
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  MenuItem, Select, Snackbar, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import Refresh from '@mui/icons-material/Refresh';
import PlayArrow from '@mui/icons-material/PlayArrow';
import Save from '@mui/icons-material/Save';
import WarningAmber from '@mui/icons-material/WarningAmber';
import Visibility from '@mui/icons-material/Visibility';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useAuth } from '@/components/AuthProvider';
import { useConfirm } from '@/components/ConfirmProvider';

/* ---------------- 类型 ---------------- */
type EntryType = {
  source_key: string; predict_type: string; tag_id: number | null; expect_count: number; parser: string; enabled: number; remark: string | null;
};
type SourceItem = {
  source_key: string; name: string; api_base: string; response_type: string; enabled: number;
};
type AuthorRow = {
  nickname: string; channelName: string; platformId: number | null; draws: number;
  newCount: number; sameCount: number; diffCount: number; pending: number; isNew: boolean; note: string;
};
type StageRow = {
  id: number; channel_name: string; draw_no: number; prediction_content: string; killed_content: string | null;
  db_status: 'new' | 'same' | 'diff' | 'pending'; db_content: string | null; draw_date: string | null;
  hit_result: '命中' | '未命中' | '待开奖'; url_target: string | null;
};
type PreviewResult = {
  batchNo: string; sourceKey: string; sourceName: string; predictType: string; tagId: number; year: number; lottery: string;
  authors: number; parsed: number; newCount: number; sameCount: number; diffCount: number;
  pending: number; newAuthors: number; elapsedMs: number; errors: string[]; authorRows: AuthorRow[];
};

const C = { text: '#3b4656', muted: '#8a94a3', line: '#e5e9ef', primary: '#4f7fc0', soft: '#e9f0fa', warn: '#b7791f', bad: '#b23a3a', ok: '#2e7d5b' };
const STATUS: Record<string, { t: string; c: string }> = {
  new: { t: '新增', c: C.ok }, same: { t: '一致', c: C.muted }, diff: { t: '不同', c: C.warn }, pending: { t: '挂起', c: C.bad },
};
const HIT: Record<string, { t: string; c: string }> = {
  '命中': { t: '命中', c: C.ok }, '未命中': { t: '未命中', c: C.bad }, '待开奖': { t: '待开奖', c: C.muted },
};
const TABS = [
  { key: 'fetch', label: '采集录入', perm: 'system.entryCheck.fetch' },
  { key: 'check', label: '差异检查', perm: 'system.entryCheck.check' },
  { key: 'logs', label: '执行记录', perm: 'system.entryCheck.logs' },
];

// 紧凑筛选/表格样式（与自动采集保持一致）
const compactSel = { height: 30, fontSize: 12, '& .MuiSelect-select': { py: 0.5, fontSize: 12 }, minWidth: { xs: '100%', sm: 110 } } as const;
const compactField = { width: { xs: '100%', sm: 100 }, '& .MuiInputBase-root': { height: 30, fontSize: 12 } } as const;
const compactBtn = { height: 30, fontSize: 12, textTransform: 'none' } as const;
const TBL_SX = {
  '& th, & td': { py: 0.4, px: 0.75, fontSize: 12, whiteSpace: 'nowrap' },
  '& th': { bgcolor: '#eef2f8', fontWeight: 600, color: '#3b4656' },
} as const;

async function postJson(url: string, body: unknown) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({ error: '响应不是 JSON' }));
  return { ok: r.ok, status: r.status, d };
}

export default function EntryCheckPage() {
  const confirm = useConfirm();
  const { permissions, loading: authLoading } = useAuth();
  const allowedTabs = TABS.filter((t) => permissions.includes(t.perm));
  const [tabKey, setTabKey] = useState('fetch');
  const activeTab = allowedTabs.find((t) => t.key === tabKey) ?? allowedTabs[0];

  const [sources, setSources] = useState<SourceItem[]>([]);
  const [sourceKey, setSourceKey] = useState('17tuku');
  const [types, setTypes] = useState<EntryType[]>([]);
  const [predictType, setPredictType] = useState('9肖');
  const [year, setYear] = useState(new Date().getFullYear());
  const [tagId, setTagId] = useState('');
  const [lottery, setLottery] = useState('macao');
  const [maxPages, setMaxPages] = useState(10);
  const [minDraws, setMinDraws] = useState(10);

  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [applyLoading, setApplyLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snack, setSnack] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({ open: false, message: '', severity: 'info' });
  const notify = (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'info') => setSnack({ open: true, message, severity });

  // 采集录入：勾选栏目
  const [selectedChannels, setSelectedChannels] = useState<Set<string>>(new Set());
  // 期数详情弹窗（all = 采集录入只读；diff = 差异检查可勾选）
  const [detail, setDetail] = useState<{ channel: string; mode: 'all' | 'diff'; rows: StageRow[]; loading: boolean } | null>(null);
  // 差异检查：勾选 diff 行
  const [diffRows, setDiffRows] = useState<StageRow[]>([]);
  const [diffLoading, setDiffLoading] = useState(false);
  const [selectedDiffIds, setSelectedDiffIds] = useState<Set<number>>(new Set());

  const [logs, setLogs] = useState<any>(null);
  const [logsLoading, setLogsLoading] = useState(false);

  const loadTypes = async (sk: string) => {
    const r = await fetch(`/api/system/entry-check/types?sourceKey=${encodeURIComponent(sk)}`);
    const d = await r.json();
    if (d.error) throw new Error(d.error);
    setSources(d.sources ?? []);
    setTypes(d.types ?? []);
    const list = d.types ?? [];
    const first = list.find((t: EntryType) => t.enabled)?.predict_type ?? '9肖';
    setPredictType((p) => (list.some((t: EntryType) => t.predict_type === p) ? p : first));
  };

  useEffect(() => {
    if (authLoading) return;
    loadTypes(sourceKey).catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading]);

  const changeSource = async (sk: string) => {
    setSourceKey(sk);
    setPreview(null);
    setSelectedChannels(new Set());
    setSelectedDiffIds(new Set());
    setDiffRows([]);
    try { await loadTypes(sk); } catch (e) { setError(String(e)); }
  };

  useEffect(() => {
    const t = types.find((x) => x.predict_type === predictType);
    setTagId(t?.tag_id == null ? '' : String(t.tag_id));
  }, [types, predictType]);

  const selectedType = useMemo(() => types.find((x) => x.predict_type === predictType), [types, predictType]);
  const diffGroups = useMemo(() => {
    const map = new Map<string, StageRow[]>();
    for (const r of diffRows) {
      if (!map.has(r.channel_name)) map.set(r.channel_name, []);
      map.get(r.channel_name)!.push(r);
    }
    return [...map.entries()].map(([channel, rows]) => ({ channel, rows }));
  }, [diffRows]);

  const runPreview = async () => {
    if (!predictType) { notify('请选择预测类型', 'warning'); return; }
    if (!tagId) { notify(`「${predictType}」尚未配置 tags 参数，请先补 conf_entry_check_type.tag_id`, 'warning'); return; }
    setLoading(true); setError(null); setPreview(null); setSelectedChannels(new Set()); setSelectedDiffIds(new Set()); setDiffRows([]);
    try {
      const { ok, d } = await postJson('/api/system/entry-check/preview', {
        sourceKey, predictType, year, tagId: Number(tagId), lottery, maxPages, minDraws,
      });
      if (!ok || d.error) throw new Error(d.error || `HTTP ${ok}`);
      setPreview(d);
      // 默认只勾选库里不存在的平台（新栏目）；已存在的默认不勾选
      setSelectedChannels(new Set((d.authorRows ?? []).filter((a: AuthorRow) => a.isNew).map((a: AuthorRow) => a.channelName)));
      notify(`解析 ${d.parsed} 期：新增 ${d.newCount}，不同 ${d.diffCount}，挂起 ${d.pending}（${(d.elapsedMs / 1000).toFixed(1)}s）`, 'success');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  };

  const doApply = async (body: { channels?: string[]; force?: number[]; onlyForce?: boolean }) => {
    if (!preview) return;
    setApplyLoading(true);
    try {
      const { ok, d } = await postJson('/api/system/entry-check/apply', { batchNo: preview.batchNo, ...body });
      if (!ok || d.error) throw new Error(d.error || `HTTP ${ok}`);
      notify(`写库完成：新增 ${d.inserted}，更新 ${d.updated}，跳过 ${d.skipped}，挂起 ${d.pending}`, 'success');
      if (body.onlyForce) {
        await loadDiffs(preview.batchNo);
        setSelectedDiffIds(new Set());
      } else if (body.channels?.length) {
        const done = new Set(body.channels);
        setPreview((prev) => prev ? { ...prev, authorRows: prev.authorRows.filter((a) => !done.has(a.channelName)) } : prev);
        setSelectedChannels(new Set());
      } else {
        setPreview(null);
        setSelectedChannels(new Set());
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), 'error');
    } finally { setApplyLoading(false); }
  };

  const applySelectedChannels = async () => {
    if (!preview || !selectedChannels.size) return;
    if (!await confirm(`确认将选中的 ${selectedChannels.size} 个栏目（含栏目信息 + 期数预测）写入数据库？`)) return;
    await doApply({ channels: [...selectedChannels], force: [], onlyForce: false });
  };

  const applyForcedIds = async (ids: number[]) => {
    if (!ids.length) return;
    if (!await confirm(`确认覆盖选中的 ${ids.length} 条差异？`)) return;
    await doApply({ channels: [], force: ids, onlyForce: true });
  };

  const toggleDiffId = (id: number) => setSelectedDiffIds((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const openDetail = async (channel: string, mode: 'all' | 'diff') => {
    if (mode === 'diff') {
      setDetail({ channel, mode, rows: diffRows.filter((r) => r.channel_name === channel), loading: false });
      return;
    }
    if (!preview) return;
    setDetail({ channel, mode, rows: [], loading: true });
    try {
      const r = await fetch(`/api/system/entry-check/diffs?batchNo=${encodeURIComponent(preview.batchNo)}&channelName=${encodeURIComponent(channel)}`);
      const d = await r.json();
      setDetail({ channel, mode, rows: d.rows ?? [], loading: false });
    } catch (e) {
      notify(String(e), 'error');
      setDetail(null);
    }
  };

  const loadDiffs = async (batchNo?: string) => {
    const bn = batchNo ?? preview?.batchNo;
    if (!bn) return;
    setDiffLoading(true);
    try {
      const r = await fetch(`/api/system/entry-check/diffs?batchNo=${encodeURIComponent(bn)}&status=diff`);
      const d = await r.json();
      setDiffRows(d.rows ?? []);
    } catch (e) { notify(String(e), 'error'); }
    finally { setDiffLoading(false); }
  };

  const loadLogs = async (page = 1) => {
    setLogsLoading(true);
    try {
      const r = await fetch(`/api/system/entry-check/logs?page=${page}&size=20`);
      setLogs(await r.json());
    } catch (e) { notify(String(e), 'error'); }
    finally { setLogsLoading(false); }
  };

  useEffect(() => {
    if (activeTab?.key === 'check' && preview) loadDiffs();
    if (activeTab?.key === 'logs') loadLogs(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.key, preview?.batchNo]);

  if (!allowedTabs.length) {
    return <Alert severity="warning" sx={{ m: 2 }}>当前账号没有「平台提取器」页面权限。</Alert>;
  }

  const allChannelsSelected = !!preview && preview.authorRows.length > 0 && selectedChannels.size === preview.authorRows.length;
  const someChannelsSelected = selectedChannels.size > 0 && !allChannelsSelected;
  const allDiffsSelected = diffRows.length > 0 && selectedDiffIds.size === diffRows.length;
  const someDiffsSelected = selectedDiffIds.size > 0 && !allDiffsSelected;

  return (
    <div className="ins-page sys-ins-page">
      <div className="ins-head">
        <div>
          <Typography component="h1" className="ins-title">平台提取器 <span>采集 · 差异检查 · 写库</span></Typography>
          <Typography className="ins-sub">按类型从 17图库 栏目接口采集 → 勾选栏目 → 确认写库；不同记录在「差异检查」里按栏目批量覆盖</Typography>
        </div>
      </div>

      <div className="ins-tabs" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Tabs value={activeTab?.key ?? 'fetch'} onChange={(_, v) => setTabKey(v)} variant="scrollable" scrollButtons="auto"
          sx={{
            flex: 1, minHeight: 32, maxWidth: '100%', '& .MuiTabs-indicator': { height: 3, bgcolor: '#4f7fc0' },
            '& .MuiTab-root': { minHeight: 32, minWidth: 0, py: 0, px: 2, fontSize: 13, fontWeight: 400, color: '#5f6b7a', bgcolor: '#f3f5f8', borderRadius: '7px 7px 0 0', mr: 0.5, textTransform: 'none' },
            '& .MuiTab-root.Mui-selected': { color: '#fff', fontWeight: 600, bgcolor: '#4f7fc0' },
          }}>
          {allowedTabs.map((t) => <Tab key={t.key} value={t.key} label={t.label} />)}
        </Tabs>
        <Tooltip
          arrow
          placement="bottom-end"
          title={
            <Box sx={{ fontSize: 12, lineHeight: 1.7, maxWidth: 420 }}>
              <Box sx={{ fontWeight: 700 }}>采集录入</Box>
              <Box>
                预览只写暂存表，不写正式库；「确认入库」按勾选栏目写 platform_info + 期数。
                库里已存在（相同或不同）默认跳过，只有新增/挂起才写。
              </Box>
              <Box sx={{ fontWeight: 700, mt: 1 }}>差异检查</Box>
              <Box>
                只展示有差异的栏目；勾选栏目或具体期号后「强制覆盖」，
                仅改勾选的 diff，不动新增/挂起。
              </Box>
              <Box sx={{ fontWeight: 700, mt: 1 }}>执行记录</Box>
              <Box>每次写库的批次与新增/更新/跳过/挂起数量。</Box>
            </Box>
          }
        >
          <span
            role="button"
            tabIndex={0}
            aria-label="平台提取器说明"
            style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: 22, height: 22, borderRadius: '50%', background: '#eef3fa',
              color: '#4f7fc0', cursor: 'help', flex: 'none',
            }}
          >
            <InfoOutlined sx={{ fontSize: 16 }} />
          </span>
        </Tooltip>
      </div>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

      {activeTab?.key === 'fetch' && (
        <Stack spacing={1.5}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 1, sm: 1 }} sx={{ flexWrap: 'wrap', alignItems: { sm: 'center' }, gap: { sm: 1 } }}>
            <Select size="small" value={sourceKey} onChange={(e) => changeSource(e.target.value)} sx={compactSel} displayEmpty>
              {sources.map((s) => (
                <MenuItem key={s.source_key} value={s.source_key} sx={{ fontSize: 12 }}>{s.name}</MenuItem>
              ))}
            </Select>
            <Select size="small" value={predictType} onChange={(e) => setPredictType(e.target.value)} sx={compactSel} displayEmpty>
              {types.map((t) => (
                <MenuItem key={t.predict_type} value={t.predict_type} sx={{ fontSize: 12 }}>
                  {t.predict_type}{t.tag_id == null ? '（待配 tags）' : ''}
                </MenuItem>
              ))}
            </Select>
            <TextField size="small" type="number" placeholder="年份" value={year} onChange={(e) => setYear(Number(e.target.value))} sx={compactField} />
            <TextField size="small" placeholder="tags 参数" value={tagId} onChange={(e) => setTagId(e.target.value)}
              sx={{ ...compactField, width: { xs: '100%', sm: 140 } }} />
            <Select size="small" value={lottery} onChange={(e) => setLottery(e.target.value)} sx={compactSel}>
              <MenuItem value="macao" sx={{ fontSize: 12 }}>澳门</MenuItem>
              <MenuItem value="hongkong" sx={{ fontSize: 12 }}>香港</MenuItem>
              <MenuItem value="taiwan" sx={{ fontSize: 12 }}>台湾</MenuItem>
              <MenuItem value="singapore" sx={{ fontSize: 12 }}>新加坡</MenuItem>
              <MenuItem value="all" sx={{ fontSize: 12 }}>全部</MenuItem>
            </Select>
            <TextField size="small" type="number" placeholder="最大页数" value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value))} sx={compactField} />
            <TextField size="small" type="number" placeholder="最少期数" value={minDraws} onChange={(e) => setMinDraws(Number(e.target.value))} sx={compactField} />
            <Button size="small" variant="contained" startIcon={loading ? <CircularProgress size={14} color="inherit" /> : <PlayArrow />} onClick={runPreview} disabled={loading}
              sx={{ ...compactBtn, width: { xs: '100%', sm: 'auto' } }}>
              {loading ? '采集中…' : '预览采集'}
            </Button>
            <Button size="small" variant="outlined" color="primary" startIcon={applyLoading ? <CircularProgress size={14} /> : <Save />}
              onClick={applySelectedChannels} disabled={!preview || !selectedChannels.size || applyLoading}
              sx={{ ...compactBtn, width: { xs: '100%', sm: 'auto' } }}>
              确认入库{selectedChannels.size ? `（${selectedChannels.size}）` : ''}
            </Button>
          </Stack>

          {selectedType?.tag_id == null && (
            <Alert severity="warning">
              「{predictType}」还没有配置栏目接口的 tags 参数。请先执行：
              <Box component="code" sx={{ mx: 0.5 }}>UPDATE conf_entry_check_type SET tag_id=… WHERE predict_type='{predictType}'</Box>
              再重新预览。
            </Alert>
          )}

          {preview && (
            <>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <Chip size="small" label={`批次 ${preview.batchNo}`} />
                <Chip size="small" color="primary" label={`${preview.predictType} · ${preview.year}年 · ${preview.lottery}`} />
                <Chip size="small" label={`作者 ${preview.authors}`} />
                <Chip size="small" label={`解析 ${preview.parsed}`} />
                <Chip size="small" color="success" label={`新增 ${preview.newCount}`} />
                <Chip size="small" color="warning" label={`不同 ${preview.diffCount}`} />
                <Chip size="small" color="error" label={`挂起 ${preview.pending}`} />
                <Chip size="small" label={`新栏目 ${preview.newAuthors}`} />
              </Stack>

              {preview.errors.length > 0 && (
                <Tooltip
                  arrow
                  title={
                    <Box sx={{ whiteSpace: 'pre-line', fontSize: 12, maxWidth: 560, lineHeight: 1.7 }}>
                      {preview.errors.join('\n')}
                    </Box>
                  }
                >
                  <Alert
                    severity="info"
                    sx={{ py: 0.25, cursor: 'help', '& .MuiAlert-message': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }}
                  >
                    跳过/异常 {preview.errors.length} 项（悬停查看全部）
                  </Alert>
                </Tooltip>
              )}

              {preview.authorRows.length === 0 && (
                <Alert severity="warning">没有解析出可录入的作者。请确认 tags 参数、彩种，或降低「最少期数」后重试。</Alert>
              )}

              <TableContainer sx={{ border: 1, borderColor: C.line, borderRadius: 1, maxHeight: { xs: '70vh', md: '66vh' }, overflowX: 'auto' }}>
                <Table size="small" stickyHeader sx={TBL_SX}>
                  <TableHead>
                    <TableRow>
                      <TableCell padding="checkbox">
                        <Tooltip title="全选/取消全选">
                          <Checkbox
                            size="small"
                            checked={allChannelsSelected}
                            indeterminate={someChannelsSelected}
                            onChange={(e) => setSelectedChannels(e.target.checked ? new Set(preview.authorRows.map((a) => a.channelName)) : new Set())}
                          />
                        </Tooltip>
                      </TableCell>
                      <TableCell>作者</TableCell>
                      <TableCell>栏目</TableCell>
                      <TableCell>库中</TableCell>
                      <TableCell align="right">期数</TableCell>
                      <TableCell align="right">新增</TableCell>
                      <TableCell align="right">一致</TableCell>
                      <TableCell align="right">不同</TableCell>
                      <TableCell align="right">挂起</TableCell>
                      <TableCell>操作</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {preview.authorRows.map((a) => (
                      <TableRow key={`${a.nickname}|${a.channelName}`} hover>
                        <TableCell padding="checkbox">
                          <Checkbox
                            size="small"
                            checked={selectedChannels.has(a.channelName)}
                            onChange={() => setSelectedChannels((prev) => {
                              const n = new Set(prev);
                              if (n.has(a.channelName)) n.delete(a.channelName); else n.add(a.channelName);
                              return n;
                            })}
                          />
                        </TableCell>
                        <TableCell>
                          <Tooltip title={a.note || '无备注'}>
                            <Box sx={{ fontWeight: 600, cursor: 'help' }}>{a.nickname}</Box>
                          </Tooltip>
                        </TableCell>
                        <TableCell>{a.channelName}</TableCell>
                        <TableCell>
                          <Chip
                            size="small" variant="outlined"
                            label={a.isNew ? '新栏目' : '已存在'}
                            sx={{ color: a.isNew ? C.primary : C.muted, borderColor: a.isNew ? C.primary : C.line }}
                          />
                        </TableCell>
                        <TableCell align="right">{a.draws}</TableCell>
                        <TableCell align="right" sx={{ color: C.ok }}>{a.newCount}</TableCell>
                        <TableCell align="right" sx={{ color: C.muted }}>{a.sameCount}</TableCell>
                        <TableCell align="right" sx={{ color: C.warn, fontWeight: a.diffCount ? 700 : 400 }}>{a.diffCount}</TableCell>
                        <TableCell align="right" sx={{ color: C.bad }}>{a.pending}</TableCell>
                        <TableCell>
                          <Button size="small" startIcon={<Visibility />} onClick={() => openDetail(a.channelName, 'all')}>
                            期数详情
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </Stack>
      )}

      {activeTab?.key === 'check' && (
        <Stack spacing={1.5}>
          {!preview ? (
            <Alert severity="info">请先在「采集录入」执行一次预览，再回到这里检查差异。</Alert>
          ) : (
            <>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 1, sm: 1 }} sx={{ alignItems: { sm: 'center' } }}>
                <Button size="small" startIcon={diffLoading ? <CircularProgress size={14} /> : <Refresh />} onClick={() => loadDiffs()} disabled={diffLoading}>
                  刷新差异
                </Button>
                <Chip size="small" color="warning" label={`栏目 ${diffGroups.length}`} />
                <Chip size="small" label={`期数 ${diffRows.length}`} />
                <Chip size="small" color="primary" label={`已选 ${selectedDiffIds.size}`} />
                <Button
                  size="small" variant="outlined" color="warning" startIcon={<WarningAmber />}
                  disabled={!selectedDiffIds.size || applyLoading}
                  onClick={() => applyForcedIds([...selectedDiffIds])}
                >
                  强制覆盖选中（{selectedDiffIds.size}）
                </Button>
                <Typography variant="caption" sx={{ color: C.muted }}>只覆盖勾选的期号，不影响新增/挂起</Typography>
              </Stack>

              <TableContainer sx={{ border: 1, borderColor: C.line, borderRadius: 1, maxHeight: { xs: '70vh', md: '70vh' }, overflowX: 'auto' }}>
                <Table size="small" stickyHeader sx={TBL_SX}>
                  <TableHead>
                    <TableRow>
                      <TableCell padding="checkbox">
                        <Tooltip title="全选/取消全选">
                          <Checkbox
                            size="small"
                            checked={allDiffsSelected}
                            indeterminate={someDiffsSelected}
                            onChange={(e) => setSelectedDiffIds(e.target.checked ? new Set(diffRows.map((r) => r.id)) : new Set())}
                          />
                        </Tooltip>
                      </TableCell>
                      <TableCell>栏目</TableCell>
                      <TableCell align="right">不同期数</TableCell>
                      <TableCell>操作</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {diffGroups.map((g) => {
                      const selectedInGroup = g.rows.filter((r) => selectedDiffIds.has(r.id)).length;
                      const allInGroup = selectedInGroup === g.rows.length;
                      return (
                        <TableRow key={g.channel} hover>
                          <TableCell padding="checkbox">
                            <Checkbox
                              size="small"
                              checked={allInGroup}
                              indeterminate={selectedInGroup > 0 && !allInGroup}
                              onChange={(e) => setSelectedDiffIds((prev) => {
                                const n = new Set(prev);
                                for (const r of g.rows) { if (e.target.checked) n.add(r.id); else n.delete(r.id); }
                                return n;
                              })}
                            />
                          </TableCell>
                          <TableCell sx={{ fontWeight: 600 }}>{g.channel}</TableCell>
                          <TableCell align="right" sx={{ color: C.warn }}>{g.rows.length}</TableCell>
                          <TableCell>
                            <Button size="small" startIcon={<Visibility />} onClick={() => openDetail(g.channel, 'diff')}>
                              查看详情
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {!diffGroups.length && !diffLoading && (
                      <TableRow><TableCell colSpan={4} align="center" sx={{ color: C.muted, py: 4 }}>没有差异记录</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </Stack>
      )}

      {activeTab?.key === 'logs' && (
        <TableContainer sx={{ border: 1, borderColor: C.line, borderRadius: 1 }}>
          <Table size="small" sx={TBL_SX}>
            <TableHead>
              <TableRow>
                <TableCell>批次</TableCell>
                <TableCell>时间</TableCell>
                <TableCell align="right">来源数</TableCell>
                <TableCell align="right">新增</TableCell>
                <TableCell align="right">更新</TableCell>
                <TableCell align="right">跳过</TableCell>
                <TableCell align="right">挂起</TableCell>
                <TableCell>状态</TableCell>
                <TableCell>操作人</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {(logs?.tasks ?? []).map((t: any) => (
                <TableRow key={t.id} hover>
                  <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{t.task_no}</TableCell>
                  <TableCell>{t.started_fmt}</TableCell>
                  <TableCell align="right">{t.source_total}</TableCell>
                  <TableCell align="right">{t.inserted}</TableCell>
                  <TableCell align="right">{t.updated}</TableCell>
                  <TableCell align="right">{t.skipped}</TableCell>
                  <TableCell align="right">{t.pending}</TableCell>
                  <TableCell>{t.status}</TableCell>
                  <TableCell>{t.operator ?? '—'}</TableCell>
                </TableRow>
              ))}
              {logsLoading && <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4 }}><CircularProgress size={20} /></TableCell></TableRow>}
              {!logsLoading && !(logs?.tasks ?? []).length && (
                <TableRow><TableCell colSpan={9} align="center" sx={{ color: C.muted, py: 4 }}>暂无执行记录</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* 期数详情 / 差异明细 弹窗 */}
      <Dialog open={!!detail} onClose={() => setDetail(null)} maxWidth="md" fullWidth>
        <DialogTitle>
          {detail?.channel} · {detail?.mode === 'diff' ? '差异明细' : '期数明细'}
          {detail?.mode === 'diff' && (
            <Typography component="span" variant="caption" sx={{ ml: 1.5, color: C.muted }}>
              勾选后可只导入本期号
            </Typography>
          )}
        </DialogTitle>
        <DialogContent dividers>
          {detail?.loading ? (
            <Stack sx={{ alignItems: 'center', py: 4 }}><CircularProgress size={20} /></Stack>
          ) : (
            <Table size="small" sx={TBL_SX}>
              <TableHead>
                <TableRow>
                  {detail?.mode === 'diff' && <TableCell padding="checkbox" />}
                  <TableCell>期号</TableCell>
                  <TableCell>预测</TableCell>
                  <TableCell>被杀</TableCell>
                  <TableCell>状态</TableCell>
                  <TableCell>库内</TableCell>
                  <TableCell>开奖日期</TableCell>
                  <TableCell>命中</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(detail?.rows ?? []).map((r) => (
                  <TableRow key={r.id} hover>
                    {detail?.mode === 'diff' && (
                      <TableCell padding="checkbox">
                        <Checkbox size="small" checked={selectedDiffIds.has(r.id)} onChange={() => toggleDiffId(r.id)} />
                      </TableCell>
                    )}
                    <TableCell>{r.draw_no}</TableCell>
                    <TableCell sx={{ fontWeight: 600 }}>{r.prediction_content}</TableCell>
                    <TableCell sx={{ color: C.muted }}>{r.killed_content}</TableCell>
                    <TableCell>
                      <Chip size="small" label={STATUS[r.db_status].t} sx={{ color: STATUS[r.db_status].c, borderColor: STATUS[r.db_status].c }} variant="outlined" />
                    </TableCell>
                    <TableCell sx={{ color: r.db_status === 'diff' ? C.bad : C.muted }}>{r.db_content ?? '—'}</TableCell>
                    <TableCell>{r.draw_date ?? '—'}</TableCell>
                    <TableCell>
                      <Chip size="small" label={r.hit_result} sx={{ color: HIT[r.hit_result].c, borderColor: HIT[r.hit_result].c }} variant="outlined" />
                    </TableCell>
                  </TableRow>
                ))}
                {!(detail?.rows ?? []).length && (
                  <TableRow><TableCell colSpan={8} sx={{ color: C.muted, py: 3 }}>无明细</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </DialogContent>
        <DialogActions>
          {detail?.mode === 'diff' && (
            <Button
              variant="outlined" color="warning" startIcon={<WarningAmber />}
              disabled={!detail.rows.some((r) => selectedDiffIds.has(r.id)) || applyLoading}
              onClick={() => applyForcedIds(detail.rows.filter((r) => selectedDiffIds.has(r.id)).map((r) => r.id))}
            >
              导入本栏目选中（{detail.rows.filter((r) => selectedDiffIds.has(r.id)).length}）
            </Button>
          )}
          <Button onClick={() => setDetail(null)}>关闭</Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snack.open} autoHideDuration={5000} onClose={() => setSnack((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Alert severity={snack.severity} variant="filled" onClose={() => setSnack((s) => ({ ...s, open: false }))}>
          {snack.message}
        </Alert>
      </Snackbar>
    </div>
  );
}
