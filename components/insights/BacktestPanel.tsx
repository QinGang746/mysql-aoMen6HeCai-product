'use client';

// 数据雷达二期 · 策略回测面板：各信号策略的历史命中率/期望值 + 倍投熔断模拟
import { useMemo, useState } from 'react';
import { Alert, Box, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, TextField, InputAdornment } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { Loading, ErrorAlert, pct, RateCI, SampleBadge, TABLE_SX } from './SmartBits';
import type { BacktestRow } from '@/lib/insights/backtest';

type Data = { rows: BacktestRow[]; stoploss: number; rules: unknown[]; sensitivity: string; generatedAt: string };

export default function BacktestPanel({ reload = 0, apiBase = '/api/system/insights', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<Data>(`${apiBase}/smart/backtest?r=${reload}&until=${until}`);
  // 倍投熔断计算器（纯前端）
  const [chase, setChase] = useState(10);       // 已连续追击（遗漏）期数
  const [unit, setUnit] = useState(10);         // 单注金额
  const [capital, setCapital] = useState(10000); // 本金

  const plan = useMemo(() => {
    const stoplossPct = data?.stoploss ?? 20;
    const redline = capital * (stoplossPct / 100);
    const rows: { k: number; stake: number; total: number; pctOfCapital: number }[] = [];
    for (let k = chase + 1; k <= chase + 8; k++) {
      const stake = Math.pow(2, k) * unit;                       // 本期投 2^k 注
      const total = (Math.pow(2, k + 1) - 1) * unit;             // 累计投入
      rows.push({ k, stake, total, pctOfCapital: capital ? total / capital : 0 });
    }
    const bustAt = rows.find((r) => r.total > redline);
    return { rows, redline, stoplossPct, bustAt };
  }, [data, chase, unit, capital]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        回测 = 用全部历史数据重放每个信号策略，验证「跟着信号买」过去的真实命中率。期望值按<b>特肖赔率 9.5 固定假设</b>、单位注成本口径计算，仅供策略间横向比较。命中率附 <b>95% Wilson 置信区间</b>，样本 &lt;30 灰显（区间宽、谨慎参考）。历史表现不代表未来，不构成投注建议。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head"><h2>策略回测看板</h2><span className="ins-muted">edge = 命中率 − 理论基线（百分点）</span></div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                <TableCell>策略</TableCell><TableCell>说明</TableCell><TableCell align="right">触发</TableCell>
                <TableCell align="right">命中</TableCell><TableCell align="right">命中率</TableCell><TableCell align="right">基线</TableCell>
                <TableCell align="right">edge</TableCell><TableCell align="right">近100触发</TableCell><TableCell align="right">近100命中</TableCell>
                <TableCell align="right">期望/次</TableCell><TableCell>窗口</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.rows.map((r) => (
                <TableRow key={r.key} hover>
                  <TableCell>{r.label}</TableCell>
                  <TableCell sx={{ whiteSpace: 'normal', minWidth: 260, color: '#5f6b7a' }}>{r.desc}</TableCell>
                  <TableCell align="right"><SampleBadge n={r.triggers} /></TableCell>
                  <TableCell align="right">{r.hits}</TableCell>
                  <TableCell align="right"><RateCI hits={r.hits} n={r.triggers} bold /></TableCell>
                  <TableCell align="right">{pct(r.baseline / 100)}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, color: r.edge > 0 ? '#2e7d5b' : r.edge < 0 ? '#b23a3a' : undefined }}>
                    {r.triggers ? `${r.edge > 0 ? '+' : ''}${r.edge}pp` : '—'}
                  </TableCell>
                  <TableCell align="right"><SampleBadge n={r.recent100.triggers} /></TableCell>
                  <TableCell align="right"><RateCI hits={r.recent100.hits} n={r.recent100.triggers} /></TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, color: r.ev == null ? '#8a94a3' : r.ev > 0 ? '#2e7d5b' : '#b23a3a' }}>
                    {r.ev == null ? '—' : `${r.ev > 0 ? '+' : ''}${r.ev} 注`}
                  </TableCell>
                  <TableCell sx={{ color: '#8a94a3' }}>{r.from} ~ {r.to}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </section>

      <div className="nm-two">
        <section className="ins-card">
          <div className="ins-card-head"><h2>倍投熔断模拟</h2><span className="ins-muted">红线 = 本金 × {plan.stoplossPct}%</span></div>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mb: 2 }}>
            <TextField size="small" type="number" label="已连续追击期数" value={chase} onChange={(e) => setChase(Math.max(0, Number(e.target.value) || 0))}
              sx={{ width: 150, '& .MuiInputBase-root': { height: 34, fontSize: 13 } }} />
            <TextField size="small" type="number" label="单注金额" value={unit} onChange={(e) => setUnit(Math.max(1, Number(e.target.value) || 1))}
              sx={{ width: 120, '& .MuiInputBase-root': { height: 34, fontSize: 13 } }} slotProps={{ input: { startAdornment: <InputAdornment position="start">¥</InputAdornment> } }} />
            <TextField size="small" type="number" label="总本金" value={capital} onChange={(e) => setCapital(Math.max(1, Number(e.target.value) || 1))}
              sx={{ width: 130, '& .MuiInputBase-root': { height: 34, fontSize: 13 } }} slotProps={{ input: { startAdornment: <InputAdornment position="start">¥</InputAdornment> } }} />
          </Box>
          <Box sx={{ fontSize: 12.5, lineHeight: 1.7 }}>
            <div style={{ color: '#3f4d5e', fontWeight: 700, marginBottom: 2 }}>追击对象：生肖×波色组合（如「虎·蓝」≈4 个号码）</div>
            <div style={{ color: '#6b7788', marginBottom: 2 }}>
              本推演对应「复合遗漏追击」类策略：每期买下该组合的全部号码（约 4 注），未开出则下一期注数翻倍（1、2、4、8…），直到开出或触发熔断。若追的是单个号码（1 注/期）或单生肖，资金需求会小得多，请按实际玩法折算。
            </div>
            <div>倍投口径：第 k 期投 2^k 注，累计投入 = (2^(k+1)−1) × 单注。</div>
            <div>熔断红线：<b style={{ color: '#b23a3a' }}>¥{plan.redline.toFixed(0)}</b>（本金 ¥{capital} × {plan.stoplossPct}%）</div>
            {plan.bustAt ? (
              <Alert severity="error" sx={{ mt: 1.5, '& .MuiAlert-message': { fontSize: 12.5 } }}>
                熔断提示：若继续倍投，第 {plan.bustAt.k} 期累计投入 ¥{plan.bustAt.total.toFixed(0)} 将突破红线。建议<b>放弃本期、重新起步</b>，防止上头。
              </Alert>
            ) : (
              <Alert severity="success" sx={{ mt: 1.5, '& .MuiAlert-message': { fontSize: 12.5 } }}>
                按当前参数再追 8 期仍在红线内，但请结合追击策略的历史命中率评估是否继续。
              </Alert>
            )}
          </Box>
        </section>

        <section className="ins-card">
          <div className="ins-card-head"><h2>继续追击资金推演</h2><span className="ins-muted">从第 {chase + 1} 期起</span></div>
          <TableContainer className="ins-table-wrap">
            <Table size="small" stickyHeader sx={TABLE_SX}>
              <TableHead>
                <TableRow>
                  <TableCell>期次</TableCell><TableCell align="right">本期注数</TableCell><TableCell align="right">本期投入</TableCell>
                  <TableCell align="right">累计投入</TableCell><TableCell align="right">占本金</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {plan.rows.map((r) => (
                  <TableRow key={r.k} hover>
                    <TableCell>第 {r.k} 期</TableCell>
                    <TableCell align="right">{Math.pow(2, r.k)}</TableCell>
                    <TableCell align="right">¥{r.stake.toFixed(0)}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>¥{r.total.toFixed(0)}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700, color: r.total > plan.redline ? '#b23a3a' : r.total > plan.redline * 0.6 ? '#9a6200' : '#2e7d5b' }}>
                      {(r.pctOfCapital * 100).toFixed(1)}%
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </section>
      </div>
    </>
  );
}
