'use client';
// 预测历史弹窗：左侧月份目录，右侧该月预测明细（从旧到新）。
// 列：序号 / 时间 / 期号 / 开奖结果 / 预测内容 / 结果 / 被杀 / 最大连中 / 最大连断（截至该期）。
import { useEffect, useState, type ReactNode } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Table, TableBody, TableCell,
  TableHead, TableRow, TextField, Tooltip,
} from '@mui/material';
import Close from '@mui/icons-material/Close';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import { SOFT_HEX } from '@/lib/util';
import { isPlaceholderContent } from '@/lib/predictionValidate';

type Data = {
  platformId: number; channel: string | null; month: string | null;
  platformName: string | null; platformUrl: string | null; platformUrlDisplay: string | null;
  months: { month: string; count: number }[];
  rows: {
    id: number; date: string; issue: string | null; content: string | null; killed: string | null; hit: string | null;
    type: string; platform: string; urlDisplay: string | null; urlTarget: string | null;
    maxHit: number; maxMiss: number;
    draw: { num: string; zodiac: string | null; wuxing: string | null; color: string | null } | null;
  }[];
};

function FormRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '82px minmax(0, 1fr)', gap: 10, alignItems: 'start' }}>
      <span style={{ fontSize: 12.5, color: '#5b6673', textAlign: 'right', lineHeight: '32px' }}>{label}</span>
      <div style={{ minWidth: 0, fontSize: 12.5, color: '#2f3a4a', lineHeight: '32px' }}>{children}</div>
    </div>
  );
}

export default function PredictionHistoryDialog({
  open, onClose, platformId, platformName, channelName,
}: {
  open: boolean;
  onClose: () => void;
  platformId: number | null;
  platformName?: string | null;
  channelName?: string | null;
}) {
  const [month, setMonth] = useState('');
  const [tick, setTick] = useState(0);
  const [entry, setEntry] = useState<Data['rows'][number] | null>(null);
  const [entryContent, setEntryContent] = useState('');
  const [entryErr, setEntryErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const { permissions } = useAuth();
  const canEdit = permissions.includes('admin.predictions') && permissions.includes('admin.predictions.edit');
  useEffect(() => { setMonth(''); }, [open, platformId, channelName]);
  useEffect(() => {
    if (!open) { setEntry(null); setEntryErr(''); setNotice(''); }
  }, [open]);
  const openEntry = (r: Data['rows'][number]) => {
    setEntry(r);
    setEntryContent('');
    setEntryErr('');
    setNotice('');
  };
  const saveEntry = async () => {
    if (!entry || saving) return;
    const content = entryContent.trim();
    if (!content) { setEntryErr('请填写预测内容'); return; }
    setSaving(true);
    setEntryErr('');
    try {
      const r = await fetch('/api/admin/predictions/quick-entry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: entry.id, content,
          platformName: entry.platform, issue: entry.issue,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setEntryErr(d.error || '保存失败'); return; }
      setEntry(null);
      setNotice(`已录入：${d.content}（${d.hit}）`);
      setTick((t) => t + 1);
    } catch (e) {
      setEntryErr(String(e));
    } finally {
      setSaving(false);
    }
  };

  const qs = new URLSearchParams();
  if (platformId) qs.set('platformId', String(platformId));
  if (channelName) qs.set('channel', channelName);
  if (month) qs.set('month', month);
  const url = open && platformId ? `/api/predictions/history?${qs}${tick ? `&t=${tick}` : ''}` : null;
  const { data, loading, error } = useApi<Data>(url);

  const title = [platformName, channelName].filter(Boolean).join(' · ') || '预测历史';
  const rows = data?.rows ?? [];
  const selMonth = data?.month ?? '';

  return (
    <>
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle sx={{ pr: 5, fontSize: 15, fontWeight: 700, color: '#2f3a4a' }}>
        {title}
        <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: '#8a94a3' }}>历史预测内容</span>
        <IconButton size="small" onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
          <Close fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 1.25 }}>
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
        {notice && <Alert severity="success" sx={{ mb: 1 }} onClose={() => setNotice('')}>{notice}</Alert>}
        {loading && !data && <Box sx={{ py: 4, textAlign: 'center' }}><CircularProgress size={22} /></Box>}
        {data && (
          <Box sx={{ display: 'flex', gap: 1.25, flexDirection: { xs: 'column', sm: 'row' }, minHeight: 320 }}>
            {/* 左侧月份（沿用预测数据录入的时间轴样式） */}
            <Box className="side-nav pe-nav" style={{ position: 'static', top: 'auto' }} sx={{
              width: { xs: '100%', sm: 140 }, flex: 'none',
              maxHeight: { xs: 140, sm: '62vh' }, p: 0.5,
            }}>
              {data.months.length === 0 && <Box sx={{ p: 1, fontSize: 12, color: '#8a94a3' }}>暂无记录</Box>}
              {data.months.map((m) => {
                const on = m.month === selMonth;
                return (
                  <button key={m.month} type="button" className={`sn-item pe-day${on ? ' active' : ''}`} onClick={() => setMonth(m.month)}>
                    <span className="pe-d">{m.month}</span>
                    <b>{m.count}</b>
                  </button>
                );
              })}
            </Box>

            {/* 右侧明细 */}
            <Box sx={{ flex: 1, minWidth: 0, border: '1px solid #e5e9ef', borderRadius: 1, overflow: 'auto', maxHeight: '62vh' }}>
              <Table size="small" stickyHeader sx={{ '& th, & td': { fontSize: 12, py: 0.25, px: 0.75, whiteSpace: 'nowrap', borderColor: '#9aa0a6' }, '& th': { bgcolor: '#eef3fa', fontWeight: 600, color: '#3b4656' } }}>
                <TableHead>
                  <TableRow>
                    <TableCell width={40} align="center">序号</TableCell>
                    <TableCell width={88}>时间</TableCell>
                    <TableCell width={60}>期号</TableCell>
                    <TableCell width={140}>开奖结果</TableCell>
                    <TableCell width={160}>预测内容</TableCell>
                    <TableCell width={64} align="center">结果</TableCell>
                    <TableCell width={150}>被杀</TableCell>
                    <TableCell width={60} align="center">最大连中</TableCell>
                    <TableCell width={60} align="center">最大连断</TableCell>
                    <TableCell width={64} align="center">操作</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.length === 0 && (
                    <TableRow><TableCell colSpan={10} align="center" sx={{ color: '#8a94a3', py: 3 }}>该月暂无预测记录</TableCell></TableRow>
                  )}
                  {rows.map((r, i) => {
                    const skip = isPlaceholderContent(r.content);
                    return (
                    <TableRow key={r.id} hover>
                      <TableCell align="center" sx={{ color: '#6b7788' }}>{i + 1}</TableCell>
                      <TableCell>{r.date}</TableCell>
                      <TableCell>{r.issue ? `${r.issue} 期` : '—'}</TableCell>
                      <TableCell>
                        {r.draw ? (() => {
                          const c = SOFT_HEX[r.draw.color ?? ''] ?? { bg: '#dfe3e8', fg: '#3b4656' };
                          return (
                            <span className="pick-ball" style={{ background: c.bg, color: c.fg, width: 26, height: 26 }}>
                              <b>{r.draw.num}</b>
                              <small>{r.draw.zodiac ?? '—'}{r.draw.wuxing ? `·${r.draw.wuxing}` : ''}</small>
                            </span>
                          );
                        })() : '—'}
                      </TableCell>
                      <TableCell title={r.content ?? ''} sx={{
                        width: 160, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', color: skip ? '#9aa5b1' : '#4a5563',
                        fontStyle: skip ? 'italic' : undefined,
                        bgcolor: !skip && r.hit === '未命中' ? '#d9d9d9' : undefined,
                      }}>{r.content || '—'}</TableCell>
                      <TableCell align="center" sx={{
                        bgcolor: skip ? '#f1f3f7' : r.hit === '命中' ? '#b7df8a' : r.hit === '未命中' ? '#ffb2b2' : '#ffe9a8',
                        color: skip ? '#6b7788' : '#4a5563',
                        fontWeight: 400,
                      }}>{skip ? '不计' : (r.hit || '—')}</TableCell>
                      <TableCell title={r.killed ?? ''} sx={{ width: 150, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', color: '#6b7788' }}>{r.killed || '—'}</TableCell>
                      <TableCell align="center">
                        <Tooltip title="截至该期的历史最大连中"><span>{r.maxHit}</span></Tooltip>
                      </TableCell>
                      <TableCell align="center">
                        <Tooltip title="截至该期的历史最大连断"><span>{r.maxMiss}</span></Tooltip>
                      </TableCell>
                      <TableCell align="center">
                        {skip ? (
                          canEdit ? (
                            <Button size="small" variant="text" onClick={() => openEntry(r)}
                              sx={{ minWidth: 0, px: 0.75, fontSize: 11.5, textTransform: 'none' }}>录入</Button>
                          ) : (
                            <Tooltip title="需要预测录入/编辑权限"><span style={{ color: '#9aa5b1' }}>—</span></Tooltip>
                          )
                        ) : <span style={{ color: '#b0b8c4' }}>—</span>}
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Box>
          </Box>
        )}
      </DialogContent>
    </Dialog>

    <Dialog open={!!entry} onClose={() => { if (!saving) setEntry(null); }} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: 15, fontWeight: 700, color: '#2f3a4a' }}>快捷录入预测</DialogTitle>
      <DialogContent dividers>
        {entry && (() => {
          const url = data?.platformUrl || data?.platformUrlDisplay || entry.urlTarget || entry.urlDisplay || '';
          const href = /^https?:\/\//i.test(url) ? url : '';
          return (
            <Box sx={{ display: 'grid', gap: 1.5, pt: 0.5 }}>
              <FormRow label="URL 地址">
                {url ? (
                  href ? (
                    <a href={href} target="_blank" rel="noreferrer"
                      style={{ color: '#2f5fa8', textDecoration: 'underline', wordBreak: 'break-all', lineHeight: 1.6 }}>
                      {url}
                    </a>
                  ) : <span style={{ wordBreak: 'break-all', lineHeight: 1.6 }}>{url}</span>
                ) : <span style={{ color: '#9aa5b1' }}>—</span>}
              </FormRow>
              <FormRow label="平台名称">{entry.platform || platformName || data?.platformName || '—'}</FormRow>
              <FormRow label="栏目名称">{channelName || data?.channel || '—'}</FormRow>
              <FormRow label="期数">{entry.issue ? `${entry.issue} 期` : '—'}</FormRow>
              <FormRow label="预测内容">
                <TextField size="small" fullWidth value={entryContent}
                  onChange={(e) => { setEntryContent(e.target.value); setEntryErr(''); }}
                  multiline minRows={2} autoFocus placeholder={`请输入${entry.type}预测内容`}
                  helperText={`类型：${entry.type}；保存后自动重算结果`} />
              </FormRow>
              {entryErr && <Alert severity="error">{entryErr}</Alert>}
            </Box>
          );
        })()}
      </DialogContent>
      <DialogActions>
        <Button size="small" onClick={() => setEntry(null)} disabled={saving}>取消</Button>
        <Button size="small" variant="contained" onClick={() => void saveEntry()} disabled={saving || !entryContent.trim()}
          startIcon={saving ? <CircularProgress size={14} /> : undefined}>{saving ? '保存中…' : '保存'}</Button>
      </DialogActions>
    </Dialog>
    </>
  );
}
