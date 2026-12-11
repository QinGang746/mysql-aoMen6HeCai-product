'use client';

// 数据雷达二期 · 平台拐点面板：滑动胜率断崖/火热预警
import { useMemo, useState } from 'react';
import { Alert, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, TextField, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { LevelTag, Loading, ErrorAlert, pct, RateCI, SampleBadge, TABLE_SX } from './SmartBits';
import GaugeBar from './GaugeBar';
import PlatformUrlLink from '@/components/PlatformUrlLink';
import PredictionHistoryDialog from '@/components/PredictionHistoryDialog';
import type { TurningRow } from '@/lib/insights/turning';
import type { SmartLevel } from '@/lib/insights/signal';

type Data = { rows: TurningRow[]; rules: unknown[]; sensitivity: string; generatedAt: string };

export default function TurningPanel({ reload = 0, apiBase = '/api/system/insights', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<Data>(`${apiBase}/smart/turning?r=${reload}&until=${until}`);
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [hist, setHist] = useState<{ id: number; platform: string; channel: string } | null>(null);

  const rows = useMemo(() => {
    if (!data) return [];
    const kw = q.trim();
    return data.rows.filter((r) => {
      if (!showAll && r.level === 'none') return false;
      if (kw && !`${r.platform}${r.channel}`.includes(kw)) return false;
      return true;
    });
  }, [data, q, showAll]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  const cliff = data.rows.filter((r) => r.trend === 'cliff' && r.level !== 'none');
  const rising = data.rows.filter((r) => r.trend === 'rising' && r.level !== 'none');

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        偏离 = 近10期胜率 − 全历史胜率（百分点）。负偏离达阈值为「断崖」（长期准的平台突然失灵，谨慎跟随或打反）；正偏离达阈值为「火热」（长期差的平台突然连中）。样本 &lt;30 期的渠道不评估。
      </Alert>

      <div className="ins-stats">
        <div className="ins-stat" style={{ borderLeftColor: '#F98A97' }}>
          <span className="ins-stat-lbl">断崖预警</span>
          <b className="ins-stat-val" style={{ color: cliff.length ? '#b23a3a' : '#8a94a3' }}>{cliff.length}</b>
          <small className="ins-stat-hint">胜率断崖下滑的渠道</small>
        </div>
        <div className="ins-stat" style={{ borderLeftColor: '#B9E769' }}>
          <span className="ins-stat-lbl">状态火热</span>
          <b className="ins-stat-val" style={{ color: rising.length ? '#2e7d5b' : '#8a94a3' }}>{rising.length}</b>
          <small className="ins-stat-hint">胜率异常飙升的渠道</small>
        </div>
      </div>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>平台拐点</h2>
          <div className="ins-toolbar" data-no-export>
            <TextField size="small" placeholder="搜索平台 / 栏目" value={q} onChange={(e) => setQ(e.target.value)}
              sx={{ width: 180, '& .MuiInputBase-root': { height: 30, fontSize: 12 } }} />
            <button className={`ins-toggle ${showAll ? 'on' : ''}`} onClick={() => setShowAll((x) => !x)}>
              {showAll ? '只看信号' : '显示全部渠道'}
            </button>
          </div>
        </div>
        <div className="ins-count">显示 {rows.length} 项 · 按信号强度排序</div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                {/* 表头配色：01=嫩绿（重点列）/ 03=浅蓝（其余），与信号总表体系统一 */}
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>平台 · 栏目</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f', width: 200, minWidth: 200, maxWidth: 200 }}>平台地址</TableCell>
                <Tooltip title="该渠道自 2025-12 起已结算（命中或未命中）的预测记录总条数"><TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>样本</TableCell></Tooltip>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>长期胜率</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>近10期</TableCell><TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>近20期</TableCell><TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>近30期</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>偏离(百分点)</TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                  <Tooltip title="进度条 = |偏离| / 阈值；红线 = 当前方向对应阈值"><span>达阈进度</span></Tooltip>
                </TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>趋势</TableCell><TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>状态</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={11} align="center" sx={{ py: 4, color: '#8a94a3' }}>没有符合条件的渠道</TableCell></TableRow>}
              {rows.map((r) => (
                <TableRow key={r.pid} hover>
                  <TableCell>{r.platform}<span style={{ color: '#8a94a3' }}> · </span><button type="button" className="ins-link" style={{ fontSize: 12.5, padding: 0 }} onClick={() => setHist({ id: r.pid, platform: r.platform, channel: r.channel })}>{r.channel}</button></TableCell>
                  <TableCell sx={{ width: 200, minWidth: 200, maxWidth: 200 }}><PlatformUrlLink url={r.url} /></TableCell>
                  <TableCell><SampleBadge n={r.sample} /></TableCell>
                  <TableCell><RateCI hits={Math.round(r.longRate * r.sample)} n={r.sample} /></TableCell>
                  <TableCell sx={{ fontWeight: 700, color: r.deviation < -r.threshold ? '#b23a3a' : r.deviation > r.threshold ? '#2e7d5b' : undefined }}>{pct(r.rate10)}</TableCell>
                  <TableCell>{pct(r.rate20)}</TableCell>
                  <TableCell>{pct(r.rate30)}</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: r.deviation < 0 ? '#b23a3a' : '#2e7d5b' }}>
                    {r.deviation > 0 ? '+' : ''}{Math.round(r.deviation * 10) / 10}
                  </TableCell>
                  <TableCell>
                    <GaugeBar value={Math.abs(r.deviation)} max={Math.max(r.threshold * 1.5, Math.abs(r.deviation))}
                      markers={[{ value: r.threshold, color: '#b23a3a', label: `阈值 ${r.threshold} 百分点` }]}
                      color={r.trend === 'cliff' ? '#e57373' : r.trend === 'rising' ? '#66bb6a' : '#b8c0cc'}
                      text={`${Math.abs(r.deviation).toFixed(1)}/${r.threshold}`} />
                  </TableCell>
                  <TableCell>
                    {r.trend === 'cliff' ? '📉 断崖' : r.trend === 'rising' ? '📈 火热' : '平稳'}
                  </TableCell>
                  <TableCell><LevelTag level={r.level as SmartLevel} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </section>
      <PredictionHistoryDialog open={!!hist} onClose={() => setHist(null)} platformId={hist?.id ?? null} platformName={hist?.platform} channelName={hist?.channel} />
    </>
  );
}
