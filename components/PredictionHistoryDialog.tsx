'use client';
// 预测历史弹窗：左侧月份目录，右侧该月预测明细（从旧到新）。
// 列：序号 / 时间 / 期号 / 开奖结果 / 预测内容 / 结果 / 被杀 / 最大连中 / 最大连断（截至该期）。
import { useEffect, useState } from 'react';
import {
  Alert, Box, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Table, TableBody, TableCell,
  TableHead, TableRow, Tooltip,
} from '@mui/material';
import Close from '@mui/icons-material/Close';
import { useApi } from '@/components/useApi';
import { SOFT_HEX } from '@/lib/util';
import { isPlaceholderContent } from '@/lib/predictionValidate';

type Data = {
  platformId: number; channel: string | null; month: string | null;
  months: { month: string; count: number }[];
  rows: {
    id: number; date: string; issue: string | null; content: string | null; killed: string | null; hit: string | null;
    maxHit: number; maxMiss: number;
    draw: { num: string; zodiac: string | null; wuxing: string | null; color: string | null } | null;
  }[];
};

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
  useEffect(() => { setMonth(''); }, [open, platformId, channelName]);

  const qs = new URLSearchParams();
  if (platformId) qs.set('platformId', String(platformId));
  if (channelName) qs.set('channel', channelName);
  if (month) qs.set('month', month);
  const url = open && platformId ? `/api/predictions/history?${qs}` : null;
  const { data, loading, error } = useApi<Data>(url);

  const title = [platformName, channelName].filter(Boolean).join(' · ') || '预测历史';
  const rows = data?.rows ?? [];
  const selMonth = data?.month ?? '';

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pr: 5, fontSize: 15, fontWeight: 700, color: '#2f3a4a' }}>
        {title}
        <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: '#8a94a3' }}>历史预测内容</span>
        <IconButton size="small" onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
          <Close fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 1.25 }}>
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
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
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.length === 0 && (
                    <TableRow><TableCell colSpan={9} align="center" sx={{ color: '#8a94a3', py: 3 }}>该月暂无预测记录</TableCell></TableRow>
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
  );
}
