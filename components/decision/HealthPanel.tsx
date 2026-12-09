'use client';

// 预测决策 · 数据健康看板：开奖/预测覆盖缺口 + 静默平台（运维观察）。
import { Alert, Table, TableBody, TableContainer, TableHead, TableRow, TableCell } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { Loading, ErrorAlert, TABLE_SX } from '@/components/insights/SmartBits';
import HelpInfo, { HelpH, HelpTerm } from './HelpInfo';

type Health = {
  latestDraw: string | null; latestPred: string | null;
  drawCount: number; predCount: number;
  missing: { d: string; i: string }[];
  silent: { pid: number; platform: string; latest: string; behind: number }[];
};

export default function HealthPanel({ reload = 0, apiBase = '/api/system/decision' }: { reload?: number; apiBase?: string }) {
  const { data, loading, error } = useApi<Health>(`${apiBase}/health?r=${reload}`);
  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        数据运维观察：开奖库与预测记录的覆盖缺口、长期未更新的平台。缺预测日期=有开奖但无预测记录；静默平台=最新预测落后于最新开奖的天数。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head"><h2>数据概览
          <HelpInfo summary="数据有没有缺口：哪些天没预测、哪些平台停更" title="数据健康 · 怎么看">
            <HelpH>这是什么</HelpH>
            给数据做「体检」，帮你发现维护问题：哪些开奖日忘了录预测、哪些平台很久没更新。
            <HelpH>名词解释</HelpH>
            <HelpTerm k="缺预测日期" v="那天有开奖结果，但一条预测记录都没有（可能漏录了）。" />
            <HelpTerm k="静默平台" v="最新预测日期落后于最新开奖的平台。「落后天数」越大，停更越久（≥7天标红）。" />
            <HelpH>怎么用</HelpH>
            看顶部四个数字了解整体；缺预测的日期去「预测数据」补录；静默平台确认是否还在运营。
          </HelpInfo>
        </h2></div>
        <div className="ins-stats" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
          <div className="ins-stat" style={{ borderLeftColor: '#4f7fc0' }}><div className="ins-stat-lbl">开奖期数</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{data.drawCount}</div><div className="ins-stat-hint">最新 {data.latestDraw ?? '—'}</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#4f7fc0' }}><div className="ins-stat-lbl">预测记录</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{data.predCount}</div><div className="ins-stat-hint">最新 {data.latestPred ?? '—'}</div></div>
          <div className="ins-stat" style={{ borderLeftColor: data.missing.length ? '#b23a3a' : '#2e7d5b' }}><div className="ins-stat-lbl">缺预测日期</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{data.missing.length}</div><div className="ins-stat-hint">近 90 期内</div></div>
          <div className="ins-stat" style={{ borderLeftColor: data.silent.length ? '#9a6200' : '#2e7d5b' }}><div className="ins-stat-lbl">静默平台</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{data.silent.length}</div><div className="ins-stat-hint">落后最新开奖</div></div>
        </div>
      </section>

      <div className="nm-two">
        <section className="ins-card">
          <div className="ins-card-head"><h2>缺预测的开奖日（{data.missing.length}）</h2></div>
          <TableContainer className="ins-table-wrap">
            <Table size="small" stickyHeader sx={TABLE_SX}>
              <TableHead><TableRow>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>日期</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>期号</TableCell>
              </TableRow></TableHead>
              <TableBody>
                {data.missing.length === 0 && <TableRow><TableCell colSpan={2} align="center" sx={{ py: 3, color: '#8a94a3' }}>覆盖完整，无缺口</TableCell></TableRow>}
                {data.missing.map((m) => <TableRow key={m.d} hover><TableCell>{m.d}</TableCell><TableCell>{m.i}期</TableCell></TableRow>)}
              </TableBody>
            </Table>
          </TableContainer>
        </section>

        <section className="ins-card">
          <div className="ins-card-head"><h2>静默平台（{data.silent.length}）</h2><span className="ins-muted">按落后天数降序</span></div>
          <TableContainer className="ins-table-wrap">
            <Table size="small" stickyHeader sx={TABLE_SX}>
              <TableHead><TableRow>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>平台</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>最新预测</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>落后天数</TableCell>
              </TableRow></TableHead>
              <TableBody>
                {data.silent.length === 0 && <TableRow><TableCell colSpan={3} align="center" sx={{ py: 3, color: '#8a94a3' }}>全部平台已跟随最新开奖</TableCell></TableRow>}
                {data.silent.map((p) => (
                  <TableRow key={p.pid} hover>
                    <TableCell>{p.platform}</TableCell>
                    <TableCell>{p.latest}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700, color: p.behind >= 7 ? '#b23a3a' : '#9a6200' }}>{p.behind}</TableCell>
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