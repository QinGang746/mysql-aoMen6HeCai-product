'use client';

// 数据雷达二期 · 日历效应面板：月末开出率统计 + 平码位置属性遗漏
import { useMemo, useState } from 'react';
import { Alert, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { SOFT_HEX } from '@/lib/util';
import { LevelTag, Loading, ErrorAlert, SampleBadge, ZodiacChip, ZodiacWithNumbers, pct, TABLE_SX } from './SmartBits';
import GaugeBar from './GaugeBar';
import type { CalendarResult, MonthEndRow } from '@/lib/insights/calendar';
import type { SmartLevel } from '@/lib/insights/signal';
import type { NumberMeta } from '@/lib/lotteryMap';

export default function CalendarPanel({ reload = 0, numberMap, apiBase = '/api/system/insights', until = '' }: { reload?: number; numberMap?: NumberMeta[]; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<CalendarResult>(`${apiBase}/smart/calendar?r=${reload}&until=${until}`);
  const [showAll, setShowAll] = useState(false);

  const positions = useMemo(() => {
    if (!data) return [];
    return showAll ? data.positions : data.positions.filter((p) => p.level !== 'none');
  }, [data, showAll]);

  const zodiacRows = useMemo(() => data?.monthEnd.filter((r) => r.kind === 'zodiac') ?? [], [data]);
  const colorRows = useMemo(() => data?.monthEnd.filter((r) => r.kind === 'color') ?? [], [data]);
  // 星期数据按「星期」分组（每组 3 个波色），左 4 天、右 3 天两张表
  const weekdayGroups = useMemo(() => {
    type WRow = CalendarResult['weekday'][number];
    const groups: { weekday: string; rows: WRow[] }[] = [];
    for (const r of data?.weekday ?? []) {
      let g = groups.find((x) => x.weekday === r.weekday);
      if (!g) { g = { weekday: r.weekday, rows: [] }; groups.push(g); }
      g.rows.push(r);
    }
    return groups;
  }, [data]);
  const positionGroups = useMemo(() => ([
    { title: '平码位置遗漏（1-3 位）', rows: positions.filter((p) => /^平码[1-3]$/.test(p.position)) },
    { title: '平码位置遗漏（4-6 位）', rows: positions.filter((p) => /^平码[4-6]$/.test(p.position)) },
  ]), [positions]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  const monthEnd = data.monthEndDraws;

  const renderWeekday = (groups: { weekday: string; rows: CalendarResult['weekday'] }[]) => (
    <TableContainer className="ins-table-wrap">
      <Table size="small" stickyHeader sx={TABLE_SX}>
        <TableHead>
          <TableRow>
            <TableCell>星期</TableCell><TableCell>波色</TableCell>
            <TableCell align="right"><Tooltip title="该星期几开出该波色特码的次数"><span>开出次数</span></Tooltip></TableCell>
            <TableCell align="right"><Tooltip title="该星期几的总开奖期数"><span>星期样本</span></Tooltip></TableCell>
            <TableCell align="right"><Tooltip title="开出次数 ÷ 星期样本"><span>开出率</span></Tooltip></TableCell>
            <TableCell align="right"><Tooltip title="全部历史中特码开出该波色的占比（对照基准）"><span>全样本率</span></Tooltip></TableCell>
            <TableCell align="right"><Tooltip title="开出率 ÷ 全样本率，>1 表示该星期几更容易开"><span>倍数</span></Tooltip></TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {groups.map((g) => g.rows.map((r, i) => (
            <TableRow key={`${r.weekday}-${r.color}`} hover>
              {i === 0 && (
                <TableCell rowSpan={g.rows.length} sx={{ fontWeight: 700, color: '#2f3a4a', verticalAlign: 'middle', bgcolor: '#f7f9fc' }}>{g.weekday}</TableCell>
              )}
              <TableCell><span className="ins-value" style={{ background: SOFT_HEX[r.color]?.bg ?? '#dfe3e8', color: SOFT_HEX[r.color]?.fg ?? '#3b4656' }}>{r.color}波</span></TableCell>
              <TableCell align="right">{r.count}</TableCell>
              {i === 0 && (
                <TableCell rowSpan={g.rows.length} align="right" sx={{ verticalAlign: 'middle', bgcolor: '#f7f9fc' }}><SampleBadge n={r.draws} /></TableCell>
              )}
              <TableCell align="right" sx={{ fontWeight: 700 }}>{pct(r.rate)}</TableCell>
              <TableCell align="right">{pct(r.baseRate)}</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700, color: r.lift >= 1.15 ? '#2e7d5b' : r.lift <= 0.85 ? '#b23a3a' : undefined }}>{r.lift.toFixed(2)}x</TableCell>
            </TableRow>
          )))}
        </TableBody>
      </Table>
    </TableContainer>
  );

  const renderPositions = (rows: typeof positions) => (
    <TableContainer className="ins-table-wrap">
      <Table size="small" stickyHeader sx={TABLE_SX}>
        <TableHead>
          <TableRow>
            <TableCell>位置</TableCell><TableCell>属性</TableCell><TableCell>值</TableCell><TableCell align="right">当前遗漏</TableCell>
            <TableCell>
              <Tooltip title="进度条 = 当前遗漏 / 阈值；红线 = 阈值，橙虚线 = 历史平均间隔"><span>达阈进度</span></Tooltip>
            </TableCell>
            <TableCell align="right">平均</TableCell><TableCell align="right">最大</TableCell><TableCell>状态</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={8} align="center" sx={{ py: 4, color: '#8a94a3' }}>没有超过阈值的位置遗漏</TableCell></TableRow>}
          {rows.map((p) => (
            <TableRow key={p.key} hover>
              <TableCell>{p.position}</TableCell>
              <TableCell>{p.attr}</TableCell>
              <TableCell>
                {p.attr === '生肖'
                  ? <ZodiacWithNumbers z={p.value} numberMap={numberMap} />
                  : p.attr === '波色'
                    ? <span className="ins-value" style={{ background: SOFT_HEX[p.value]?.bg ?? '#dfe3e8', color: SOFT_HEX[p.value]?.fg ?? '#3b4656' }}>{p.value}</span>
                    : <span className="ins-value" style={{ background: '#eef1f5' }}>{p.value}</span>}
              </TableCell>
              <TableCell align="right" sx={{ fontWeight: 700, color: p.status === 'hit' ? '#b23a3a' : p.status === 'watch' ? '#3f6fb0' : undefined }}>{p.current}</TableCell>
              <TableCell>
                <GaugeBar value={p.current} max={Math.max(p.threshold, p.max, p.current)}
                  markers={[
                    { value: p.threshold, color: '#b23a3a', label: `阈值 ${p.threshold} 期` },
                    ...(p.average != null ? [{ value: p.average, color: '#e65100', dashed: true, label: `平均 ${p.average} 期` }] : []),
                  ]}
                  color={p.level === 'high' ? '#e57373' : p.level === 'medium' ? '#f0ad4e' : '#90caf9'}
                  text={`${p.current}/${p.threshold}`} />
              </TableCell>
              <TableCell align="right">{p.average ?? '—'}</TableCell>
              <TableCell align="right">{p.max}</TableCell>
              <TableCell><LevelTag level={p.level as SmartLevel} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );

  const renderMonthEnd = (rows: MonthEndRow[], renderValue: (r: MonthEndRow) => React.ReactNode) => (    <TableContainer className="ins-table-wrap">
      <Table size="small" stickyHeader sx={TABLE_SX}>
        <TableHead>
          <TableRow>
            <TableCell>值</TableCell>
            <TableCell align="right">
              <Tooltip title="过去每个月最后 3 个开奖日中，特码开出该值的天数"><span>月末开出次数</span></Tooltip>
            </TableCell>
            <TableCell align="right">
              <Tooltip title="参与统计的月末开奖期数（每月取最后 3 个开奖日）"><span>月末开奖期数</span></Tooltip>
            </TableCell>
            <TableCell align="right">
              <Tooltip title="月末开出次数 ÷ 月末开奖期数"><span>月末开出率</span></Tooltip>
            </TableCell>
            <TableCell align="right">
              <Tooltip title="全部历史中特码开出该值的占比（对照基准）"><span>全样本开出率</span></Tooltip>
            </TableCell>
            <TableCell align="right">
              <Tooltip title="月末开出率 ÷ 全样本开出率，>1 表示月末更容易开"><span>倍数</span></Tooltip>
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.kind}-${r.value}`} hover>
              <TableCell>{renderValue(r)}</TableCell>
              <TableCell align="right">{r.monthEndCount}</TableCell>
              <TableCell align="right">{r.monthEndDraws}</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700 }}>{pct(r.rate)}</TableCell>
              <TableCell align="right">{pct(r.baseRate)}</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700, color: r.lift >= 1.15 ? '#2e7d5b' : r.lift <= 0.85 ? '#b23a3a' : undefined }}>
                {r.lift.toFixed(2)}x
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );

  return (
    <>
      <Alert severity="warning" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        月末效应与星期效应都是<b>弱参考信号</b>：开奖独立随机，历史偏高不代表未来必然重演，仅作坑位回补参考；平码位置遗漏为统计学口径，同样不构成必然性。以上均不构成投注建议。
      </Alert>

      <div className="nm-two">
        <section className="ins-card">
          <div className="ins-card-head"><h2>月末效应 · 生肖（每月最后 3 个开奖日）</h2><span className="ins-muted">{monthEnd} 期月末样本</span></div>
          {renderMonthEnd(zodiacRows, (r) => <ZodiacChip z={r.value} />)}
        </section>
        <section className="ins-card">
          <div className="ins-card-head"><h2>月末效应 · 波色</h2><span className="ins-muted">倍数 ≥1.15x 标绿、≤0.85x 标红</span></div>
          {renderMonthEnd(colorRows, (r) => (
            <span className="ins-value" style={{ background: SOFT_HEX[r.value]?.bg ?? '#dfe3e8', color: SOFT_HEX[r.value]?.fg ?? '#3b4656' }}>{r.value}波</span>
          ))}
        </section>
      </div>

      <div className="nm-two">
        <section className="ins-card">
          <div className="ins-card-head"><h2>星期效应 · 波色（周一 ~ 周四）</h2><span className="ins-muted">倍数 ≥1.15x 标绿、≤0.85x 标红 · 弱参考</span></div>
          {renderWeekday(weekdayGroups.slice(0, 4))}
        </section>
        <section className="ins-card">
          <div className="ins-card-head"><h2>星期效应 · 波色（周五 ~ 周日）</h2><span className="ins-muted">倍数 ≥1.15x 标绿、≤0.85x 标红 · 弱参考</span></div>
          {renderWeekday(weekdayGroups.slice(4))}
        </section>
      </div>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>平码位置遗漏（1-6 位）</h2>
          <div className="ins-toolbar" data-no-export>
            <button className={`ins-toggle ${showAll ? 'on' : ''}`} onClick={() => setShowAll((x) => !x)}>
              {showAll ? '只看信号' : '显示全部位置'}
            </button>
          </div>
        </div>
        <div className="ins-count">平码 1-6 位 × 波色/生肖/大小/单双 的当前遗漏扫描（特码位与「遗漏信号」页重复，不在此统计）</div>
        <div className="nm-two">
          {positionGroups.map((g) => (
            <div key={g.title} style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: '#3b4656', margin: '2px 0 5px' }}>{g.title}</div>
              {renderPositions(g.rows)}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
