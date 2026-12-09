'use client';
// 挂起区 Tab：布局复刻「平台预测」（app/platform/monthly/page.tsx 同款宽表）
// 行 = 期号（挂起的预测等开奖数据，开奖四列留空即语义）；列 = 栏目（预测X肖 | 结果 | 被杀生肖）
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Tooltip, Typography } from '@mui/material';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import PlatformTypeTabs, { FOCUS_TAB } from '@/components/PlatformTypeTabs';
import { HEAD_COLORS, PLATFORM_TYPE_TABS } from '@/lib/platform';

const C = { line: '#e5e9ef', muted: '#8a94a3' };

// 左侧固定列宽：序号/年份/期数/时间 | 开奖四列 | 中/死
const PW = [40, 60, 50, 70, 44, 48, 40, 40, 38, 38];
const PLEFT = PW.map((_, i) => PW.slice(0, i).reduce((a, b) => a + b, 0));
const PSUM_LEFT = PW.slice(0, 4).reduce((a, b) => a + b, 0);
const PSUM6 = PW.slice(4).reduce((a, b) => a + b, 0);
const PR1 = 30, PR2 = 26, PR3 = 30;
const PT = '2px solid #3a3a3a';
const PTHIN = '1px solid #9a9a9a';
const P_RIGHT_EDGE = new Set([3, 7, 9]);

type PendingBlock = {
  type: string;
  channels: { platform: string; channel: string; remark: string | null; url: string | null; urlTarget?: string | null }[];
  cells: Record<string, [string, string, string]>;
};
export type PendingData = {
  sheetCounts: Record<string, number>;
  sheet: string;
  group?: string;
  type?: string;
  focusCount?: number;
  typeCounts?: Record<string, number>;
  groupCount?: number;
  blocks: PendingBlock[];
  issues: { key: string; year: number; issue: number; date: string | null; dateEstimated?: boolean }[];
  readyIssues?: string[];
  waiting: number;
  flushedTotal: number;
};

function PendingGrid({ data, pinned }: { data: PendingData; pinned: boolean }) {
  const slc = pinned ? 'sl' : undefined;
  const leftOf = (i: number) => (pinned ? PLEFT[i] : undefined);
  const cols = data.blocks.flatMap((b) => b.channels.map((c, gi) => ({ ...c, block: b, gi, label: b.type })));
  const sl = (i: number, extra: React.CSSProperties = {}): React.CSSProperties => ({
    left: leftOf(i), minWidth: PW[i], width: PW[i], maxWidth: PW[i], boxSizing: 'border-box', padding: 0, overflow: 'hidden',
    ...(i === 0 ? { borderLeft: PT } : {}), ...(P_RIGHT_EDGE.has(i) ? { borderRight: PT } : {}), ...extra,
  });
  const GRAY = '#d9d9d9';
  const lastIdx = data.issues.length - 1;

  return (
    <div className="ins-card">
      <div className="pf-scroll">
        <table className="pf-tb pf-grid">
          <thead>
            <tr>
              <th className={slc} colSpan={4} rowSpan={2} style={{ left: leftOf(0), top: 0, minWidth: PSUM_LEFT, background: GRAY, fontSize: 15, boxSizing: 'border-box', padding: 0, borderTop: PT, borderLeft: PT, borderRight: PT, borderBottom: PTHIN }}>
                {data.sheet}（挂起中 {data.groupCount ?? data.issues.length} 条 · {data.issues.length} 期）
              </th>
              <th className={slc} colSpan={6} rowSpan={2} style={{ left: leftOf(4), top: 0, minWidth: PSUM6, background: GRAY, fontSize: 15, boxSizing: 'border-box', padding: 0, borderTop: PT, borderRight: PT, borderBottom: PTHIN }}>
                开奖（等开奖数据同步后自动出结果）
              </th>
              {cols.map((c, i) => (
                <th key={i} colSpan={3} style={{ top: 0, height: PR1, background: GRAY, color: '#222', textAlign: 'left', padding: '0 10px', borderTop: PT, borderRight: PT, borderBottom: PTHIN }}>
                  【{String(i + 1).padStart(2, '0')}】{c.platform}{c.channel ? `->${c.channel}` : ''}
                </th>
              ))}
            </tr>
            <tr>
              {cols.map((c, i) => (
                <th key={i} colSpan={3} style={{ top: PR1, height: PR2, background: GRAY, textAlign: 'left', padding: '0 10px', fontWeight: 400, borderRight: PT, borderBottom: PTHIN }}>
                  {(() => {
                    const text = `${c.remark ? `（${c.remark}）` : ''}${c.url ?? ''}`;
                    const href = c.urlTarget || (c.url && /^https?:\/\//i.test(c.url) ? c.url : null);
                    return href
                      ? <a className="pf-url" href={href} target="_blank" rel="noopener noreferrer" title={text} onClick={(e) => e.stopPropagation()}>{text}</a>
                      : <div className="pf-url" title={text} style={{ color: '#8a94a3' }}>{text || '—'}</div>;
                  })()}
                </th>
              ))}
            </tr>
            <tr>
              {['序号', '年份', '期数', '时间', '生肖', '波色', '大小', '单双', '中', '死'].map((t, i) => (
                <th key={t} className={slc} style={sl(i, {
                  top: PR1 + PR2, height: PR3, borderBottom: PT,
                  background: i < 4 ? '#bfe38a' : i < 8 ? '#b6a5f0' : i === 8 ? '#d2ee9a' : '#ffc4cc',
                  color: '#222',
                })}>{t}</th>
              ))}
              {cols.map((c, i) => {
                const bg = HEAD_COLORS[c.gi % HEAD_COLORS.length];
                const hs = { top: PR1 + PR2, height: PR3, background: bg, borderBottom: PT } as const;
                return [
                  <th key={`a${i}`} style={hs}>预测{c.label}</th>,
                  <th key={`b${i}`} style={hs}>{c.label}结果</th>,
                  <th key={`c${i}`} style={{ ...hs, borderRight: PT }}>被杀生肖</th>,
                ];
              })}
            </tr>
          </thead>
          <tbody>
            {data.issues.map((iss, li) => {
              const bot: React.CSSProperties = li === lastIdx ? { borderBottom: PT } : {};
              return (
                <tr key={iss.key}>
                  <td className={slc} style={sl(0, bot)}>{li + 1}</td>
                  <td className={slc} style={sl(1, bot)}>{iss.year}</td>
                  <td className={slc} style={sl(2, bot)}>{iss.issue}期</td>
                  <td className={slc} style={sl(3, bot)} title={iss.dateEstimated ? '推算日期（该期开奖未入库）' : '开奖日期'}>{iss.date ? `${iss.dateEstimated ? '~' : ''}${iss.date.slice(5)}` : '—'}</td>
                  {/* 开奖四列：挂起 = 该期开奖未入库，留空即语义 */}
                  <td className={slc} style={sl(4, bot)} />
                  <td className={slc} style={sl(5, bot)} />
                  <td className={slc} style={sl(6, bot)} />
                  <td className={slc} style={sl(7, bot)} />
                  <td className={slc} style={sl(8, bot)} />
                  <td className={slc} style={sl(9, bot)} />
                  {cols.map((col, i) => {
                    const c = col.block.cells[`${iss.key}|${col.gi}`];
                    if (!c) return [<td key={`a${i}`} style={bot} />, <td key={`b${i}`} style={bot} />, <td key={`c${i}`} style={{ ...bot, borderRight: PT }} />];
                    return [
                      <td key={`a${i}`} className="pred pending" style={bot}>{c[0]}</td>,
                      <td key={`b${i}`} className="res pending" style={bot}>{c[2]}</td>,
                      <td key={`c${i}`} className="killed" style={{ ...bot, borderRight: PT }}>{c[1]}</td>,
                    ];
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function PendingTab() {
  const { permissions } = useAuth();
  const canRun = permissions.includes('system.autofetch.execute');
  const [groupTab, setGroupTab] = useState(FOCUS_TAB);
  const [pinned, setPinned] = useState(true);
  const [nonce, setNonce] = useState(0);
  const [flushing, setFlushing] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [msg, setMsg] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);
  useEffect(() => {
    try {
      const narrow = window.matchMedia('(max-width: 900px)').matches;
      setPinned(narrow ? false : localStorage.getItem('pf-pin-left') !== '0');
    } catch { /* ignore */ }
  }, []);
  const qs = `?r=${nonce}&group=${encodeURIComponent(groupTab)}`;
  const { data, loading, error } = useApi<PendingData>(`/api/system/autofetch/pending${qs}`);

  const doFlush = async (force = false, scope?: 'today') => {
    if (force) {
      const tip = scope === 'today'
        ? '强制落库：只把预期日期=今天的挂起预测存为「待开奖」记录？'
        : '强制落库：把预期日期≤今天的挂起预测（含今天未开奖、所有来源）存为「待开奖」记录？未来日期不会落库。';
      if (!confirm(tip)) return;
    }
    setFlushing(true); setMsg(null);
    const r = await fetch('/api/system/autofetch/flush', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force, scope }) });
    const d = await r.json().catch(() => ({}));
    setFlushing(false);
    if (!r.ok) { setMsg({ text: d?.error ?? '结算失败', kind: 'error' }); return; }
    setMsg({ text: `${force ? '强制' : ''}结算完成${scope === 'today' ? '（仅今天）' : ''}：待开奖 ${d.settled} 条 · 挂起落库 ${d.flushed} 条`, kind: 'success' });
    setNonce(Date.now());
  };

  const readyCount = data?.readyIssues?.length ?? 0;
  const sheetCount = data?.groupCount ?? data?.issues.length ?? 0;

  // 清空挂起区：只删未落库数据，不动已转正历史 / prediction_record
  const doClear = async (onlySheet?: string) => {
    setClearing(true); setMsg(null);
    const r = await fetch('/api/system/autofetch/pending/clear', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(onlySheet ? { sheet: onlySheet } : {}),
    });
    const d = await r.json().catch(() => ({}));
    setClearing(false);
    if (!r.ok) { setMsg({ text: d?.error ?? '清空失败', kind: 'error' }); return; }
    setClearOpen(false);
    setMsg({ text: `已清空 ${d?.deleted ?? 0} 条挂起数据${onlySheet ? `（来源 ${onlySheet}）` : ''}`, kind: 'success' });
    setNonce(Date.now());
  };

  // 清空非当天挂起：按预期开奖日期判断，只保留今天的数据
  const doClearNotToday = async () => {
    if (!confirm('确认清空「非当天」的未落库挂起数据？\n只保留预期开奖日期为今天的挂起记录，其余全部删除，不可恢复。')) return;
    setClearing(true); setMsg(null);
    const r = await fetch('/api/system/autofetch/pending/clear', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'notToday' }),
    });
    const d = await r.json().catch(() => ({}));
    setClearing(false);
    if (!r.ok) { setMsg({ text: d?.error ?? '清空失败', kind: 'error' }); return; }
    setMsg({ text: `已清空非当天挂起数据 ${d?.deleted ?? 0} 条`, kind: 'success' });
    setNonce(Date.now());
  };

  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.5, flexWrap: 'wrap', p: 1.25, border: `1px solid ${C.line}`, borderRadius: '10px', bgcolor: '#fbfcfe' }}>
        <Chip size="small" color="warning" label={`待开奖数据：${data?.waiting ?? 0} 条`} />
        <Chip size="small" variant="outlined" label={`历史已转正：${data?.flushedTotal ?? 0} 条`} />
        {readyCount > 0 && <Chip size="small" color="success" label={`已有开奖可落库：${readyCount} 期`} />}
        <Box sx={{ flex: 1 }} />
        {canRun && (
          <>
            <Button size="small" variant="outlined" disabled={flushing} onClick={() => doFlush(false)} sx={{ textTransform: 'none', fontSize: 12.5 }}>
              {flushing ? '结算中…' : '结算落库'}
            </Button>
            <Tooltip title="只把预期日期=今天的挂起（含今天未开奖期）按推算日期存为待开奖记录">
              <Button size="small" variant="outlined" color="warning" disabled={flushing} onClick={() => { void doFlush(true, 'today'); }} sx={{ textTransform: 'none', fontSize: 12.5 }}>
                强制落库(今天)
              </Button>
            </Tooltip>
            <Tooltip title="把预期日期≤今天的全部挂起（所有来源）落库；未来日期保留在挂起区">
              <Button size="small" variant="outlined" color="warning" disabled={flushing} onClick={() => { void doFlush(true); }} sx={{ textTransform: 'none', fontSize: 12.5 }}>
                强制落库(所有)
              </Button>
            </Tooltip>
            <Button size="small" variant="outlined" color="error" disabled={flushing || clearing || !data?.waiting}
              onClick={() => setClearOpen(true)} sx={{ textTransform: 'none', fontSize: 12.5 }}>
              清空(所有)
            </Button>
            <Tooltip title="只保留预期开奖日期=今天的挂起数据，删除其它日期的未落库数据">
              <Button size="small" variant="outlined" color="error" disabled={flushing || clearing || !data?.waiting}
                onClick={() => { void doClearNotToday(); }} sx={{ textTransform: 'none', fontSize: 12.5 }}>
                清空(非当天)
              </Button>
            </Tooltip>
          </>
        )}
      </Stack>
      {msg && <Alert severity={msg.kind} sx={{ mb: 1.5 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <Typography sx={{ fontSize: 12, color: C.muted, mb: 1 }}>
        挂起 = 预测已保存但对应期开奖数据未入库；补齐开奖数据后点「结算落库」（或下一轮保存自动转正）。标绿期号 = 已有开奖、可立即落库。
      </Typography>

      <div className="ref-card">
        <div className="sticky-bar">
          <div className="subtab-bar" style={{ borderBottom: 'none', flex: 1, minWidth: 0 }}>
            <PlatformTypeTabs value={groupTab} onChange={setGroupTab} types={PLATFORM_TYPE_TABS} focusCount={data?.focusCount ?? 0} />
          </div>
          <div className="year-btns" style={{ marginBottom: 10 }}>
            <button className={`pin-btn${pinned ? ' on' : ''}`} onClick={() => setPinned((p) => {
              const n = !p;
              try { localStorage.setItem('pf-pin-left', n ? '1' : '0'); } catch { /* ignore */ }
              return n;
            })} title="开启后，横向滚动时左侧「序号 / 年份 / 期数」列保持固定">
              {pinned ? '✓ 固定序号/期数' : '固定序号/期数'}
            </button>
          </div>
        </div>
        {error && <Alert severity="error">{error}</Alert>}
        {loading && <CircularProgress />}
        {data && !loading && !data.issues.length && <Alert severity="info">{(data.waiting ?? 0) > 0 ? '当前分类没有待开奖数据，可切换上方 Tab 查看其它分类。' : '挂起区没有待开奖的数据 ✅'}</Alert>}
        {data && !loading && data.issues.length > 0 && <PendingGrid data={data} pinned={pinned} />}
      </div>

      <Dialog open={clearOpen} onClose={() => !clearing && setClearOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 15 }}>清空挂起区</DialogTitle>
        <DialogContent dividers>
          <Alert severity="warning" sx={{ mb: 1.5, fontSize: 12 }}>
            只删除「未落库」的挂起数据；已转正历史、任务日志和预测记录都不会受影响。清空后不可恢复。
          </Alert>
          <Typography sx={{ fontSize: 12.5, color: C.muted }}>
            当前 Tab「{data?.sheet || '—'}」共 {sheetCount} 条；全部挂起共 {data?.waiting ?? 0} 条。
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, pb: 1.5 }}>
          <Button size="small" disabled={clearing} onClick={() => setClearOpen(false)}>取消</Button>
          <Button size="small" color="error" variant="contained" disabled={clearing || !data?.waiting}
            onClick={() => { void doClear(); }}>
            {clearing ? '清空中…' : `清空全部（${data?.waiting ?? 0}）`}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
