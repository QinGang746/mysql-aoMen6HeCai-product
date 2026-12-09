'use client';

// 预测决策 · 杀肖准确率：按平台统计 2肖/4肖 已结算预测的命中准确率（直接用 hit_result）。
import { useMemo, useState } from 'react';
import { Alert, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, TextField, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { Loading, ErrorAlert, RateCI, SampleDetail, pct, PICKER_SX, TABLE_SX } from '@/components/insights/SmartBits';
import HelpInfo, { HelpH, HelpTerm } from './HelpInfo';
import type { KillResult } from '@/lib/insights/kill';

export default function KillPanel({ reload = 0, apiBase = '/api/system/decision', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<KillResult>(`${apiBase}/kill?r=${reload}&until=${until}`);
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    if (!data) return [];
    const kw = q.trim();
    return kw ? data.rows.filter((r) => r.platform.includes(kw)) : data.rows;
  }, [data, q]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        统计各平台 <b>2肖 / 4肖</b> 小 N 生肖类预测的已结算命中准确率（直接采用库里 hit_result，不重新判定杀/跟随语义）。基线 = 该两类全局经验命中率 {pct(data.total.baseline)}（{data.total.hits}/{data.total.n}）；准确率高于基线 = 杀得准。样本 &lt;30 灰显。仅供观察，不构成投注建议。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>杀肖准确率排行
            <HelpInfo summary="各平台『杀生肖』猜得准不准的排行" title="杀肖准确率 · 怎么看">
              <HelpH>这是什么</HelpH>
              「杀肖」= 预测「特码<b>不会</b>开这几个生肖」。本表按<b>平台</b>汇总其 2肖 / 4肖 栏目已开奖记录的<b>命中结果</b>（命中 = 这一注按库里结算判定为猜对），算出杀肖准确率并排名。
              <HelpH>计算步骤（一行一步）</HelpH>
              <div style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, lineHeight: 1.9, whiteSpace: 'pre-wrap', background: '#f6f8fb', border: '1px solid #e5e9ef', borderRadius: 6, padding: '6px 10px' }}>
{`① 取数范围 = 该平台下 类型 ∈ {2肖, 4肖} 且 已开奖（命中/未命中）的预测记录；待开奖不计
② 样本 n   = 这些记录的条数（平台内所有 2肖/4肖 栏目合计）
③ 命中数 h = 其中 hit_result = 命中 的条数
④ 准确率   rate     = h ÷ n
⑤ 基线     baseline = 全部平台 2肖/4肖：总命中 ÷ 总结算（加权，含该平台自身）
⑥ 可信区间 [lo, hi] = Wilson 95%（样本越少区间越宽）
⑦ 偏离     = (rate − baseline) × 100   （百分点，正数 = 比平均杀得准）
⑧ 可信标记 reliable = n ≥ 30（固定门槛，非阈值设置项）`}
              </div>
              <HelpH>举例</HelpH>
              某平台 2肖/4肖 合计 n=60，h=45 → 准确率 75%；全局基线 70% → 偏离 +5 百分点，且 60≥30 → 可信加粗。另一平台 n=12、h=10 → 准确率 83% 很高，但 n&lt;30 → 灰显⚠，样本太少不作结论。
              <HelpH>怎么看这张表</HelpH>
              按<b>准确率从高到低</b>排。看「偏离」：正数（绿）= 比大家平均杀得准；负数（红）= 比平均差。样本≥30 且偏离为正的加粗，比较可信。
              <HelpH>名词解释</HelpH>
              <HelpTerm k="样本" v="该平台 2肖/4肖 已开奖记录数（命中+未命中，待开奖不计）；少于30灰显⚠。" />
              <HelpTerm k="准确率" v="命中数 ÷ 样本；方括号 [lo–hi] 是 Wilson 95% 可信范围。" />
              <HelpTerm k="基线" v="全部平台 2肖/4肖 的总命中 ÷ 总结算，用来比较。" />
              <HelpTerm k="栏目数" v="这个平台有几个 2肖/4肖 栏目参与了统计。" />
              <HelpTerm k="偏离" v="(准确率 − 基线) × 100，正数=杀得比平均准。" />
              <HelpH>注意</HelpH>
              直接采用库里已判定的命中结果，不重新判定杀/跟随语义；历史表现不代表未来，仅供观察。
            </HelpInfo>
          </h2>
          <span className="ins-muted">共 {data.rows.length} 个平台 · 按准确率降序</span>
          <div className="ins-toolbar" data-no-export>
            <TextField size="small" placeholder="搜索平台" value={q} onChange={(e) => setQ(e.target.value)}
              sx={{ ...PICKER_SX, width: 160, '& .MuiInputBase-root': { height: 30, minHeight: 30, fontSize: 12 } }} />
          </div>
        </div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>排名</TableCell>
                <TableCell sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>平台</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>类型</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>栏目数</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                  <Tooltip title="样本 = 该平台 2肖/4肖 已开奖记录数（命中 + 未命中；待开奖不计）"><span>样本</span></Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>准确率</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>基线</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="(准确率 − 基线) × 100，正值=杀得比平均准"><span>偏离(百分点)</span></Tooltip>
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={8} align="center" sx={{ py: 4, color: '#8a94a3' }}>暂无 2肖/4肖 已结算数据</TableCell></TableRow>}
              {rows.map((r, i) => (
                <TableRow key={r.platform} hover>
                  <TableCell sx={{ color: '#8a94a3' }}>{i + 1}</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{r.platform}</TableCell>
                  <TableCell>{r.types.join(' / ')}</TableCell>
                  <TableCell align="right">{r.channels}</TableCell>
                  <TableCell align="right"><SampleDetail n={r.n} hits={r.hits} hitLabel="准" /></TableCell>
                  <TableCell align="right"><RateCI hits={r.hits} n={r.n} bold={r.reliable && r.deviation > 0} /></TableCell>
                  <TableCell align="right">{pct(r.baseline)}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, color: r.deviation > 0 ? '#2e7d5b' : r.deviation < 0 ? '#b23a3a' : undefined }}>
                    {r.deviation > 0 ? '+' : ''}{r.deviation}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </section>
    </>
  );
}