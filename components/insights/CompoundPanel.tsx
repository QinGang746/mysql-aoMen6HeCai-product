'use client';

// 数据雷达二期 · 复合遗漏面板：生肖×波色/大小/单双 二元组合遗漏扫描
import { useMemo, useState } from 'react';
import { Alert, Select, MenuItem, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, TextField, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { LevelTag, Loading, ErrorAlert, NumChip, TABLE_SX } from './SmartBits';
import GaugeBar from './GaugeBar';
import type { CompoundRow } from '@/lib/insights/compound';
import type { SmartLevel } from '@/lib/insights/signal';

type Data = { rows: CompoundRow[]; month: string; lunarYear: number; rules: unknown[]; sensitivity: string; generatedAt: string };

const COMBO_OPTIONS = [
  { key: 'all', label: '全部组合' },
  { key: 'zodiac-color', label: '生肖×波色' },
  { key: 'zodiac-size', label: '生肖×大小' },
  { key: 'zodiac-parity', label: '生肖×单双' },
] as const;

// 组合值配色：波色用全站统一浅色系（与覆盖号码列一致）；大小/单双用系统软色板
const SECOND_STYLE: Record<string, Record<string, { bg: string; fg: string }>> = {
  'zodiac-color': { '红': { bg: '#f2a0a0', fg: '#7a2430' }, '蓝': { bg: '#86c5e8', fg: '#12406b' }, '绿': { bg: '#96d6a6', fg: '#1d5c30' } },
  'zodiac-size': { '大': { bg: '#f6dfc0', fg: '#2f3a4a' }, '小': { bg: '#ddd2ee', fg: '#2f3a4a' } },
  'zodiac-parity': { '单': { bg: '#cfe3f3', fg: '#2f3a4a' }, '双': { bg: '#f4e7bd', fg: '#2f3a4a' } },
};

function comboChipStyle(r: CompoundRow): { background: string; color: string } {
  const second = r.value.split(' · ')[1] ?? '';
  const s = SECOND_STYLE[r.combo]?.[second];
  return s ? { background: s.bg, color: s.fg } : { background: '#eef1f5', color: '#2f3a4a' };
}

export default function CompoundPanel({ reload = 0, apiBase = '/api/system/insights', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<Data>(`${apiBase}/smart/compound?r=${reload}&until=${until}`);
  const [combo, setCombo] = useState<string>('all');
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(() => {
    if (!data) return [];
    const kw = q.trim();
    return data.rows.filter((r) => {
      if (!showAll && r.level === 'none') return false;
      if (combo !== 'all' && r.combo !== combo) return false;
      if (kw && !`${r.comboLabel}${r.value}`.includes(kw)) return false;
      return true;
    });
  }, [data, combo, q, showAll]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  const hit = data.rows.filter((r) => r.status === 'hit');
  const top = hit.slice(0, 8);

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        单一属性遗漏 20 期属正常波动，<b>二元组合</b>（如 兔×红波）遗漏超过阈值就是小概率事件。生肖↔号码映射随农历年变化（某生肖当年可能全单或无某波色），因此只统计<b>当年结构上可能出现</b>的组合，遗漏在<b>农历年内</b>统计、年初重置。口径与遗漏信号一致：只看特码，平均只统计两次出现之间的完整间隔。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>复合遗漏 Top（{data.month}）</h2>
          <span className="ins-muted">达阈值组合 {hit.length} 个</span>
        </div>
        <div className="ins-mini-grid">
          {top.length ? top.map((r) => (
            <div key={r.key} className="ins-mini-row">
              <div className="ins-mini-main">
                <span className="ins-value" style={{ ...comboChipStyle(r), minWidth: 64 }}>{r.value}</span>
                <span className="ins-num-chips">{r.numbers.map((n) => <NumChip key={n} label={n} />)}</span>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>{r.comboLabel}</span>
                <LevelTag level={r.level as SmartLevel} />
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: r.status === 'hit' ? '#b23a3a' : undefined }}>{r.current} 期</div>
            </div>
          )) : <div className="ins-empty">没有超过阈值的复合组合</div>}
        </div>
      </section>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>复合遗漏明细</h2>
          <div className="ins-toolbar" data-no-export>
            <TextField size="small" placeholder="搜索组合值" value={q} onChange={(e) => setQ(e.target.value)}
              sx={{ width: 150, '& .MuiInputBase-root': { height: 30, fontSize: 12 } }} />
            <Select value={combo} onChange={(e) => setCombo(e.target.value)} sx={{ height: 30, fontSize: 12, '& .MuiSelect-select': { py: '4px' }, minWidth: 120 }}>
              {COMBO_OPTIONS.map((o) => <MenuItem key={o.key} value={o.key} sx={{ fontSize: 12.5 }}>{o.label}</MenuItem>)}
            </Select>
            <button className={`ins-toggle ${showAll ? 'on' : ''}`} onClick={() => setShowAll((x) => !x)}>
              {showAll ? '只看信号' : '显示全部组合'}
            </button>
          </div>
        </div>
        <div className="ins-count">显示 {rows.length} 项 · 按信号强度排序</div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                <TableCell>组合类型</TableCell>
                <TableCell sx={{ bgcolor: '#dfe6f3 !important' }}>值</TableCell>
                <TableCell sx={{ bgcolor: '#dfe6f3 !important' }}>号码</TableCell>
                <TableCell align="right">号码数</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#dfe6f3 !important' }}>当前遗漏</TableCell>
                <TableCell>
                  <Tooltip title="进度条 = 当前遗漏 / 阈值；红线 = 阈值，橙虚线 = 历史平均间隔"><span>达阈进度</span></Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ bgcolor: '#dfe6f3 !important' }}>平均</TableCell>
                <TableCell align="right">最大</TableCell><TableCell align="right">历史分位</TableCell>
                <TableCell align="right">本月</TableCell><TableCell>最近出现</TableCell><TableCell>状态</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={12} align="center" sx={{ py: 4, color: '#8a94a3' }}>没有符合条件的组合</TableCell></TableRow>}
              {rows.map((r) => (
                <TableRow key={r.key} hover>
                  <TableCell>{r.comboLabel}</TableCell>
                  <TableCell><span className="ins-value" style={{ ...comboChipStyle(r), minWidth: 56 }}>{r.value}</span></TableCell>
                  <TableCell><span className="ins-num-chips">{r.numbers.map((n) => <NumChip key={n} label={n} />)}</span></TableCell>
                  <TableCell align="right">{r.numberCount > 0 ? `${r.numberCount} 个` : '—'}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, color: r.status === 'hit' ? '#b23a3a' : r.status === 'watch' ? '#3f6fb0' : undefined }}>{r.current}</TableCell>
                  <TableCell>
                    <GaugeBar value={r.current} max={Math.max(r.threshold, r.max, r.current)}
                      markers={[
                        { value: r.threshold, color: '#b23a3a', label: `阈值 ${r.threshold} 期` },
                        ...(r.average != null ? [{ value: r.average, color: '#e65100', dashed: true, label: `平均 ${r.average} 期` }] : []),
                      ]}
                      color={r.level === 'high' ? '#e57373' : r.level === 'medium' ? '#f0ad4e' : '#90caf9'}
                      text={`${r.current}/${r.threshold}`} />
                  </TableCell>
                  <TableCell align="right">{r.average ?? '—'}</TableCell>
                  <TableCell align="right">{r.max}</TableCell>
                  <TableCell align="right">{r.percentile}%</TableCell>
                  <TableCell align="right">{r.monthCount}</TableCell>
                  <TableCell>{r.never ? '历史未出现' : r.lastDate ?? '—'}</TableCell>
                  <TableCell><LevelTag level={r.level as SmartLevel} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </section>
    </>
  );
}
