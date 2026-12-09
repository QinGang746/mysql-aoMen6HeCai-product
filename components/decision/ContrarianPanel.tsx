'use client';

// 预测决策 · 反向明灯榜：命中率显著低于本类型基线的渠道（反着买）。
import { useMemo, useState } from 'react';
import { Alert, MenuItem, Select, Table, TableBody, TableContainer, TableHead, TableRow, TableCell, TextField, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { LevelTag, Loading, ErrorAlert, RateCI, SampleDetail, pct, PICKER_SX, TABLE_SX } from '@/components/insights/SmartBits';
import HelpInfo, { HelpH, HelpTerm } from './HelpInfo';
import PlatformUrlLink from '@/components/PlatformUrlLink';
import type { ContrarianResult } from '@/lib/insights/contrarian';

export default function ContrarianPanel({ reload = 0, apiBase = '/api/system/decision', until = '' }: { reload?: number; apiBase?: string; until?: string }) {
  const { data, loading, error } = useApi<ContrarianResult>(`${apiBase}/contrarian?r=${reload}&until=${until}`);
  const [type, setType] = useState('all');
  const [lampOnly, setLampOnly] = useState(false);
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    if (!data) return [];
    const kw = q.trim();
    return data.rows.filter((r) => {
      if (type !== 'all' && r.type !== type) return false;
      if (lampOnly && !r.lamp) return false;
      if (kw && !`${r.platform}${r.channel}`.includes(kw)) return false;
      return true;
    });
  }, [data, type, lampOnly, q]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert error={error} />;
  if (!data) return null;

  const lampCount = data.rows.filter((r) => r.lamp).length;

  return (
    <>
      <Alert severity="info" icon={<InfoOutlined />} sx={{ py: 0.25, '& .MuiAlert-message': { fontSize: 12, lineHeight: 1.6 } }}>
        🔦 <b>明灯</b> = 长期猜错、明显比同类平均差的栏目，它推荐的往往不开，可「反着买」它杀的生肖参考。带 🔦 标记的是统计确认偏弱的（非运气）。<b>点标题旁 ⓘ 看小白解读</b>。历史表现不代表未来，不构成投注建议。
      </Alert>

      <section className="ins-card">
        <div className="ins-card-head">
          <h2>反向明灯榜
            <HelpInfo summary="找出『老是猜错』的平台栏目，反着买参考" title="反向明灯榜 · 怎么看">
              <HelpH>这是什么</HelpH>
              找出「命中率显著低于同类平均」的平台栏目——它推荐的常不开，反过来买它<b>杀的生肖</b>反而有价值，所以叫「反向明灯」。
              <HelpH>计算步骤（一行一步）</HelpH>
              <div style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, lineHeight: 1.9, whiteSpace: 'pre-wrap', background: '#f6f8fb', border: '1px solid #e5e9ef', borderRadius: 6, padding: '6px 10px' }}>
{`① 样本 n   = 该栏目「已开奖」的预测条数（命中 + 未命中；待开奖不计）
② 命中数 h = 其中 hit_result = 命中 的条数
③ 命中率   rate     = h ÷ n
④ 类型基线 baseline = 同类型（如 9肖）所有栏目：总命中 ÷ 总结算
⑤ 可信区间 [lo, hi] = Wilson 95%（样本越少区间越宽，越不可信）
⑥ 偏离     = (rate − baseline) × 100   （百分点，负数 = 比平均差）
⑦ 明灯判定（minN = 阈值设置·反向明灯·样本门槛，默认 30）：
     n ≥ minN 且 hi < baseline        → 🔦 明灯（强提醒，打反买它杀的肖）
     n ≥ minN 且 rate < baseline      → 偏暗（关注，反着参考）
     n < minN  且 rate < baseline     → 样本不足（观察，不下结论）`}
              </div>
              <HelpH>举例</HelpH>
              某 9肖 栏目：n=40，h=20 → rate=50%；9肖基线 75%；Wilson 区间约 [35%, 65%]；上限 65% &lt; 75% 且 40≥30 → <b>🔦 明灯</b>。另一栏目 n=10、h=3：虽然命中率只有 30%，但 n&lt;30 → 只算「样本不足」。
              <HelpH>怎么看这张表</HelpH>
              每行一个栏目。看<b>「偏离」</b>：负得越多越暗；带 <b>🔦明灯</b> 的是统计上确认「确实比平均差」的，最值得反着参考。「只看明灯」可筛选。
              <HelpH>名词解释</HelpH>
              <HelpTerm k="样本" v="已开奖（命中+未命中）的预测条数；待开奖不计。少于门槛会灰显⚠。" />
              <HelpTerm k="命中率" v="命中数 ÷ 样本；方括号 [lo–hi] 是 Wilson 95% 可信范围。" />
              <HelpTerm k="类型基线" v="同类型全部栏目的平均命中率，用来比较它算好还是差。" />
              <HelpTerm k="偏离" v="(命中率 − 类型基线) × 100，负数=比平均差。" />
              <HelpTerm k="门槛 minN" v="阈值设置 → 反向明灯 → 样本门槛，默认 30；调高更保守、误报少，调低明灯多但小样本偶然性大。" />
              <HelpH>注意</HelpH>
              历史猜错不代表未来一定错；仅供观察参考，不构成投注建议。
            </HelpInfo>
          </h2>
          <span className="ins-muted">共 {data.rows.length} 个渠道 · 显著明灯 {lampCount} 个</span>
          <div className="ins-toolbar" data-no-export>
            <TextField size="small" placeholder="搜索平台 / 栏目" value={q} onChange={(e) => setQ(e.target.value)}
              sx={{ ...PICKER_SX, width: 160, '& .MuiInputBase-root': { height: 30, minHeight: 30, fontSize: 12 } }} />
            <Select value={type} onChange={(e) => setType(e.target.value)} sx={{ ...PICKER_SX, minWidth: 96, fontSize: 12 }}>
              <MenuItem value="all" sx={{ fontSize: 12.5 }}>全部类型</MenuItem>
              {data.types.map((t) => <MenuItem key={t.type} value={t.type} sx={{ fontSize: 12.5 }}>{t.type}（{t.n}）</MenuItem>)}
            </Select>
            <button className={`ins-toggle ${lampOnly ? 'on' : ''}`} onClick={() => setLampOnly((x) => !x)}>
              {lampOnly ? '显示全部' : '只看明灯'}
            </button>
          </div>
        </div>
        <TableContainer className="ins-table-wrap">
          <Table size="small" stickyHeader sx={TABLE_SX}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>平台 · 栏目</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f', width: 200, minWidth: 200, maxWidth: 200 }}>平台地址</TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>类型</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>
                  <Tooltip title="样本 = 该栏目已开奖的预测条数（命中 + 未命中；待开奖不计）"><span>样本</span></Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ bgcolor: '#DDF0C4 !important', color: '#1f1f1f' }}>命中率</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>类型基线</TableCell>
                <TableCell align="right" sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>
                  <Tooltip title="(命中率 − 类型基线) × 100，负值=偏暗（反着买有价值）"><span>偏离(百分点)</span></Tooltip>
                </TableCell>
                <TableCell sx={{ bgcolor: '#D9E4F5 !important', color: '#1f1f1f' }}>状态</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={8} align="center" sx={{ py: 4, color: '#8a94a3' }}>没有符合条件的渠道</TableCell></TableRow>}
              {rows.map((r) => (
                <TableRow key={r.pid} hover>
                  <TableCell>{r.platform}<span style={{ color: '#8a94a3' }}> · {r.channel || '—'}</span></TableCell>
                  <TableCell sx={{ width: 200, minWidth: 200, maxWidth: 200 }}><PlatformUrlLink url={r.url} /></TableCell>
                  <TableCell>{r.type}</TableCell>
                  <TableCell align="right"><SampleDetail n={r.n} hits={r.hits} hitLabel="中" /></TableCell>
                  <TableCell align="right"><RateCI hits={r.hits} n={r.n} bold={r.lamp} /></TableCell>
                  <TableCell align="right">{pct(r.baseline)}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, color: r.deviation < 0 ? '#b23a3a' : '#2e7d5b' }}>
                    {r.deviation > 0 ? '+' : ''}{r.deviation}
                  </TableCell>
                  <TableCell>
                    {r.lamp
                      ? <span className="ins-tag" style={{ color: '#a1262b', background: '#fde0e0', fontWeight: 700 }}>🔦 明灯</span>
                      : <LevelTag level={r.level} />}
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