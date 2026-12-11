'use client';
// 挑码工具 → 成本测算
// 行来源：信号总表 / 收藏方案 / 手动；加入后落库，按覆盖号码注数 × 单注计算成本。
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Snackbar, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField,
} from '@mui/material';
import { useApi } from '@/components/useApi';
import { useAuth } from '@/components/AuthProvider';
import { downloadCsv } from '@/lib/csv';
import { logExport } from '@/lib/exportAudit';
import { localToday } from '@/lib/dates';
import { SOFT_HEX } from '@/lib/util';
import { colorOf, lunarYearOf, zodiacOf, ZODIAC_ORDER } from '@/lib/lotteryMap';
import { normalizeNumbers, computeBet, summarizeBets, normNumber } from '@/lib/betCalc';
import { ZodiacChip } from '@/components/insights/SmartBits';
import { useConfirm } from '@/components/ConfirmProvider';

type Row = {
  id: number; userId: number; username: string; nickname: string | null;
  sourceType: 'signal' | 'scheme' | 'manual'; sourceKey: string; sourceName: string;
  payload: { numbers: string[]; title?: string; platformName?: string; channelName?: string; dimension?: string; note?: string };
  calcDate: string; stake: number; odds: number; betMode: 'buy' | 'kill';
  createdAt: string;
  hit: '命中' | '未命中' | '待开奖'; cost: number; payout: number | null; net: number | null;
  drawNumber: string | null; drawZodiac: string | null;
};
type Data = {
  rows: Row[];
  totals: { count: number; settled: number; hits: number; cost: number; payout: number; net: number; hitRate: number | null };
  scope: 'mine' | 'all';
  canCleanAll: boolean;
};
type Range = 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';

const RANGE_LABEL: Record<Range, string> = { today: '今天', '7d': '近7天', '30d': '近30天', month: '本月', all: '全部', custom: '自定义' };
const SOURCE_LABEL: Record<Row['sourceType'], string> = { signal: '信号', scheme: '方案', manual: '手动' };
const fmtTime = (v: string) => String(v ?? '').replace('T', ' ').slice(0, 16);
const money = (n: number | null | undefined) => (n == null ? '—' : `¥${Number(n).toFixed(0)}`);
// 表头沿用参考表的色块：基本信息蓝 / 投注内容绿 / 自动计算橙 / 操作灰
const headBand = (bg: string) => ({ background: bg, color: '#1f1f1f', fontWeight: 700, position: 'sticky' as const, top: 0, zIndex: 3, borderColor: '#9aa7b8', height: 28, py: 0.25 });
const headSub = (bg: string) => ({ background: bg, color: '#1f1f1f', fontWeight: 600, position: 'sticky' as const, top: 28, zIndex: 2 });
// 手动新增表单的紧凑输入样式
const costFieldSx = {
  '& .MuiInputBase-root': { height: 32, fontSize: 12.5 },
  '& .MuiOutlinedInput-root.MuiInputBase-multiline': { height: 'auto', alignItems: 'flex-start' },
  '& .MuiOutlinedInput-input': { px: '8px', py: '4px' },
} as const;

export default function CostCalcPanel() {
  const confirm = useConfirm();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';
  const [scope, setScope] = useState<'mine' | 'all'>(isAdmin ? 'all' : 'mine');
  const [range, setRange] = useState<Range>('all');
  const [from, setFrom] = useState(localToday());
  const [to, setTo] = useState(localToday());
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [savingManual, setSavingManual] = useState(false);
  const [manual, setManual] = useState({ date: localToday(), title: '', numbers: '', stake: '10', odds: '47' });
  const [manualErr, setManualErr] = useState('');
  // 模拟今天开奖：只对“尚无开奖结果”的行生效
  const [simZodiac, setSimZodiac] = useState('');
  const [simNumber, setSimNumber] = useState('');

  // 登录态加载后：管理员默认「全部」，普通用户固定「仅看本人」
  useEffect(() => { setScope(isAdmin ? 'all' : 'mine'); }, [isAdmin]);

  const qs = new URLSearchParams({ scope, range });
  if (range === 'custom') { qs.set('from', from); qs.set('to', to); }
  const { data, loading, error } = useApi<Data>(`/api/system/cost-calc?${qs.toString()}&r=${reload}`);
  const rows = data?.rows ?? [];
  const totals = data?.totals;
  const refresh = () => setReload((x) => x + 1);
  // 模拟开奖：号码必填（1-49）；生肖可手填，未填则按号码+当前农历年推导
  const simNum = normNumber(simNumber);
  const simZod = simNum
    ? (ZODIAC_ORDER.includes(simZodiac) ? simZodiac : zodiacOf(Number(simNum), lunarYearOf(localToday())))
    : '';
  const simActive = !!simNum;
  const viewRows = useMemo(() => {
    if (!simNum) return rows;
    return rows.map((r) => {
      const c = computeBet({
        numbers: r.payload?.numbers ?? [], stake: r.stake, odds: r.odds, betMode: 'buy',
        drawNumber: simNum, drawZodiac: simZod,
      });
      return { ...r, ...c };
    });
  }, [rows, simNum, simZod]);
  const viewTotals = useMemo(
    () => (simActive ? summarizeBets(viewRows) : totals),
    [simActive, viewRows, totals],
  );
  // 勾选 / 批量删除
  const [selIds, setSelIds] = useState<Set<number>>(new Set());
  const allSel = viewRows.length > 0 && viewRows.every((r) => selIds.has(r.id));
  const someSel = viewRows.some((r) => selIds.has(r.id));
  const toggleAll = () => setSelIds(allSel ? new Set() : new Set(viewRows.map((r) => r.id)));
  const toggleRow = (id: number) => setSelIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  useEffect(() => { setSelIds(new Set()); }, [scope, range, from, to, reload]); // 筛选/刷新后清空勾选
  const bulkDelete = async () => {
    if (!selIds.size) return;
    if (!await confirm(`删除选中的 ${selIds.size} 条测算记录？删除后不可恢复。`, { danger: true })) return;
    setErr('');
    const res = await fetch(`/api/system/cost-calc/rows?ids=${[...selIds].join(',')}`, { method: 'DELETE' });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d?.error || '批量删除失败'); return; }
    setMsg(`已删除 ${d.deleted ?? selIds.size} 条`);
    setSelIds(new Set());
    refresh();
  };

  const tag = (r: Row) => {
    const map = { 命中: ['#1e7a46', '#e6f4ea'], 未命中: ['#b23a3a', '#fdecea'], 待开奖: ['#8a94a3', '#f0f2f5'] } as const;
    const [fg, bg] = map[r.hit];
    return <span style={{ display: 'inline-block', padding: '1px 6px', borderRadius: 5, background: bg, color: fg, fontSize: 11.5 }}>{r.hit === '待开奖' ? '待模拟' : r.hit}</span>;
  };

  const patch = async (id: number, body: Record<string, unknown>) => {
    setErr('');
    const res = await fetch('/api/system/cost-calc/rows', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d?.error || '修改失败'); return; }
    refresh();
  };

  const cleanup = async () => {
    if (!await confirm(`清理 30 天前历史？\n${isAdmin ? '将物理删除全部用户 30 天前的测算记录。' : '将物理删除你本人 30 天前的测算记录。'}\n此操作不可恢复。`, { danger: true })) return;
    setErr('');
    const res = await fetch('/api/system/cost-calc/cleanup', { method: 'POST' });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d?.error || '清理失败'); return; }
    setMsg(`清理完成：删除 ${d.deleted} 条 30 天前记录`);
    refresh();
  };

  const addManual = async () => {
    const numbers = normalizeNumbers(manual.numbers.split(/[\s,，、;；|]+/).filter(Boolean));
    if (!numbers.length) { setManualErr('请填写 1-49 的覆盖号码'); return; }
    if (!/^\d+$/.test(manual.stake) || !/^\d+$/.test(manual.odds)) { setManualErr('单注/赔率只能填写整数'); return; }
    setSavingManual(true);
    setManualErr('');
    setErr('');
    try {
      const res = await fetch('/api/system/cost-calc/rows', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceType: 'manual', sourceKey: `manual:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
          sourceName: manual.title.trim() || `手动测算 ${manual.date}`,
          payload: { numbers, title: manual.title.trim() || '手动测算' },
          calcDate: manual.date, stake: Number(manual.stake), odds: Number(manual.odds), betMode: 'buy',
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setManualErr(d?.error || '新增失败'); return; }
      setManualOpen(false);
      setManual({ date: localToday(), title: '', numbers: '', stake: '10', odds: '47' });
      setMsg('已新增手动测算');
      refresh();
    } catch (e) {
      setManualErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingManual(false);
    }
  };

  const exportCsv = () => {
    if (!viewRows.length) return;
    downloadCsv(`成本测算-${range}-${localToday()}.csv`,
      ['加入时间', '序号', '开奖号码', '开奖生肖', '用户', '来源', '方案 / 对象', '码数', '单注', '赔率', '结果', '成本', '中奖', '净盈亏', '覆盖生肖', '覆盖号码'],
      viewRows.map((r, i) => [
        fmtTime(r.createdAt), i + 1, r.drawNumber ?? '', r.drawZodiac ?? '', r.nickname || r.username,
        SOURCE_LABEL[r.sourceType], r.payload?.title || r.sourceName, r.payload?.numbers?.length ?? 0, r.stake, r.odds,
        r.hit === '待开奖' ? '待模拟' : r.hit, r.cost, r.payout ?? '', r.net ?? '', rowZodiacs(r).join(' '), (r.payload?.numbers ?? []).join(' '),
      ]));
    logExport({ page: '/admin/picker', title: '成本测算', format: 'csv', actionCode: 'admin.picker.cost', scope: `${range} · ${scope}${simActive ? ` · 模拟${simNum}` : ''}`, rows: viewRows.length });
  };

  const numChips = (numbers: string[], width?: number) => (
    <span className="ins-num-chips" style={{ marginTop: 2, flexWrap: 'wrap', display: 'flex', gap: 3, width: width ?? undefined }}>
      {numbers.map((n) => {
        const s = SOFT_HEX[colorOf(Number(n))] ?? { bg: '#dfe3e8', fg: '#3b4656' };
        return <span key={n} className="ins-num-chip" style={{ background: s.bg, color: s.fg }}>{n}</span>;
      })}
    </span>
  );
  // 覆盖号码对应的生肖（按该行测算日期的农历年；全部展示）
  const rowZodiacs = (r: Row) => {
    const year = lunarYearOf(localToday());
    const set = new Set((r.payload?.numbers ?? []).map((n) => zodiacOf(Number(n), year)));
    return ZODIAC_ORDER.filter((z) => set.has(z));
  };

  return (
    <section className="ins-card">
      <div className="ins-card-head">
        <h2>成本测算</h2>
        <span className="ins-muted">时间筛选按「加入时间」；覆盖号码数 × 单注 = 成本；命中时只有 1 注中奖；点击信号总表 / 收藏方案的「测算」列加入</span>
        <div className="ins-toolbar" data-no-export>
          {isAdmin && (
            <div className="pill-row">
              <button className={`pill${scope === 'mine' ? ' active' : ''}`} onClick={() => setScope('mine')}>仅看本人</button>
              <button className={`pill${scope === 'all' ? ' active' : ''}`} onClick={() => setScope('all')}>全部</button>
            </div>
          )}
          {isAdmin && <span className="cost-sep">|</span>}
          <div className="pill-row">
            {(Object.keys(RANGE_LABEL) as Range[]).map((k) => (
              <button key={k} className={`pill${range === k ? ' active' : ''}`} onClick={() => setRange(k)}>{RANGE_LABEL[k]}</button>
            ))}
          </div>
          {range === 'custom' && (
            <>
              <input type="date" className="ins-select" style={{ height: 30 }} value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="ins-muted">至</span>
              <input type="date" className="ins-select" style={{ height: 30 }} value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
          <Button size="small" variant="outlined" onClick={() => { setManualErr(''); setManualOpen(true); }} sx={{ textTransform: 'none' }}>手动新增</Button>
          <Button size="small" variant="outlined" onClick={refresh} sx={{ textTransform: 'none' }}>刷新</Button>
          <Button size="small" color="error" variant="outlined" onClick={() => void bulkDelete()} disabled={!selIds.size} sx={{ textTransform: 'none' }}>批量删除{selIds.size ? `（${selIds.size}）` : ''}</Button>
          <Button size="small" variant="outlined" onClick={cleanup} sx={{ textTransform: 'none', color: '#b23a3a', borderColor: '#f0a9a2' }}>清理30天前历史</Button>
          <Button size="small" variant="outlined" onClick={exportCsv} disabled={!viewRows.length} sx={{ textTransform: 'none' }}>导出 CSV</Button>
          <span className="cost-sep">|</span>
          <span className="ins-muted" style={{ fontSize: 11.5 }}>模拟开奖</span>
          <input className="cost-sim-input" style={{ width: 48 }} placeholder="生肖" value={simZodiac}
            onChange={(e) => { const v = e.target.value.slice(-1); setSimZodiac(ZODIAC_ORDER.includes(v) ? v : ''); }} />
          <input className="cost-sim-input" placeholder="号码" title="1-49" value={simNumber}
            onChange={(e) => { const raw = e.target.value.replace(/[^\d]/g, '').slice(0, 2); if (!raw || (Number(raw) >= 1 && Number(raw) <= 49)) setSimNumber(raw); }} />
        </div>
      </div>

      {(error || err) && <Alert severity="error" sx={{ mb: 1, py: 0.25 }} onClose={() => setErr('')}>{err || error}</Alert>}
      {loading && !data ? <CircularProgress size={22} /> : (
        <>
          {viewTotals && (
            <div className="cost-stats">
              <span className="cost-stat">共 <b>{viewTotals.count}</b> 条</span>
              <span className="cost-stat">已结算 <b>{viewTotals.settled}</b> 条</span>
              <span className="cost-stat">命中率 <b>{viewTotals.hitRate == null ? '—' : `${viewTotals.hitRate}%`}</b></span>
              <span className="cost-stat">总投入 <b>{money(viewTotals.cost)}</b></span>
              <span className="cost-stat">总中奖 <b>{viewTotals.settled ? money(viewTotals.payout) : '—'}</b></span>
              <span className="cost-stat">净盈亏 <b style={{ color: viewTotals.settled === 0 ? '#8a94a3' : viewTotals.net > 0 ? '#1e7a46' : viewTotals.net < 0 ? '#b23a3a' : '#8a94a3' }}>{viewTotals.settled ? `${viewTotals.net >= 0 ? '+' : ''}${money(viewTotals.net)}` : '—'}</b></span>
              {simActive && <span className="cost-stat sim">模拟开奖：{simZod || '—'} · {simNum}</span>}
            </div>
          )}
          <TableContainer className="ins-table-wrap">
            <Table size="small" sx={{
              '& th, & td': { fontSize: 12, py: 0.5, px: 0.75, border: '1px solid #c9d4e2', whiteSpace: 'nowrap', verticalAlign: 'middle', textAlign: 'center' },
              '& th': { fontWeight: 600, color: '#1f1f1f' },
            }}>
              <TableHead>
                <TableRow>
                  <TableCell colSpan={9} align="center" sx={headBand('#d6e0ef')}>投注信息</TableCell>
                  <TableCell colSpan={3} align="center" sx={headBand('#fce4d6')}>结果 / 盈亏</TableCell>
                  <TableCell colSpan={3} align="center" sx={headBand('#d9ead3')}>覆盖 / 时间</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell padding="checkbox" align="center" sx={headSub('#eaf0f8')}>
                    <Checkbox size="small" checked={allSel} indeterminate={someSel && !allSel} onChange={toggleAll} />
                  </TableCell>
                  {['序号', '开奖', '用户', '来源', '方案 / 对象', '码数', '单注', '赔率'].map((h) => <TableCell key={h} align="center" sx={headSub('#eaf0f8')}>{h}</TableCell>)}
                  {['结果', '成本', '盈亏'].map((h) => <TableCell key={h} align="center" sx={headSub('#fef3ec')}>{h}</TableCell>)}
                  <TableCell align="center" sx={{ ...headSub('#eef7e8'), width: 340, minWidth: 340 }}>覆盖生肖</TableCell>
                  <TableCell align="center" sx={{ ...headSub('#eef7e8'), width: 680, minWidth: 680 }}>覆盖号码</TableCell>
                  <TableCell align="center" sx={{ ...headSub('#eef7e8'), width: 130, minWidth: 130 }}>加入时间</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {viewRows.map((r, i) => {
                  const zs = rowZodiacs(r);
                  const netText = r.net == null ? '—' : `${r.net > 0 ? '+' : r.net < 0 ? '-' : ''}${money(Math.abs(r.net))}`;
                  return (
                    <TableRow key={r.id} hover selected={selIds.has(r.id)}>
                      <TableCell padding="checkbox" align="center">
                        <Checkbox size="small" checked={selIds.has(r.id)} onChange={() => toggleRow(r.id)} />
                      </TableCell>
                      <TableCell align="center" sx={{ color: '#6b7788' }}>{i + 1}</TableCell>
                      <TableCell align="center">
                        {r.drawNumber ? (
                          <span className="ins-num-chips" style={{ justifyContent: 'center' }}>
                            <span className="ins-num-chip" style={{ background: SOFT_HEX[colorOf(Number(r.drawNumber))]?.bg ?? '#dfe3e8', color: SOFT_HEX[colorOf(Number(r.drawNumber))]?.fg ?? '#3b4656' }}>{r.drawNumber}</span>
                            {r.drawZodiac && <ZodiacChip z={r.drawZodiac} />}
                          </span>
                        ) : <span style={{ color: '#a0a8b4' }}>未模拟</span>}
                      </TableCell>
                      <TableCell title={r.username}>{r.nickname || r.username}</TableCell>
                      <TableCell>
                        <span className="ins-tag" style={{ background: r.sourceType === 'signal' ? '#e8f0fb' : r.sourceType === 'scheme' ? '#e9f5df' : '#f1f3f7', color: r.sourceType === 'signal' ? '#2f5fa8' : r.sourceType === 'scheme' ? '#2e6b12' : '#5f6b7a' }}>
                          {SOURCE_LABEL[r.sourceType]}
                        </span>
                      </TableCell>
                      <TableCell sx={{ maxWidth: 180, textAlign: 'left' }}>
                        <div title={r.payload?.title || r.sourceName} style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 180 }}>{r.payload?.title || r.sourceName}</div>
                        {r.payload?.platformName && (
                          <div className="ins-muted" style={{ fontSize: 10.5 }}>{r.payload.platformName}{r.payload.channelName ? ` / ${r.payload.channelName}` : ''}</div>
                        )}
                      </TableCell>
                      <TableCell align="center">{r.payload?.numbers?.length ?? 0}</TableCell>
                      <TableCell align="right">
                        <input key={`st-${r.id}-${r.stake}`} className="cost-num-input" type="text" inputMode="numeric" defaultValue={r.stake}
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            if (!/^\d+$/.test(raw)) { e.target.value = String(r.stake); setErr('单注/赔率只能填写整数'); return; }
                            const v = Number(raw);
                            if (v !== r.stake) void patch(r.id, { stake: v });
                          }} />
                      </TableCell>
                      <TableCell align="right">
                        <input key={`od-${r.id}-${r.odds}`} className="cost-num-input" type="text" inputMode="numeric" defaultValue={r.odds}
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            if (!/^\d+$/.test(raw)) { e.target.value = String(r.odds); setErr('单注/赔率只能填写整数'); return; }
                            const v = Number(raw);
                            if (v !== r.odds) void patch(r.id, { odds: v });
                          }} />
                      </TableCell>
                      <TableCell align="center">{tag(r)}</TableCell>
                      <TableCell align="right">{money(r.cost)}</TableCell>
                      <TableCell align="right" style={{ fontWeight: 600, color: r.net == null ? '#8a94a3' : r.net > 0 ? '#1e7a46' : r.net < 0 ? '#b23a3a' : '#8a94a3' }}>{netText}</TableCell>
                      <TableCell sx={{ p: 0.5, whiteSpace: 'normal', textAlign: 'left' }}>
                        <span style={{ width: 340, display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                          {zs.length
                            ? zs.map((z) => <ZodiacChip key={z} z={z} />)
                            : <span style={{ color: '#a0a8b4' }}>—</span>}
                        </span>
                      </TableCell>
                      <TableCell sx={{ p: 0.5, whiteSpace: 'normal', textAlign: 'left' }}>
                        {r.payload?.numbers?.length ? numChips(r.payload.numbers, 680) : <span style={{ color: '#a0a8b4' }}>—</span>}
                      </TableCell>
                      <TableCell align="center" sx={{ width: 130, minWidth: 130, color: '#6b7788' }}>{fmtTime(r.createdAt)}</TableCell>
                    </TableRow>
                  );
                })}
                {!viewRows.length && (
                  <TableRow><TableCell colSpan={15} align="center" sx={{ py: 4, color: '#8a94a3' }}>
                    当前没有测算数据；到信号总表或收藏方案点「测算 +」加入
                  </TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      )}

      <Dialog open={manualOpen} onClose={() => !savingManual && setManualOpen(false)} maxWidth="sm" fullWidth
        slotProps={{ paper: { sx: { width: 460, maxWidth: 'calc(100vw - 32px)' } } }}>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 700 }}>手动新增测算</DialogTitle>
        <DialogContent dividers sx={{ px: 2, py: 1.5 }}>
          <div className="pe-form cost-form">
            {manualErr && <Alert severity="error" sx={{ mb: 1, py: 0.25, fontSize: 12 }}>{manualErr}</Alert>}
            <div className="pe-row">
              <label className="pe-label">测算日期</label>
              <div className="pe-ctl"><TextField size="small" type="date" value={manual.date} onChange={(e) => setManual({ ...manual, date: e.target.value })} fullWidth sx={costFieldSx} /></div>
            </div>
            <div className="pe-row">
              <label className="pe-label">名称 / 备注</label>
              <div className="pe-ctl"><TextField size="small" placeholder="可选" value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value.slice(0, 60) })} fullWidth sx={costFieldSx} /></div>
            </div>
            <div className="pe-row">
              <label className="pe-label">覆盖号码</label>
              <div className="pe-ctl">
                <TextField size="small" placeholder="1-49，逗号/空格分隔" value={manual.numbers} onChange={(e) => setManual({ ...manual, numbers: e.target.value })} multiline minRows={2} fullWidth sx={costFieldSx} />
                <div className="pe-hint">支持 01,02,03 / 01 02 03 / 1,2,3；自动去重</div>
              </div>
            </div>
            <div className="pe-row">
              <label className="pe-label">单注</label>
              <div className="pe-ctl"><TextField size="small" type="text" inputMode="numeric" value={manual.stake} onChange={(e) => setManual({ ...manual, stake: e.target.value.replace(/[^\d]/g, '') })} fullWidth sx={costFieldSx} /></div>
            </div>
            <div className="pe-row">
              <label className="pe-label">赔率</label>
              <div className="pe-ctl"><TextField size="small" type="text" inputMode="numeric" value={manual.odds} onChange={(e) => setManual({ ...manual, odds: e.target.value.replace(/[^\d]/g, '') })} fullWidth sx={costFieldSx} /></div>
            </div>
          </div>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setManualOpen(false)} disabled={savingManual}>取消</Button>
          <Button size="small" variant="contained" onClick={() => void addManual()} disabled={savingManual}>{savingManual ? '保存中…' : '加入测算'}</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!msg} autoHideDuration={2500} onClose={() => setMsg('')} message={msg}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </section>
  );
}