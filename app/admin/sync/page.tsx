'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogContentText,
  DialogTitle, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import DrawBalls from '@/components/DrawBalls';

type Cat = 'new' | 'changed' | 'fix' | 'same' | 'error';
type Item = {
  category: Cat;
  up: { key: string; issue: string; date: string; numbers: number[]; warnings: string[]; error?: string };
  db: null | { numbers: number[]; status: number; draw_date: string };
  fields: string[];
};
type Cmp = { items: Item[]; summary: Record<string, number>; upstreamCount: number; fetchedMs: number };
type Host = { name: string; url: string; ok: boolean; http: number; ms: number; latest: string | null; error?: string; checkedAt: string };

const LABEL: Record<Cat, string> = { new: '新增', changed: '有差异', fix: '异常待修复', same: '一致', error: '无法入库' };
const COLOR: Record<Cat, 'success' | 'warning' | 'info' | 'default' | 'error'> = {
  new: 'info', changed: 'warning', fix: 'error', same: 'default', error: 'error',
};
const DEFAULT_SELECT: Cat[] = ['new', 'changed', 'fix'];

async function api<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
  return j as T;
}

export default function SyncPage() {
  const [cmp, setCmp] = useState<Cmp | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [hosts, setHosts] = useState<Host[] | null>(null);
  const [results, setResults] = useState<{ key: string; ok: boolean; action?: string; message: string }[] | null>(null);
  const [recent, setRecent] = useState<any[]>([]);
  const [recentErr, setRecentErr] = useState('');
  // 上游不可用时的兜底：本地 JSON 文件导入（先 dryRun 预览再确认写入）
  const [fileRecs, setFileRecs] = useState<any[] | null>(null);
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setMsg(null); setFileRecs(null);
    try {
      const parsed = JSON.parse(await f.text());
      const records = Array.isArray(parsed) ? parsed : (parsed?.data ?? parsed?.list);
      if (!Array.isArray(records) || !records.length) throw new Error('文件里没有记录数组（支持 [...] 或 {data:[...]} / {list:[...]}）');
      const dry = await api<any>('/api/admin/draws/import', { records, dryRun: true });
      setFileRecs(records); setFileName(f.name);
      setMsg({ type: 'info', text: `本地文件 ${f.name}：${records.length} 条，预览 ${JSON.stringify(dry).slice(0, 160)}。点「确认写入」入库。` });
    } catch (err) { setMsg({ type: 'error', text: `本地文件解析/预览失败：${(err as Error).message}` }); }
  }

  async function confirmFileImport() {
    if (!fileRecs) return;
    setBusy('file'); setMsg(null);
    try {
      const r = await api<any>('/api/admin/draws/import', { records: fileRecs, overwrite: false });
      setMsg({ type: 'success', text: `本地导入完成：${JSON.stringify(r).slice(0, 160)}` });
      setFileRecs(null); setFileName('');
      await loadRecent();
    } catch (err) { setMsg({ type: 'error', text: `本地导入失败：${(err as Error).message}` }); }
    finally { setBusy(null); }
  }

  const loadRecent = useCallback(async () => {
    try {
      const r = await api<{ recent: any[] }>('/api/draws/latest');
      setRecent(r.recent ?? []);
      setRecentErr('');
    } catch (e) {
      setRecentErr((e as Error).message);
    }
  }, []);

  useEffect(() => { void loadRecent(); }, [loadRecent]);

  async function compare() {
    setBusy('compare'); setMsg(null); setResults(null);
    try {
      const r = await api<Cmp>('/api/admin/sync/compare', { count: 50 });
      setCmp(r);
      setPicked(new Set(r.items.filter((i) => DEFAULT_SELECT.includes(i.category)).map((i) => i.up.key)));
      setMsg({ type: 'info', text: `已拉取上游 ${r.upstreamCount} 条（${r.fetchedMs} ms），请核对后再写入。` });
    } catch (e) { setMsg({ type: 'error', text: `拉取失败：${(e as Error).message}` }); }
    finally { setBusy(null); }
  }

  async function checkHosts() {
    setBusy('health');
    try { setHosts((await api<{ hosts: Host[] }>('/api/admin/sync/health')).hosts); }
    catch (e) { setMsg({ type: 'error', text: `地址检查失败：${(e as Error).message}` }); }
    finally { setBusy(null); }
  }

  async function apply() {
    setConfirmOpen(false); setBusy('apply');
    try {
      const r = await api<{ results: { key: string; ok: boolean; action?: string; message: string }[] }>(
        '/api/admin/sync/apply', { keys: [...picked] });
      setResults(r.results);
      const ok = r.results.filter((x) => x.ok && x.action !== '跳过').length;
      setMsg({ type: 'success', text: `写入完成：成功 ${ok} 期。` });
      await compare();
      await loadRecent();
    } catch (e) { setMsg({ type: 'error', text: `写入失败（已回滚）：${(e as Error).message}` }); }
    finally { setBusy(null); }
  }

  const toggle = (key: string) => setPicked((p) => {
    const n = new Set(p); n.has(key) ? n.delete(key) : n.add(key); return n;
  });
  const writable = (i: Item) => i.category === 'new' || i.category === 'changed' || i.category === 'fix';
  const shown = cmp ? cmp.items.filter((i) => i.category !== 'same') : [];
  const half = Math.ceil(recent.length / 2);
  const recentLeft = recent.slice(0, half);
  const recentRight = recent.slice(half);

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, width: '100%' }}>
      <Typography variant="h5" sx={{ mb: 2, fontWeight: 600 }}>数据更新与同步</Typography>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
        <Button variant="contained" onClick={compare} disabled={!!busy}>
          {busy === 'compare' ? '拉取中…' : '拉取近 50 期并对比'}
        </Button>
        <Button variant="outlined" onClick={checkHosts} disabled={!!busy}>
          {busy === 'health' ? '检查中…' : '检查上游地址'}
        </Button>
        <Button color="primary" variant="contained" disabled={!cmp || picked.size === 0 || !!busy}
          onClick={() => setConfirmOpen(true)}>
          确认写入所选（{picked.size}）
        </Button>
        <Button variant="outlined" disabled={!!busy} onClick={() => fileRef.current?.click()}>
          本地 JSON 导入（上游不可用兜底）
        </Button>
        {fileRecs && (
          <>
            <Button variant="contained" color="success" disabled={!!busy} onClick={confirmFileImport}>
              {busy === 'file' ? '写入中…' : `确认写入 ${fileRecs.length} 条（${fileName}）`}
            </Button>
            <Button variant="text" disabled={!!busy} onClick={() => { setFileRecs(null); setFileName(''); }}>取消</Button>
          </>
        )}
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onFile} />
      </Stack>

      {msg && <Alert severity={msg.type} sx={{ mb: 2 }}>{msg.text}</Alert>}

      {cmp && (
        <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap' }}>
          {(['new', 'changed', 'fix', 'same', 'error'] as Cat[]).map((c) => (
            <Chip key={c} label={`${LABEL[c]} ${cmp.summary[c] ?? 0}`} color={COLOR[c]} variant="outlined" />
          ))}
        </Stack>
      )}

      {cmp && (
        <Paper variant="outlined" sx={{ mb: 3, overflow: 'auto', maxHeight: 'clamp(280px, 55vh, 900px)' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox" />
                <TableCell>期数</TableCell>
                <TableCell>日期</TableCell>
                <TableCell>类别</TableCell>
                <TableCell>上游号码</TableCell>
                <TableCell>数据库号码</TableCell>
                <TableCell>差异字段</TableCell>
                <TableCell>提示</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.length === 0 && (
                <TableRow><TableCell colSpan={8} align="center">与数据库完全一致，无需写入</TableCell></TableRow>
              )}
              {shown.map((i) => (
                <TableRow key={i.up.key} hover>
                  <TableCell padding="checkbox">
                    <Checkbox size="small" disabled={!writable(i)} checked={picked.has(i.up.key)}
                      onChange={() => toggle(i.up.key)} />
                  </TableCell>
                  <TableCell>{i.up.issue}</TableCell>
                  <TableCell>{i.up.date}</TableCell>
                  <TableCell><Chip size="small" label={LABEL[i.category]} color={COLOR[i.category]} /></TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{i.up.numbers.map((n) => String(n).padStart(2, '0')).join(' ')}</TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>
                    {i.db ? i.db.numbers.map((n) => String(n).padStart(2, '0')).join(' ') : '—'}
                  </TableCell>
                  <TableCell>{i.fields.join('、') || '—'}</TableCell>
                  <TableCell sx={{ color: 'text.secondary', fontSize: 12 }}>
                    {[i.up.error, ...i.up.warnings].filter(Boolean).join('；') || '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      )}

      {results && (
        <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
          <Typography sx={{ fontWeight: 600, mb: 1 }}>写入结果</Typography>
          {results.map((r) => (
            <Typography key={r.key} variant="body2" color={r.ok ? 'text.primary' : 'error'}>
              {r.key}：{r.action ?? ''} {r.message}
            </Typography>
          ))}
        </Paper>
      )}

      <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
        <Typography sx={{ fontWeight: 600, mb: 1 }}>上游地址检查</Typography>
        {!hosts && <Typography variant="body2" color="text.secondary">点击“检查上游地址”查看各地址状态（只读）。</Typography>}
        {hosts && hosts.map((h) => (
          <Typography key={h.url} variant="body2" sx={{ mb: 0.5 }}>
            <Chip size="small" label={h.ok ? '可用' : '不可用'} color={h.ok ? 'success' : 'error'} sx={{ mr: 1 }} />
            {h.name}：{h.url}
            {h.ok ? `（${h.ms} ms，最新 ${h.latest}）` : `（${h.error ?? `HTTP ${h.http}`}）`}
          </Typography>
        ))}
      </Paper>

      <Box>
        <Typography sx={{ fontWeight: 600, fontSize: 15, mb: 1 }}>最近开奖（最近 10 期）</Typography>
        {recent.length > 0 ? (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2 }}>
            {[recentLeft, recentRight].map((rows, idx) => (
              <Paper key={idx} variant="outlined" sx={{ overflow: 'auto' }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>期号</TableCell>
                      <TableCell>开奖日期</TableCell>
                      <TableCell>开奖号码</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.id} hover>
                        <TableCell>{r.issue_number}</TableCell>
                        <TableCell>{r.draw_date}</TableCell>
                        <TableCell><DrawBalls d={r} /></TableCell>
                      </TableRow>
                    ))}
                    {rows.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={3} align="center" sx={{ color: 'text.secondary', py: 2 }}>无数据</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </Paper>
            ))}
          </Box>
        ) : (
          <Paper variant="outlined" sx={{ p: 2, textAlign: 'center', color: 'text.secondary', fontSize: 13 }}>
            {recentErr ? `加载失败：${recentErr}` : '加载中…'}
          </Paper>
        )}
      </Box>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)}>
        <DialogTitle>确认写入数据库？</DialogTitle>
        <DialogContent>
          <DialogContentText>
            将写入 {picked.size} 期（新增 / 更新 / 修复异常）。服务端会重新拉取并比对，只写入所选期。
            写入在一个事务中完成，失败会整体回滚。
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)}>取消</Button>
          <Button variant="contained" onClick={apply}>确认写入</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
