'use client';

// 数据雷达二期 · 生肖共识面板：全网共识榜 + 极热/极冷回测统计
// 视觉重点：极热行浅红底 / 极冷行浅绿底；分布条上标注极热/极冷阈值刻度
import { Alert, Box, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { LevelTag, Loading, ErrorAlert, ZodiacChip, pct, TABLE_SX } from './SmartBits';
import GaugeBar from './GaugeBar';
import type { ConsensusResult } from '@/lib/insights/consensus';
import type { SmartLevel } from '@/lib/insights/signal';

// 接口在 ConsensusResult 之外还会返回 rules（用于联动阈值展示）
type Data = ConsensusResult & { rules: { key: string; threshold: number; enabled: boolean }[] };

export default function ConsensusPanel({ reload = 0, apiBase = '/api/system/insights', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<Data>(`${apiBase}/smart/consensus?r=${reload}&until=${until}`);

  // 默认展示全部 12 生肖
  const rows = data?.rows ?? [];

  // 阈值刻度：直接取规则配置（与信号判定同源），改阈值后文案与虚线位置同步变化
  const hotTh = data?.rules.find((r) => r.key === 'consensus.hot')?.threshold ?? 88;
  const coldTh = data?.rules.find((r) => r.key === 'consensus.cold')?.threshold ?? 60;

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data || !data.date) return <Alert severity="info">暂无 9肖 预测数据，无法计算共识度。</Alert>;

  const hot = data.rows.filter((r) => r.kind === 'hot');
  const cold = data.rows.filter((r) => r.kind === 'cold');

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        共识占比 = 当日推荐某肖的渠道数 ÷ 当日总渠道数；9肖预测基线为 9/12 = 75%。预测数据产生于开奖前，回测无前视偏差。
      </Alert>

      <div className="ins-stats">
        <Box className="ins-stat" sx={{ borderLeftColor: '#3f6fb0' }}>
          <Box className="ins-stat-lbl">预测日 / 渠道数</Box>
          <Box className="ins-stat-val" sx={{ color: '#3f6fb0', fontSize: '18px !important' }}>{data.date}</Box>
          <Box className="ins-stat-hint">{data.total} 个渠道参与推荐</Box>
        </Box>
        <Box className="ins-stat" sx={{ borderLeftColor: '#c0392b' }}>
          <Box className="ins-stat-lbl">全网最热 3 肖</Box>
          <Box className="ins-stat-val" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, height: 30 }}>
            {data.hotTop.map((z) => <ZodiacChip key={z} z={z} />)}
          </Box>
          <Box className="ins-stat-hint">被荐占比最高的三个肖</Box>
        </Box>
        <Box className="ins-stat" sx={{ borderLeftColor: '#2f5f9f' }}>
          <Box className="ins-stat-lbl">全网最冷 3 肖</Box>
          <Box className="ins-stat-val" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, height: 30 }}>
            {data.coldTop.map((z) => <ZodiacChip key={z} z={z} />)}
          </Box>
          <Box className="ins-stat-hint">被荐占比最低的三个肖</Box>
        </Box>
        <Box className="ins-stat" sx={{ borderLeftColor: '#6b5aa6' }}>
          <Box className="ins-stat-lbl">极热回测（被荐 ≥{hotTh}%）</Box>
          <Box className="ins-stat-val" sx={{ color: hot.length ? '#b23a3a' : '#8a94a3' }}>{pct(data.hotBacktest.rate)}</Box>
          <Box className="ins-stat-hint">{data.hotBacktest.samples} 样本 · 基线 {pct(1 / 12)}</Box>
        </Box>
        <Box className="ins-stat" sx={{ borderLeftColor: '#3f6fb0' }}>
          <Box className="ins-stat-lbl">极冷回测（被荐 ≤{coldTh}%）</Box>
          <Box className="ins-stat-val" sx={{ color: cold.length ? '#2f5f9f' : '#8a94a3' }}>{pct(data.coldBacktest.rate)}</Box>
          <Box className="ins-stat-hint">{data.coldBacktest.samples} 样本 · 基线 {pct(1 / 12)}</Box>
        </Box>
      </div>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>生肖共识榜（{data.date}）</h2>
        </div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                <TableCell>生肖</TableCell><TableCell align="right">被荐渠道</TableCell><TableCell align="right">被荐占比</TableCell>
                <TableCell>
                  <Tooltip title={`进度条 = 被荐占比；红虚线 = 极热 ${hotTh}%，蓝虚线 = 极冷 ${coldTh}%`}><span>达阈进度</span></Tooltip>
                </TableCell>
                <TableCell>占比分布（虚线 = 极热 {hotTh}% / 极冷 {coldTh}% 线）</TableCell><TableCell>信号</TableCell><TableCell>状态</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.zodiac} hover>
                  <TableCell><ZodiacChip z={r.zodiac} /></TableCell>
                  <TableCell align="right">{r.recommend} / {r.total}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, color: r.kind === 'hot' ? '#b23a3a' : r.kind === 'cold' ? '#2f5f9f' : undefined }}>{pct(r.ratio)}</TableCell>
                  <TableCell>
                    <GaugeBar value={r.ratio * 100} max={100}
                      markers={[
                        { value: hotTh, color: '#c0392b', dashed: true, label: `极热 ${hotTh}%` },
                        { value: coldTh, color: '#2f5f9f', dashed: true, label: `极冷 ${coldTh}%` },
                      ]}
                      color={r.kind === 'hot' ? '#e57373' : r.kind === 'cold' ? '#64b5f6' : '#b8c0cc'}
                      text={pct(r.ratio)} />
                  </TableCell>
                  <TableCell sx={{ minWidth: 200 }}>
                    <Box sx={{ height: 10, borderRadius: 5, background: '#eef1f5', position: 'relative', width: '100%' }}>
                      <Box sx={{ position: 'absolute', inset: 0, width: `${r.ratio * 100}%`, background: r.kind === 'hot' ? '#d9534f' : r.kind === 'cold' ? '#5b9bd5' : '#b8c0cc', borderRadius: 5 }} />
                      <Box sx={{ position: 'absolute', top: -3, bottom: -3, left: `${hotTh}%`, width: 0, borderLeft: '2px dashed #c0392b' }} />
                      <Box sx={{ position: 'absolute', top: -3, bottom: -3, left: `${coldTh}%`, width: 0, borderLeft: '2px dashed #2f5f9f' }} />
                    </Box>
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: r.kind === 'hot' ? '#b23a3a' : r.kind === 'cold' ? '#2f5f9f' : '#8a94a3' }}>
                    {r.kind === 'hot' ? '🔥 极热共识' : r.kind === 'cold' ? '❄ 极冷共识' : '—'}
                  </TableCell>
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
