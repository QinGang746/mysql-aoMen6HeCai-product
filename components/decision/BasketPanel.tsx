'use client';

// 预测决策 · 方案篮：勾选信号 → 覆盖号码取并集去重 → 合成成本/命中率/回本测算。
// 命中率口径：买 N 个不同号码，特码落在集合内概率 = N/49（均匀假设，纯数学测算）。
import { useMemo, useState } from 'react';
import { Alert, Checkbox, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, TextField, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { LevelTag, Loading, ErrorAlert, PICKER_SX, TABLE_SX } from '@/components/insights/SmartBits';
import HelpInfo, { HelpH, HelpTerm } from './HelpInfo';
import { colorOf, type NumberMeta } from '@/lib/lotteryMap';
import type { SignalRow } from '@/lib/insights/signalsTable';

type Data = { rows: SignalRow[]; numberMap: NumberMeta[]; month: string; latest: string | null };

const SOFT: Record<string, { bg: string; fg: string }> = {
  '红': { bg: '#f2a0a0', fg: '#7a2430' }, '蓝': { bg: '#86c5e8', fg: '#12406b' }, '绿': { bg: '#96d6a6', fg: '#1d5c30' },
};

export default function BasketPanel({ reload = 0, apiBase = '/api/system/decision', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<Data>(`${apiBase}/basket?r=${reload}&until=${until}`);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [unit, setUnit] = useState(10);
  const [odds, setOdds] = useState(47);
  const [gross, setGross] = useState(true);

  const colorByLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of data?.numberMap ?? []) m.set(x.label, x.color);
    return m;
  }, [data]);

  const rows = useMemo(() => {
    if (!data) return [];
    const kw = q.trim();
    return kw ? data.rows.filter((r) => `${r.objectLabel}${r.dimensionLabel}${r.advice}`.includes(kw)) : data.rows;
  }, [data, q]);

  // 覆盖号码并集（去重）
  const union = useMemo(() => {
    const s = new Set<string>();
    for (const r of data?.rows ?? []) if (selected.has(r.key)) for (const n of r.numbers) s.add(n);
    return [...s].sort((a, b) => Number(a) - Number(b));
  }, [data, selected]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  const n = union.length;
  const cost = n * unit;
  // 命中时只有 1 注中奖：返还 = 单注 × 赔率（含本金）或 单注 ×（赔率+1）（不含本金），再扣全部覆盖成本
  const profit = n ? unit * (gross ? odds : odds + 1) - cost : null;
  const hitRate = n / 49;
  const toggle = (key: string) => setSelected((prev) => { const x = new Set(prev); x.has(key) ? x.delete(key) : x.add(key); return x; });
  const allShownSelected = rows.length > 0 && rows.every((r) => selected.has(r.key));
  const toggleAll = () => setSelected((prev) => {
    const x = new Set(prev);
    if (allShownSelected) rows.forEach((r) => x.delete(r.key));
    else rows.forEach((r) => x.add(r.key));
    return x;
  });

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        勾选下方信号 → 覆盖号码自动<b>取并集去重</b> → 合成一个投注方案。成本 = 覆盖码数 × 单注；命中净收益 = 单注 × 赔率 − 全部覆盖成本；命中概率 = 码数 ÷ 49（特码均匀假设，纯数学测算，非信号命中率叠加）。仅供方案演算，不构成投注建议。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>合成方案
            <HelpInfo summary="勾选几个信号，自动算出『买哪些号、花多少钱』" title="方案篮 · 怎么用">
              <HelpH>这是什么</HelpH>
              看到好几个心仪的信号，想知道「合起来要买哪些号、花多少钱」？在下方「信号选择」表里勾选它们，这里会自动把覆盖的号码<b>合并去重</b>，算出一个完整方案。
              <HelpH>怎么用</HelpH>
              ① 在下面表格勾选信号（可点「全选当前」）；② 上方立即显示合并后的号码和测算；③ 调「单注」「赔率」看金额变化；④ 「清空」重选。
              <HelpH>名词解释</HelpH>
              <HelpTerm k="覆盖码数" v="合并去重后一共要买几个号码。" />
              <HelpTerm k="每期投入" v="覆盖码数 × 单注 = 这一期要花多少钱。" />
              <HelpTerm k="命中净收益" v="如果中了，扣掉全部覆盖成本后净赚多少（命中时只有 1 注中奖，其余覆盖注全输）。" />
              <HelpTerm k="命中概率" v="覆盖码数 ÷ 49。买的号越多越容易中，但成本也越高——这是纯数学，不是信号命中率叠加。" />
              <HelpH>注意</HelpH>
              仅供方案演算，不构成投注建议；理性参与。
            </HelpInfo>
          </h2>
          <span className="ins-muted">已选 {selected.size} 条信号 · 覆盖 {n} 码</span>
          <div className="ins-toolbar" data-no-export>
            <label className="sys-calc-item"><span>单注</span>
              <div className="ins-field-box" style={{ width: 96, height: 30 }}><i>¥</i><input type="number" min="0" value={unit} onChange={(e) => setUnit(Number(e.target.value) || 0)} /></div>
            </label>
            <label className="sys-calc-item"><span>赔率</span>
              <div className="ins-field-box" style={{ width: 84, height: 30 }}><i>1:</i><input type="number" min="0" step="0.1" value={odds} onChange={(e) => setOdds(Number(e.target.value) || 0)} /></div>
            </label>
            <label className="sys-calc-item"><input type="checkbox" checked={gross} onChange={(e) => setGross(e.target.checked)} />含本金</label>
            <button className="ins-toggle" onClick={() => setSelected(new Set())} disabled={!selected.size}>清空</button>
          </div>
        </div>
        <div className="sys-calc-line">
          <span>覆盖码数 <b>{n}</b></span>
          <span>每期投入 <b>{cost ? `¥${cost}` : '—'}</b></span>
          <span>命中净收益 <b style={{ color: profit == null ? undefined : profit > 0 ? '#2e7d5b' : profit < 0 ? '#b23a3a' : '#8a94a3' }}>{profit == null ? '—' : `¥${profit.toFixed(0)}`}</b></span>
          <span>命中概率 <b>{n ? `${(hitRate * 100).toFixed(1)}%` : '—'}</b></span>
        </div>
        {n > 0 && (
          <div style={{ marginTop: 8 }}>
            <span className="ins-num-chips">
              {union.map((num) => {
                const s = SOFT[colorByLabel.get(num) ?? colorOf(Number(num))];
                return <span key={num} className="ins-num-chip" style={{ background: s?.bg ?? '#dfe3e8', color: s?.fg ?? '#3b4656' }}>{num}</span>;
              })}
            </span>
          </div>
        )}
      </section>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>信号选择</h2>
          <span className="ins-muted">{data.month} 口径 · 共 {rows.length} 条</span>
          <div className="ins-toolbar" data-no-export>
            <TextField size="small" placeholder="搜索对象 / 建议" value={q} onChange={(e) => setQ(e.target.value)}
              sx={{ ...PICKER_SX, width: 160, '& .MuiInputBase-root': { height: 30, minHeight: 30, fontSize: 12 } }} />
            <button className={`ins-toggle ${allShownSelected ? 'on' : ''}`} onClick={toggleAll}>{allShownSelected ? '取消全选' : '全选当前'}</button>
          </div>
        </div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox" sx={{ bgcolor: '#D9E4F5 !important' }}>
                  <Checkbox size="small" checked={allShownSelected} indeterminate={selected.size > 0 && !allShownSelected} onChange={toggleAll} />
                </TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>维度</TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>对象</TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>当前值</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>级别</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="该信号覆盖的号码数（计入方案并集）"><span>覆盖码数</span></Tooltip>
                </TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>建议</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={7} align="center" sx={{ py: 4, color: '#8a94a3' }}>当前没有触发阈值的信号</TableCell></TableRow>}
              {rows.map((r) => (
                <TableRow key={r.key} hover selected={selected.has(r.key)} onClick={() => toggle(r.key)} sx={{ cursor: 'pointer' }}>
                  <TableCell padding="checkbox"><Checkbox size="small" checked={selected.has(r.key)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.key)} /></TableCell>
                  <TableCell>{r.dimensionLabel}</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{r.objectLabel}</TableCell>
                  <TableCell>{r.valueText}</TableCell>
                  <TableCell><LevelTag level={r.level} /></TableCell>
                  <TableCell align="right">{r.numbers.length}</TableCell>
                  <TableCell sx={{ whiteSpace: 'normal', minWidth: 160, color: '#5f6b7a' }}>{r.advice}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </section>
    </>
  );
}