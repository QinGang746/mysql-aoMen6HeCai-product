'use client';

// 预测决策 · 信号日报：最新一期 vs 上一开奖日的信号变化（新增/升级/降级/消失）。
import { Alert, Table, TableBody, TableContainer, TableHead, TableRow, TableCell } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { LevelTag, Loading, ErrorAlert, TABLE_SX } from '@/components/insights/SmartBits';
import HelpInfo, { HelpH, HelpTerm } from './HelpInfo';
import type { DailyDiff } from '@/lib/insights/daily';
import type { SignalRow } from '@/lib/insights/signalsTable';
import type { SmartLevel } from '@/lib/insights/signal';

const LEVEL_LABEL: Record<SmartLevel, string> = { high: '强提醒', medium: '提醒', watch: '关注中', none: '—' };

function SignalMini({ rows, from }: { rows: SignalRow[]; from?: SmartLevel[] }) {
  if (!rows.length) return <div className="ins-empty" style={{ padding: '10px 4px', color: '#8a94a3', fontSize: 12 }}>无</div>;
  return (
    <TableContainer className="ins-table-wrap">
      <Table size="small" stickyHeader sx={TABLE_SX}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>维度</TableCell>
            <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>对象</TableCell>
            <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>当前值</TableCell>
            <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>级别</TableCell>
            <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>建议</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={r.key} hover>
              <TableCell>{r.dimensionLabel}</TableCell>
              <TableCell sx={{ fontWeight: 600 }}>{r.objectLabel}</TableCell>
              <TableCell>{r.valueText}</TableCell>
              <TableCell>
                {from ? <span style={{ fontSize: 11, color: '#8a94a3' }}>{LEVEL_LABEL[from[i]]} → </span> : null}
                <LevelTag level={r.level} />
              </TableCell>
              <TableCell sx={{ whiteSpace: 'normal', minWidth: 160, color: '#5f6b7a' }}>{r.advice}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export default function DailyPanel({ reload = 0, apiBase = '/api/system/decision', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<DailyDiff>(`${apiBase}/daily?r=${reload}&until=${until}`);
  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  const c = data.counts;
  const stats = [
    { label: '新增信号', n: c.added, color: '#2e7d5b' },
    { label: '升级', n: c.upgraded, color: '#b23a3a' },
    { label: '降级', n: c.downgraded, color: '#3f6fb0' },
    { label: '消失', n: c.removed, color: '#8a94a3' },
  ];

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        对比 <b>{data.date || '—'}</b>（最新一期）与 <b>{data.prevDate || '—'}</b>（上一开奖日）的信号总表：本期 {c.total} 条 / 上期 {c.prevTotal} 条。升级=级别升高（更值得注意），降级=级别回落，消失=不再触发阈值。仅供观察，不构成投注建议。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head"><h2>今日变化摘要
          <HelpInfo summary="今天比昨天，哪些信号新出现/变强/变弱/消失" title="信号日报 · 怎么看">
            <HelpH>这是什么</HelpH>
            把「最新一期」和「上一期」的信号放在一起对比，告诉你这一天之间发生了什么变化，不用自己翻两天的表。
            <HelpH>怎么看</HelpH>
            先看顶部四个数字快速了解变化量，再往下翻明细：
            <HelpTerm k="🆕 新增" v="今天新冒出来、上期没有的信号。" />
            <HelpTerm k="⬆ 升级" v="信号变强了（比如从「关注中」升到「强提醒」），更值得注意。" />
            <HelpTerm k="⬇ 降级" v="信号变弱了，热度回落。" />
            <HelpTerm k="❌ 消失" v="上期有、今天不再触发的信号。" />
            <HelpH>名词解释</HelpH>
            <HelpTerm k="级别" v="强提醒（红）> 提醒（黄）> 关注中（蓝），颜色越深越值得留意。" />
            <HelpH>注意</HelpH>
            信号是历史数据的统计触发，不是预测保证；仅供观察。
          </HelpInfo>
        </h2><span className="ins-muted">{data.date} vs {data.prevDate}</span></div>
        <div className="ins-stats" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
          {stats.map((s) => (
            <div key={s.label} className="ins-stat" style={{ borderLeftColor: s.color }}>
              <div className="ins-stat-lbl">{s.label}</div>
              <div className="ins-stat-val" style={{ color: s.color, fontSize: 22 }}>{s.n}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="ins-card">
        <div className="ins-card-head"><h2>🆕 新增信号（{c.added}）</h2><span className="ins-muted">本期新触发阈值</span></div>
        <SignalMini rows={data.added} />
      </section>

      <div className="nm-two">
        <section className="ins-card">
          <div className="ins-card-head"><h2>⬆ 升级（{c.upgraded}）</h2></div>
          <SignalMini rows={data.upgraded.map((x) => x.row)} from={data.upgraded.map((x) => x.from)} />
        </section>
        <section className="ins-card">
          <div className="ins-card-head"><h2>⬇ 降级（{c.downgraded}）</h2></div>
          <SignalMini rows={data.downgraded.map((x) => x.row)} from={data.downgraded.map((x) => x.from)} />
        </section>
      </div>

      <section className="ins-card">
        <div className="ins-card-head"><h2>❌ 消失信号（{c.removed}）</h2><span className="ins-muted">上期有、本期不再触发</span></div>
        <SignalMini rows={data.removed} />
      </section>
    </>
  );
}