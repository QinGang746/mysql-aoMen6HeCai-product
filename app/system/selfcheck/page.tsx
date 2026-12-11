'use client';
// 系统管理 · 系统自检：只读检查数据库/菜单/权限/数据一致性/运行状态，保留最近运行记录。
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Select, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Tooltip,
} from '@mui/material';
import PlayArrow from '@mui/icons-material/PlayArrow';
import Download from '@mui/icons-material/Download';
import CleaningServicesOutlined from '@mui/icons-material/CleaningServicesOutlined';
import { useApi } from '@/components/useApi';
import { useConfirm } from '@/components/ConfirmProvider';

type CheckStatus = 'pass' | 'warn' | 'fail' | 'skip';
type Item = {
  key: string; category: string; title: string; severity: 'P0' | 'P1' | 'P2';
  status: CheckStatus; detail: string; suggestion?: string; details?: { label: string; extra?: string }[]; durationMs: number;
};
type Run = {
  id: number; trigger_type: string; status: string; total: number; passed: number; warned: number;
  failed: number; skipped: number; duration_ms: number; app_env: string | null; app_version: string | null;
  started_at: string; finished_at: string | null; items?: Item[];
};
type Resp = { latest: Run | null; history: Run[] };

const ST: Record<CheckStatus, { t: string; c: 'success' | 'warning' | 'error' | 'default' }> = {
  pass: { t: '通过', c: 'success' }, warn: { t: '警告', c: 'warning' }, fail: { t: '失败', c: 'error' }, skip: { t: '跳过', c: 'default' },
};
const RUN_ST: Record<string, { t: string; c: 'success' | 'warning' | 'error' }> = {
  passed: { t: '通过', c: 'success' }, warning: { t: '有警告', c: 'warning' }, failed: { t: '失败', c: 'error' },
};
const fmt = (s: string | null | undefined) => (s ? String(s).replace('T', ' ').slice(0, 19) : '—');

export default function SelfCheckPage() {
  const confirm = useConfirm();
  const [nonce, setNonce] = useState(0);
  const [viewId, setViewId] = useState<number | null>(null);
  const { data, loading, error } = useApi<Resp>(`/api/system/selfcheck?r=${nonce}${viewId ? `&id=${viewId}` : ''}`);
  const [running, setRunning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [msg, setMsg] = useState('');
  const [status, setStatus] = useState<'all' | CheckStatus>('all');
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [caps, setCaps] = useState({ clipboard: false, secure: false, exec: false });
  const [detailItem, setDetailItem] = useState<Item | null>(null);

  useEffect(() => {
    setCaps({
      clipboard: typeof navigator !== 'undefined' && !!navigator.clipboard,
      secure: typeof window !== 'undefined' && !!window.isSecureContext,
      exec: typeof document !== 'undefined' && typeof document.execCommand === 'function',
    });
  }, []);

  const latest = data?.latest ?? null;
  const items = latest?.items ?? [];
  const cats = useMemo(() => [...new Set(items.map((x) => x.category))], [items]);
  const shown = items.filter((x) =>
    (status === 'all' || x.status === status)
    && (cat === 'all' || x.category === cat)
    && (!q.trim() || `${x.title}${x.detail}${x.suggestion ?? ''}`.includes(q.trim())));

  const run = async () => {
    if (running) return;
    setRunning(true);
    setMsg('');
    try {
      const r = await fetch('/api/system/selfcheck', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setMsg(d.error || '自检执行失败'); return; }
      if (d.failed) setMsg(`自检完成：失败 ${d.failed} 项、警告 ${d.warned} 项`);
      else if (d.warned) setMsg(`自检完成：通过 ${d.passed} 项、警告 ${d.warned} 项`);
      else setMsg(`自检完成：全部通过（${d.passed} 项）`);
      setViewId(null);
      setNonce((n) => n + 1);
    } catch (e) {
      setMsg(String(e));
    } finally {
      setRunning(false);
    }
  };

  const cleanRuns = async () => {
    if (cleaning) return;
    if (!await confirm('只保留最近 30 天的自检记录，删除更早的记录？删除后不可恢复。', { danger: true })) return;
    setCleaning(true);
    try {
      const r = await fetch('/api/system/selfcheck/cleanup', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setMsg(d.error || '清理失败'); return; }
      setMsg(`已清理 30 天前的自检记录 ${d.deleted} 条`);
      setViewId(null);
      setNonce((n) => n + 1);
    } catch (e) {
      setMsg(String(e));
    } finally {
      setCleaning(false);
    }
  };

  const exportJson = () => {
    if (!latest) return;
    const blob = new Blob([JSON.stringify(latest, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `selfcheck-${latest.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="dash-page">
      <div className="dash-card" style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 16, color: '#2f3a4a' }}>系统自检</h2>
          <span className="dash-note" style={{ margin: 0 }}>只读检查数据库、菜单权限、数据一致性、运行状态；不会修改任何数据</span>
          <span style={{ flex: 1 }} />
          <Tooltip title="前端能力：复制按钮依赖剪贴板；非 HTTPS 时走 execCommand 回退">
            <span style={{ fontSize: 11.5, color: '#6b7788' }}>
              前端：剪贴板 {caps.clipboard ? '可用' : '不可用'} · 安全上下文 {caps.secure ? '是' : '否'} · 回退 {caps.exec ? '可用' : '不可用'}
            </span>
          </Tooltip>
          <Button size="small" variant="outlined" color="warning" disabled={cleaning}
            startIcon={cleaning ? <CircularProgress size={14} /> : <CleaningServicesOutlined />} onClick={cleanRuns}>
            {cleaning ? '清理中…' : '清理记录'}
          </Button>
          <Button size="small" variant="outlined" startIcon={<Download />} disabled={!latest} onClick={exportJson}>导出 JSON</Button>
          {viewId ? <Button size="small" variant="outlined" onClick={() => setViewId(null)}>返回最近</Button> : null}
          <Button size="small" variant="contained" startIcon={running ? <CircularProgress size={14} color="inherit" /> : <PlayArrow />}
            disabled={running} onClick={run}>{running ? '自检中…' : '立即自检'}</Button>
        </div>
        {msg && <Alert severity={msg.includes('失败') ? 'error' : 'success'} sx={{ mt: 1, py: 0.25 }} onClose={() => setMsg('')}>{msg}</Alert>}
        {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
      </div>

      {loading && !data && <div className="dash-card" style={{ padding: 24, textAlign: 'center' }}><CircularProgress size={22} /></div>}

      <div className="selfcheck-layout">
        <aside className="selfcheck-runs">
          <div className="selfcheck-runs-head">运行记录 <span>{data?.history?.length ?? 0}</span></div>
          {data?.history?.length ? data.history.map((r) => (
            <button key={r.id} type="button"
              className={`selfcheck-run-item${latest?.id === r.id ? ' active' : ''}`}
              onClick={() => setViewId(r.id === data.history[0]?.id ? null : r.id)}>
              <span className="selfcheck-run-time">{fmt(r.started_at)}</span>
              <span className={`selfcheck-run-status s-${r.status}`}>{RUN_ST[r.status]?.t ?? r.status}</span>
              <span className="selfcheck-run-meta">通过 {r.passed} · 警告 {r.warned} · 失败 {r.failed} · {r.duration_ms}ms</span>
            </button>
          )) : <div className="selfcheck-runs-empty">暂无运行记录</div>}
        </aside>
        <div className="selfcheck-main">
        {latest ? (
          <div className="dash-card selfcheck-main-card" style={{ margin: 0 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
            <Select size="small" value={status} onChange={(e) => setStatus(e.target.value as any)} sx={{ height: 30, fontSize: 12.5, minWidth: 110 }}>
              <MenuItem value="all">全部状态</MenuItem>
              <MenuItem value="fail">失败</MenuItem>
              <MenuItem value="warn">警告</MenuItem>
              <MenuItem value="pass">通过</MenuItem>
              <MenuItem value="skip">跳过</MenuItem>
            </Select>
            <Select size="small" value={cat} onChange={(e) => setCat(e.target.value)} sx={{ height: 30, fontSize: 12.5, minWidth: 130 }}>
              <MenuItem value="all">全部分类</MenuItem>
              {cats.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
            </Select>
            <TextField size="small" placeholder="搜索检查项 / 详情" value={q} onChange={(e) => setQ(e.target.value)}
              sx={{ width: 190, '& .MuiInputBase-root': { height: 30, fontSize: 12.5 } }} />
            <span style={{ fontSize: 12, color: '#8a94a3' }}>显示 {shown.length} / {items.length} 项</span>
            <span style={{ flex: 1 }} />
            {[
              ['通过', latest.passed, '#2e7d5b'], ['警告', latest.warned, '#9a6200'],
              ['失败', latest.failed, '#b23a3a'], ['跳过', latest.skipped, '#6b7788'],
            ].map(([t, v, c]) => (
              <span key={String(t)} style={{ fontSize: 12, color: '#5f6b7a', whiteSpace: 'nowrap' }}>
                {t} <b style={{ color: c as string, fontSize: 15 }}>{v as number}</b>
              </span>
            ))}
          </div>

          <TableContainer className="ins-table-wrap" sx={{ border: '1px solid #d5dce6', borderRadius: 0, flex: 1, minHeight: 0 }}>
            <Table size="small" stickyHeader sx={{ '& th, & td': { border: '1px solid #d5dce6', fontSize: 12.5, py: 0.55, px: 0.75, verticalAlign: 'middle', whiteSpace: 'nowrap', textAlign: 'left' }, '& td': { color: '#3b4656' }, minWidth: 1100, '& th': { bgcolor: '#eef2f8', fontWeight: 600, color: '#3b4656', borderBottom: '1px solid #c0cad6' } }}>
              <TableHead>
                <TableRow>
                  <TableCell width={86}>分类</TableCell>
                  <TableCell width={200}>检查项</TableCell>
                  <TableCell width={64}>状态</TableCell>
                  <TableCell width={78}>异常明细</TableCell>
                  <TableCell width={52}>级别</TableCell>
                  <TableCell width={62}>耗时</TableCell>
                  <TableCell>详情</TableCell>
                  <TableCell width={240}>建议</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {shown.map((x) => (
                  <TableRow key={x.key} hover sx={x.status === 'fail' ? { bgcolor: '#fff6f6' } : x.status === 'warn' ? { bgcolor: '#fffdf5' } : undefined}>
                    <TableCell>{x.category}</TableCell>
                    <TableCell>{x.title}</TableCell>
                    <TableCell><Chip size="small" color={ST[x.status].c} label={ST[x.status].t} sx={{ height: 20, fontSize: 11 }} /></TableCell>
                    <TableCell>
                      {(x.status === 'warn' || x.status === 'fail')
                        ? <Button size="small" onClick={() => setDetailItem(x)} sx={{ textTransform: 'none', minWidth: 0, px: 0.5 }}>查看{x.details?.length ? `（${x.details.length}）` : ''}</Button>
                        : <span style={{ color: '#b8c0cc' }}>—</span>}
                    </TableCell>
                    <TableCell><span style={{ fontSize: 11, color: x.severity === 'P0' ? '#b23a3a' : x.severity === 'P1' ? '#9a6200' : '#6b7788' }}>{x.severity}</span></TableCell>
                    <TableCell>{x.durationMs}ms</TableCell>
                    <TableCell sx={{ color: '#4a5563', whiteSpace: 'pre-wrap' }}>{x.detail || '—'}</TableCell>
                    <TableCell sx={{ color: '#8a6d3b', whiteSpace: 'pre-wrap' }}>{x.suggestion || '—'}</TableCell>
                  </TableRow>
                ))}
                {shown.length === 0 && <TableRow><TableCell colSpan={8} align="center" sx={{ py: 3, color: '#8a94a3' }}>没有符合条件的检查项</TableCell></TableRow>}
              </TableBody>
            </Table>
          </TableContainer>
        </div>
        ) : (
          <div className="dash-card" style={{ margin: 0, padding: 24, color: '#8a94a3', textAlign: 'center' }}>
            还没有运行记录，点右上角「立即自检」开始。
          </div>
        )}
        </div>
      </div>

      <Dialog open={!!detailItem} onClose={() => setDetailItem(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 700, color: '#2f3a4a', pr: 6 }}>
          {detailItem?.title}
          <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: '#8a94a3' }}>{detailItem?.category} · {detailItem?.severity}</span>
        </DialogTitle>
        <DialogContent dividers>
          {detailItem ? (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <Chip size="small" color={ST[detailItem.status].c} label={ST[detailItem.status].t} sx={{ height: 20, fontSize: 11 }} />
                <span style={{ fontSize: 12, color: '#4a5563' }}>{detailItem.detail}</span>
              </div>
              {detailItem.suggestion && <Alert severity="warning" sx={{ py: 0.25, mb: 1, fontSize: 12 }}>{detailItem.suggestion}</Alert>}
              {detailItem.details?.length ? (
                <TableContainer sx={{ border: '1px solid #d5dce6', borderRadius: 0, maxHeight: '52vh' }}>
                  <Table size="small" stickyHeader sx={{ '& th, & td': { border: '1px solid #d5dce6', fontSize: 12, py: 0.5, px: 0.75 }, '& th': { bgcolor: '#e9eff8', fontWeight: 600, color: '#4c5a6d' } }}>
                    <TableHead><TableRow>
                      <TableCell width={48} align="center">序号</TableCell>
                      <TableCell>内容</TableCell>
                      <TableCell>补充</TableCell>
                    </TableRow></TableHead>
                    <TableBody>
                      {detailItem.details.map((d, i) => (
                        <TableRow key={i} hover>
                          <TableCell align="center">{i + 1}</TableCell>
                          <TableCell>{d.label}</TableCell>
                          <TableCell sx={{ color: '#6b7788' }}>{d.extra || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : (
                <Alert severity="info" sx={{ py: 0.25, fontSize: 12 }}>该项没有逐条明细，请参考上面的检查详情和建议。</Alert>
              )}
            </>
          ) : null}
        </DialogContent>
        <DialogActions><Button size="small" onClick={() => setDetailItem(null)}>关闭</Button></DialogActions>
      </Dialog>
    </div>
  );
}
