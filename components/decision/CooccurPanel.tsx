'use client';

// 预测决策 · 号码同现矩阵：号码对同现 vs 均匀期望 + 卡方残差（观察工具）。
import { Alert, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { Loading, ErrorAlert, TABLE_SX } from '@/components/insights/SmartBits';
import HelpInfo, { HelpH, HelpTerm } from './HelpInfo';
import type { CooccurResult, PairRow } from '@/lib/insights/cooccur';

function PairTable({ rows, title, hint }: { rows: PairRow[]; title: string; hint: string }) {
  return (
    <section className="ins-card">
      <div className="ins-card-head"><h2>{title}</h2><span className="ins-muted">{hint}</span></div>
      <TableContainer className="ins-table-wrap">
        <Table size="small" stickyHeader sx={TABLE_SX}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>号码对</TableCell>
              <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>同现次数</TableCell>
              <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>期望</TableCell>
              <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>倍数</TableCell>
              <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                <Tooltip title="(实际−期望)/√期望，|残差|>2 粗略视为偏离显著"><span>残差</span></Tooltip>
              </TableCell>
              <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                <Tooltip title="距今多少期未一起开出"><span>共同遗漏</span></Tooltip>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={`${r.a}-${r.b}`} hover>
                <TableCell><span className="ins-num-chips"><span className="ins-num-chip" style={{ background: '#dfe3e8', color: '#3b4656' }}>{r.a}</span><span className="ins-num-chip" style={{ background: '#dfe3e8', color: '#3b4656' }}>{r.b}</span></span></TableCell>
                <TableCell align="right" sx={{ fontWeight: 700 }}>{r.count}</TableCell>
                <TableCell align="right">{r.expected}</TableCell>
                <TableCell align="right" sx={{ color: r.lift >= 1.3 ? '#2e7d5b' : r.lift <= 0.7 ? '#b23a3a' : undefined }}>{r.lift.toFixed(2)}x</TableCell>
                <TableCell align="right" sx={{ fontWeight: 700, color: Math.abs(r.residual) > 2 ? (r.residual > 0 ? '#2e7d5b' : '#b23a3a') : '#8a94a3' }}>{r.residual > 0 ? '+' : ''}{r.residual}</TableCell>
                <TableCell align="right">{r.gap} 期</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </section>
  );
}

export default function CooccurPanel({ reload = 0, apiBase = '/api/system/decision', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<CooccurResult>(`${apiBase}/cooccur?r=${reload}&until=${until}`);
  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  return (
    <>
      <Alert severity="warning" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        看哪些号码爱「一起开」、哪些很少碰面。<b>⚠️ 号码对很多、期数有限，大部分「规律」其实是巧合</b>——这是观察工具，不是预测神器，别据此重注。<b>点标题旁 ⓘ 看怎么读这张表</b>。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head"><h2>同现概览
          <HelpInfo summary="哪些号码爱『一起开』，哪些很少一起开" title="号码同现 · 怎么看">
            <HelpH>这是什么</HelpH>
            统计每对号码「一起出现」的次数，看看哪些号码爱结伴、哪些很少碰面。
            <HelpH>怎么看</HelpH>
            🔥最热 = 实际一起开远超随机预期；🧊最冷 = 远低于预期。重点看<b>「倍数」</b>（&gt;1 爱一起开）和<b>「残差」</b>（偏离随机的程度，绝对值&gt;2 会标色，越大越偏离）。
            <HelpH>名词解释</HelpH>
            <HelpTerm k="同现次数" v="这两个号实际一起开了几次。" />
            <HelpTerm k="期望" v="按纯随机算，它们「应该」一起开几次。" />
            <HelpTerm k="倍数" v="实际 ÷ 期望。1.5x = 比随机多一半。" />
            <HelpTerm k="残差" v="偏离随机的程度，正=偏多、负=偏少；绝对值>2 粗略算「显著」。" />
            <HelpTerm k="共同遗漏" v="这两个号多久没一起开了（期数）。" />
            <HelpH>注意（重要）</HelpH>
            号码对多达1176对、期数有限，<b>大部分「规律」其实是巧合</b>。这是观察工具，不是预测神器，切勿据此重注。
          </HelpInfo>
        </h2></div>
        <div className="ins-stats" style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr))' }}>
          <div className="ins-stat" style={{ borderLeftColor: '#4f7fc0' }}><div className="ins-stat-lbl">统计期数</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{data.totalDraws}</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#4f7fc0' }}><div className="ins-stat-lbl">每对期望同现</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{data.expectedPerPair}</div><div className="ins-stat-hint">次</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#4f7fc0' }}><div className="ins-stat-lbl">出现过的号码对</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{data.pairCount}</div><div className="ins-stat-hint">/ 1176 对</div></div>
        </div>
      </section>

      <div className="nm-two">
        <PairTable rows={data.hot} title="🔥 最热同现 Top" hint="残差最高（实际远超期望）" />
        <PairTable rows={data.cold} title="🧊 最冷同现 Top" hint="残差最低（实际远低于期望）" />
      </div>
    </>
  );
}