'use client';

// 开奖侧 · 重肖重号：重肖/重号 遗漏统计（某对象连续两期都出现=一次「重」；看当前未出现期数 vs 历史最高）。
import { useState } from 'react';
import { Alert, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { Loading, ErrorAlert, TABLE_SX } from '@/components/insights/SmartBits';
import GaugeBar from '@/components/insights/GaugeBar';
import HelpInfo, { HelpH, HelpTerm } from './HelpInfo';
import type { PatternResult } from '@/lib/insights/pattern';

type Thresholds = {
  zodiac: number; number: number;
  summaryZodiac: number; summaryNumber: number; summaryColor?: number; summaryWuxing?: number;
  summaryParity?: number; summarySize?: number; summaryJiaYe?: number; summaryHead?: number; summaryTail?: number;
};
type Data = PatternResult & { thresholds?: Thresholds };
// 汇总行 → 门槛 / 标签色
const SUMMARY_TH: Record<string, keyof Thresholds> = {
  重号: 'summaryNumber', 重肖: 'summaryZodiac', 重波: 'summaryColor', 重行: 'summaryWuxing',
  重单双: 'summaryParity', 重大小: 'summarySize', 重家野: 'summaryJiaYe', 重号头: 'summaryHead', 重号尾: 'summaryTail',
};
const SUMMARY_STYLE: Record<string, { bg: string; fg: string }> = {
  重号: { bg: '#fdeeea', fg: '#a1262b' }, 重肖: { bg: '#e4edf8', fg: '#2f5f9f' },
  重波: { bg: '#fde8f3', fg: '#9a2a6b' }, 重行: { bg: '#e6f3e8', fg: '#2e7d4f' },
  重单双: { bg: '#eef3fb', fg: '#2f5f9f' }, 重大小: { bg: '#fff4e0', fg: '#9a6200' },
  重家野: { bg: '#f1ecf9', fg: '#6a1b9a' }, 重号头: { bg: '#e0f5f3', fg: '#00695c' },
  重号尾: { bg: '#fde8f3', fg: '#9a2a6b' },
};

// 提醒判定：≥阈值=提醒(红)；≥阈值×80%=关注(橙)；阈值停用(0)=不提醒
function alertOf(gap: number, th: number): { text: string; color: string; bg: string } | null {
  if (!th || th <= 0) return null;
  if (gap >= th) return { text: '提醒', color: '#a1262b', bg: '#fde0e0' };
  if (gap >= th * 0.8) return { text: '关注', color: '#9a6200', bg: '#fdf0cf' };
  return null;
}

export default function PatternPanel({ reload = 0, apiBase = '/api/system/decision', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<Data>(`${apiBase}/pattern?r=${reload}&until=${until}`);
  const [kind, setKind] = useState<'all' | '重肖' | '重号'>('all');
  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;
  const s = data.stats;
  const th = data.thresholds ?? { zodiac: 0, number: 0, summaryZodiac: 0, summaryNumber: 0, summaryColor: 0, summaryWuxing: 0, summaryParity: 0, summarySize: 0, summaryJiaYe: 0, summaryHead: 0, summaryTail: 0 };
  const rows = (data.omissions ?? []).filter((r) => kind === 'all' || r.kind === kind);
  const summaries = data.summaries ?? [];

  return (
    <>
      <Alert severity="warning" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        <b>观察工具，非预测依据</b>：「重」= 同一生肖/号码在<b>连续两期</b>都开出。下表看每个生肖/号码距上一次「重」已隔多少期，以及历史最长隔过多少期。开奖独立随机，历史节奏不代表未来。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head"><h2>节奏概览
          <HelpInfo summary="重肖/重号 的遗漏统计（当前未出现期数 vs 历史最高）" title="重肖重号遗漏 · 怎么看">
            <HelpH>这是什么</HelpH>
            对每个生肖（重肖）和每个号码（重号），统计「连续两期都开出」这种现象的间隔：现在隔了多少期没出现、历史上最长隔过多少期。
            <HelpH>计算步骤（一行一步）</HelpH>
            <div style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, lineHeight: 1.9, whiteSpace: 'pre-wrap', background: '#f6f8fb', border: '1px solid #e5e9ef', borderRadius: 6, padding: '6px 10px' }}>
{`① 重号：特码在第 i 期和第 i-1 期都等于该号码 → 记一次「重」
② 重肖：特肖在第 i 期和第 i-1 期都等于该生肖 → 记一次「重」
③ 未出现期数 = 距上一次「重」隔了多少期（最新一期刚重 = 0）
④ 历史最高期数 = 历史上两次「重」之间最长的间隔`}
            </div>
            <HelpH>举例</HelpH>
            例：最近重号=33、上次重号=11、间隔期数=9（距今已 9 期没有重号）、历史最大间隔=33（历史上两次重号之间最长隔过 33 期）。
            <HelpH>怎么看这张表</HelpH>
            按「未出现期数」从大到小排。<b>未出现 ≥ 历史最高 × 90%</b> 标红（接近历史极值）。「达阈%」= 未出现 ÷ 历史最高。「<b>重过次数</b>」= 历史上该对象重过几次（0=从未，排到末尾且不提醒）。「<b>提醒</b>」列 = 距今未重 ≥ 阈值设置·重肖重号 对应门槛 → 提醒（红），≥ 门槛×80% → 关注（橙）；门槛在阈值设置里调（单个重肖/单个重号，以及汇总特码/特肖/特波/五行/单双/大小/家野/号头/号尾 9 类）。右侧「<b>汇总</b>」看特码/特肖连续两期相同的整体节奏：最近重的是哪个、上次重的是哪个、两次事件相隔几期、历史最长一次隔了几期。可切换只看重肖/重号。
            <HelpH>注意</HelpH>
            开奖独立随机，历史间隔<b>不能预测下期</b>，仅作观察。
          </HelpInfo>
        </h2>
          <span className="ins-muted">统计 {s.draws} 期（除首期）</span>
          <div className="ins-toolbar" data-no-export>
            {(['all', '重肖', '重号'] as const).map((k) => (
              <button key={k} className={`ins-toggle${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>{k === 'all' ? '全部' : k}</button>
            ))}
          </div>
        </div>
        <div className="ins-stats" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
          <div className="ins-stat" style={{ borderLeftColor: '#b23a3a' }}><div className="ins-stat-lbl">平均重号</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{s.avgRepeat}</div><div className="ins-stat-hint">个/期</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#3f6fb0' }}><div className="ins-stat-lbl">平均邻号</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{s.avgAdjacent}</div><div className="ins-stat-hint">个/期</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#2e7d5b' }}><div className="ins-stat-lbl">平均连号组</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{s.avgConsec}</div><div className="ins-stat-hint">组/期</div></div>
          <div className="ins-stat" style={{ borderLeftColor: '#8a94a3' }}><div className="ins-stat-lbl">无重号期占比</div><div className="ins-stat-val" style={{ fontSize: 22 }}>{(s.zeroRepeatRate * 100).toFixed(1)}%</div><div className="ins-stat-hint">重号分布 {s.repeatDist.join('/')}</div></div>
        </div>
      </section>

      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <section className="ins-card" style={{ flex: '1.35 1 420px', minWidth: 0 }}>
        <div className="ins-card-head">
          <h2>重肖 / 重号 遗漏表</h2>
          <span className="ins-muted">共 {rows.length} 行 · 按未出现期数倒序 · 红字=接近历史最高</span>
        </div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>类型</TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>内容</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                  <Tooltip title="距上一次「连续两期都开出」隔了多少期（最新一期刚重 = 0）"><span>未出现期数</span></Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="历史上两次「重」之间最长的间隔期数"><span>历史最高期数</span></Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="未出现期数 ÷ 历史最高期数；≥90% 标红"><span>达阈%</span></Tooltip>
                </TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                  <Tooltip title="进度条 = 当前未出现期数 / 提醒阈值；红线 = 阈值"><span>阈值进度</span></Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="历史上该对象发生「重」（特码/特肖连续两期相同）的次数；0=从未重过"><span>重过次数</span></Tooltip>
                </TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                  <Tooltip title={`提醒规则：距今未重 ≥ 阈值设置·重肖重号 对应门槛 → 提醒（红）；≥ 门槛×80% → 关注（橙）；从未重过的对象不提醒。当前门槛：单个重肖 ${th.zodiac || '停用'} 期 / 单个重号 ${th.number || '停用'} 期`}><span>提醒</span></Tooltip>
                </TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>最近出现</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4, color: '#8a94a3' }}>暂无数据</TableCell></TableRow>}
              {rows.map((r) => {
                const ratio = r.maxGap > 0 ? Math.round((r.gap / r.maxGap) * 100) : 0;
                const hot = r.maxGap > 0 && ratio >= 90;
                const sum = r.label === '汇总 · 任意';
                return (
                  <TableRow key={`${r.kind}-${r.label}`} hover sx={sum ? { background: '#f4f7fb' } : undefined}>
                    <TableCell><span className="ins-tag" style={{ background: r.kind === '重肖' ? '#e4edf8' : '#fdeeea', color: r.kind === '重肖' ? '#2f5f9f' : '#a1262b' }}>{r.kind}</span></TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>{sum ? <span className="ins-tag" style={{ background: '#fff3cd', color: '#7a5a10', marginRight: 6 }}>汇总</span> : null}{r.label}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700, color: hot ? '#a1262b' : '#1f1f1f', background: hot ? '#fde0e0' : undefined }}>{r.lastDate ? `${r.gap} 期` : <span style={{ color: '#8a94a3', fontWeight: 400 }}>从未</span>}</TableCell>
                    <TableCell align="right">{r.maxGap > 0 ? `${r.maxGap} 期` : '—'}</TableCell>
                    <TableCell align="right" sx={{ color: hot ? '#a1262b' : '#3f6fb0' }}>{r.maxGap > 0 ? `${ratio}%` : '—'}</TableCell>
                    <TableCell>
                      {(() => {
                        const target = sum
                          ? (r.kind === '重肖' ? th.summaryZodiac : th.summaryNumber)
                          : (r.kind === '重肖' ? th.zodiac : th.number);
                        if (!target) return <span style={{ color: '#b8c0cc', fontSize: 11 }}>停用</span>;
                        const on = r.gap >= target;
                        const watch = !on && r.gap >= target * 0.8;
                        return <GaugeBar value={r.gap} max={Math.max(target, r.gap, r.maxGap)}
                          markers={[{ value: target, color: '#b23a3a', label: `阈值 ${target} 期` }]}
                          color={on ? '#e57373' : watch ? '#f0ad4e' : '#90caf9'}
                          text={`${r.gap}/${target}`} width={110} />;
                      })()}
                    </TableCell>
                    <TableCell align="right">{r.count > 0 ? `${r.count} 次` : <span style={{ color: '#8a94a3' }}>从未</span>}</TableCell>
                    <TableCell>{(() => { if (!r.lastDate) return <span style={{ color: '#8a94a3' }}>从未</span>; const a = alertOf(r.gap, r.kind === '重肖' ? th.zodiac : th.number); return a ? <span className="ins-tag" style={{ color: a.color, background: a.bg, fontWeight: 700 }}>{a.text}</span> : <span style={{ color: '#b8c0cc' }}>—</span>; })()}</TableCell>
                    <TableCell sx={{ color: '#8a94a3' }}>{r.lastDate ?? '从未出现'}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </section>

      <section className="ins-card" style={{ flex: '1 1 320px', minWidth: 0 }}>
        <div className="ins-card-head">
          <h2>汇总（特码 / 特肖 / 特波 / 五行 / 单双 / 大小 / 家野 / 号头 / 号尾）</h2>
          <span className="ins-muted">最近重 → 最近日期 → 距今未重 → 历史最大间隔 → 提醒 → 上次重 → 上次日期</span>
        </div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>类型</TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>最近重</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="最近一次重事件发生的日期"><span>最近日期</span></Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="距今未重期数：最近一次「重」到最新一期隔了多少期（最新一期刚重 = 0）"><span>间隔期数</span></Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>历史最大间隔</TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                  <Tooltip title={`提醒规则：距今未重 ≥ 门槛 → 提醒；≥ 门槛×80% → 关注。当前门槛：汇总重肖 ${th.summaryZodiac || '停用'} / 汇总重号 ${th.summaryNumber || '停用'} / 汇总重波 ${th.summaryColor || '停用'} / 汇总重行 ${th.summaryWuxing || '停用'} / 汇总重单双 ${th.summaryParity || '停用'} / 汇总重大小 ${th.summarySize || '停用'} / 汇总重家野 ${th.summaryJiaYe || '停用'} / 汇总重号头 ${th.summaryHead || '停用'} / 汇总重号尾 ${th.summaryTail || '停用'} 期`}><span>提醒</span></Tooltip>
                </TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>上次重</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="上一次重事件发生的日期"><span>上次日期</span></Tooltip>
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {summaries.length === 0 && <TableRow><TableCell colSpan={8} align="center" sx={{ py: 3, color: '#8a94a3' }}>暂无数据</TableCell></TableRow>}
              {summaries.map((r) => (
                <TableRow key={`${r.kind}-summary`} hover>
                  <TableCell><span className="ins-tag" style={{ background: SUMMARY_STYLE[r.kind]?.bg ?? '#eee', color: SUMMARY_STYLE[r.kind]?.fg ?? '#555' }}>{r.kind}</span></TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>{r.lastVal ?? '—'}</TableCell>
                  <TableCell sx={{ color: '#8a94a3' }}>{r.lastDate ?? '从未出现'}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, color: '#1f1f1f' }}>{r.interval != null ? `${r.interval} 期` : '—'}</TableCell>
                  <TableCell align="right" sx={{ color: '#3f6fb0' }}>{r.maxGap != null ? `${r.maxGap} 期` : '—'}</TableCell>
                  <TableCell>{(() => { const a = alertOf(r.gapNow, Number(th[SUMMARY_TH[r.kind] ?? 'summaryNumber'] ?? 0)); return a ? <span className="ins-tag" style={{ color: a.color, background: a.bg, fontWeight: 700 }}>{a.text}</span> : <span className="ins-tag" style={{ color: '#8a94a3', background: '#f1f3f6' }}>未达</span>; })()}</TableCell>
                  <TableCell>{r.prevVal ?? '—'}</TableCell>
                  <TableCell sx={{ color: '#8a94a3' }}>{r.prevDate ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <div style={{ marginTop: 0.75, fontSize: 11, color: '#8a94a3', padding: '6px 10px 0' }}>
          「重」= 特码/特肖/特波色/五行/单双/大小/家野/号头/号尾 在连续两期相同。「间隔期数」= 距今未重期数（最近一次重 → 最新一期，刚重=0）；「历史最大间隔」= 历史上两次重事件之间最长的间隔。
        </div>
      </section>
      </div>
    </>
  );
}
