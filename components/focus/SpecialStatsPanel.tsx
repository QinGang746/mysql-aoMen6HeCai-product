'use client';
// 重点推荐·特码统计（可复用版）：与 /platform/focus 的「特码统计」Tab 完全同款布局。
// 系统版「开奖侧 → 特码统计」直接渲染本组件，不再用 iframe。
import { Alert, Box, CircularProgress, Paper, Tooltip, Typography } from '@mui/material';
import { useApi } from '@/components/useApi';
import { localToday } from '@/lib/dates';
import { OMIT_SCALES, omitBandLabels, omitColorOf, type CatKey } from '@/lib/analysis/categories';

type Item = { value: string; miss: number; monthCount: number; histPct: number };
type Board = { key: string; current: { value: string; run: number }; maxRun: number; items: Item[] };
type Data = {
  nav?: { minDate?: string | null; counts?: Record<string, number>; issueMap?: Record<string, string> };
  date: string | null; latest: string | null; issue: string | null; hasDraw: boolean; drawCount: number; month: string;
  monthDraws: { date: string; issue: string; num: number; zodiac: string; color: string }[];
  board: Board[];
  repeat: {
    count: number; pct: number; sinceLast: number | null; lastDate: string | null; lastZodiac: string | null;
    gapAvg: number | null; gapMedian: number | null; gapMax: number | null; gapMaxDate: string | null;
    maxRun: number; maxRunZodiac: string | null; maxRunDate: string | null;
  };
};

const ZODS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
const BALL: Record<string, string> = { 红: '#e53935', 蓝: '#1e88e5', 绿: '#43a047' };
const CAT_OF: Record<string, CatKey> = { 特肖: 'zodiac', 波色: 'color', 大小: 'size', 单双: 'parity', 家野: 'parity', 五行: 'wuxing', 头数: 'head', 尾数: 'tail' };

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Typography sx={{ fontWeight: 700, fontSize: 16 }}>{title}</Typography>
      {sub && <Typography sx={{ color: 'text.secondary', fontSize: 12, mb: 1.5 }}>{sub}</Typography>}
      {!sub && <Box sx={{ mb: 1.5 }} />}
      {children}
    </Paper>
  );
}
function Note({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ mt: 1.5, px: 1.5, py: 0.75, bgcolor: '#f3f6fa', borderLeft: '3px solid #90a4c8', borderRadius: 0.5, fontSize: 12, color: '#445' }}>
      {children}
    </Box>
  );
}
function Mini({ label, value, hint, bg, fg }: { label: string; value: string; hint?: string; bg: string; fg: string }) {
  return (
    <Box sx={{ px: 1.25, py: 0.5, borderRadius: 1.5, bgcolor: bg, width: 190, height: 74, boxSizing: 'border-box' }}>
      <Typography sx={{ fontSize: 11, color: fg, opacity: 0.85, lineHeight: 1.4 }}>{label}</Typography>
      <Typography sx={{ fontSize: 15, fontWeight: 700, color: fg, lineHeight: 1.4 }}>{value}</Typography>
      <Typography sx={{ fontSize: 11, color: fg, opacity: 0.8, lineHeight: 1.4, whiteSpace: 'nowrap' }}>{hint ?? ' '}</Typography>
    </Box>
  );
}

export default function SpecialStatsPanel({ initialDate = '' }: { initialDate?: string }) {
  const today = localToday();
  // 日期完全跟随页面右上角「时间」选择（不再保留左侧时间轴）
  const date = initialDate || today;
  const { data, loading, error } = useApi<Data>(`/api/platform/focus?tab=stats&date=${date}&nav=0`);

  if (loading && !data) return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box>;
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data?.date) return <Alert severity="info">暂无开奖数据</Alert>;

  const mz = new Map<string, number>();
  data.monthDraws.forEach((d) => mz.set(d.zodiac, (mz.get(d.zodiac) ?? 0) + 1));
  const unopened = ZODS.filter((z) => !mz.has(z));
  const maxMz = Math.max(1, ...mz.values());
  const rp = data.repeat;
  const avg = rp.gapAvg ?? 1;
  const since = rp.sinceLast ?? 0;

  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ minWidth: 0 }}>
        <Paper variant="outlined" sx={{ px: 2, py: 1, mb: 2, bgcolor: '#fff6e0', borderColor: '#f0d58c', '& b': { color: '#c62828' } }}>
          <Typography sx={{ fontSize: 13, color: '#5d4a1a' }}>
            所选 <b>{data.date}</b>{data.issue ? `（第 ${data.issue} 期）` : ''}　分析 <b>{data.date} 之前</b>共 <b>{data.drawCount}</b> 期开奖（不含当天），只看特码 / 特肖
          </Typography>
        </Paper>

        <Paper variant="outlined" sx={{ p: 1.5, mb: 2, bgcolor: '#fff' }}>
          <Typography sx={{ fontSize: 14, fontWeight: 700, mb: 1 }}>关键数据一览</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 1.25 }}>
            {[
              { label: '本月已开', value: `${data.monthDraws.length} 期`, hint: data.month, c: '#1976d2', bg: '#e8f1fc' },
              { label: '本月未开特肖', value: `${unopened.length} 个`, hint: unopened.length ? unopened.join(' ') : '无', c: '#e65100', bg: '#fff1de' },
              { label: '距上次连肖', value: rp.sinceLast == null ? '-' : `${rp.sinceLast} 期`, hint: rp.lastDate ? `${rp.lastDate} ${rp.lastZodiac}` : '', c: '#2e7d32', bg: '#e8f5e9' },
              { label: '家野当前', value: `${data.board.find((b) => b.key === '家野')?.current.value ?? '—'} ×${data.board.find((b) => b.key === '家野')?.current.run ?? 0}`, hint: `历史最长 ${data.board.find((b) => b.key === '家野')?.maxRun ?? 0} 期`, c: '#7b1fa2', bg: '#f3e8f8' },
            ].map((t) => (
              <Box key={t.label} sx={{ minHeight: 84, boxSizing: 'border-box', px: 1.5, py: 0.75, borderRadius: 1.5, bgcolor: t.bg, minWidth: 0,
                border: `1px solid ${t.c}33`, borderLeft: `4px solid ${t.c}` }}>
                <Typography sx={{ fontSize: 12, color: t.c, lineHeight: 1.5 }}>{t.label}</Typography>
                <Typography sx={{ fontSize: 22, fontWeight: 700, color: t.c, lineHeight: 1.3, whiteSpace: 'nowrap' }}>{t.value}</Typography>
                <Typography sx={{ fontSize: 11, color: '#667', lineHeight: 1.4, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{t.hint || ' '}</Typography>
              </Box>
            ))}
          </Box>
        </Paper>

        <Card title="本月特码" sub={`${data.month}：左侧按开奖先后排列（从左到右、从上到下，左上角小数字 = 本月第几期）；球色 = 波色，球下为特肖`}>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <Box sx={{ flex: '0 0 auto' }}>
              <Typography sx={{ fontSize: 12, color: '#4f7fc0', mb: 0.5 }}>开奖顺序 → 从左到右，↓ 再到下一行</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(6, minmax(0, 1fr))', sm: 'repeat(8, 52px)' }, gridAutoRows: 62, gap: 0.5 }}>
                {Array.from({ length: 32 }, (_, i) => {
                  const d = data.monthDraws[i];
                  if (!d) return <Box key={i} sx={{ border: '1px dashed #d5dce8', borderRadius: 1 }} />;
                  return (
                    <Tooltip key={d.date} title={`${d.date} 第${d.issue}期`}>
                      <Box sx={{ position: 'relative', textAlign: 'center', pt: 0.5, border: '1px solid #dde3ec', borderRadius: 1, bgcolor: '#fff' }}>
                        <Typography sx={{ position: 'absolute', left: 3, top: 1, fontSize: 9, color: '#9aa5b5', lineHeight: 1 }}>{i + 1}</Typography>
                        <Box sx={{ width: 30, height: 30, mx: 'auto', borderRadius: '50%', bgcolor: BALL[d.color] ?? '#999', color: '#fff',
                          display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13 }}>
                          {String(d.num).padStart(2, '0')}
                        </Box>
                        <Typography sx={{ fontSize: 12, lineHeight: 1.3 }}>{d.zodiac}</Typography>
                      </Box>
                    </Tooltip>
                  );
                })}
              </Box>
            </Box>
            <Box sx={{ flex: '1 1 260px', minWidth: 240 }}>
              <Typography sx={{ fontSize: 12, color: '#4f7fc0', mb: 0.5 }}>12 生肖本月次数（橙色 = 本月没开）</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 0.75 }}>
                {ZODS.map((z) => {
                  const n = mz.get(z) ?? 0;
                  return (
                    <Box key={z} sx={{ py: 0.5, borderRadius: 1, textAlign: 'center', border: '1px solid',
                      borderColor: n ? '#dde3ec' : '#f2b366', bgcolor: n ? '#fff' : '#fff1de', position: 'relative', overflow: 'hidden' }}>
                      <Box sx={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${(n / maxMz) * 100}%`, bgcolor: '#64b5f6' }} />
                      <Typography sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{z}</Typography>
                      <Typography sx={{ fontSize: 11, color: n ? '#333' : '#b45f06', lineHeight: 1.2 }}>{n} 次</Typography>
                    </Box>
                  );
                })}
              </Box>
            </Box>
          </Box>
        </Card>

        <Card title="连肖（特肖与上一期相同）" sub="用进度条对比：当前距离上次连肖已过多久，与历史平均间隔（橙线）、最大间隔（红线）的关系；进度条满格 = 100 期">
          {(() => {
            const SCALE = Math.max(100, rp.gapMax ?? 0, since);
            const pos = (v: number) => `${Math.min(100, (v / SCALE) * 100)}%`;
            return (<>
              <Box sx={{ position: 'relative', height: 28, bgcolor: '#eef1f5', borderRadius: 1, mb: 0.5 }}>
                <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: pos(since), bgcolor: '#90caf9', borderRadius: 1 }} />
                <Box sx={{ position: 'absolute', top: -2, bottom: -2, left: pos(avg), borderLeft: '2px dashed #e65100' }} />
                <Box sx={{ position: 'absolute', top: -2, bottom: -2, left: pos(rp.gapMax ?? 0), borderLeft: '2px solid #d32f2f' }} />
                <Typography sx={{ position: 'absolute', left: 8, top: 2, fontSize: 13, fontWeight: 700 }}>当前已过 {since} 期</Typography>
                {Array.from({ length: SCALE + 1 }, (_, i) => i).map((v) => (
                  <Box key={v} sx={{ position: 'absolute', bottom: 0, left: pos(v), width: '1px', height: v % 10 === 0 ? 9 : 4, bgcolor: '#5f6b7a', opacity: v % 10 === 0 ? 0.85 : 0.5 }} />
                ))}
              </Box>
              <Box sx={{ display: { xs: 'none', sm: 'block' }, position: 'relative', height: 18, mb: 2, fontSize: 11 }}>
                <span style={{ position: 'absolute', left: 0, color: '#667', whiteSpace: 'nowrap' }}>间隔 0</span>
                <span style={{ position: 'absolute', left: pos(avg), paddingLeft: 4, color: '#e65100', whiteSpace: 'nowrap' }}>橙虚线 = 平均间隔 {rp.gapAvg} 期</span>
                <span style={{ position: 'absolute', left: pos(rp.gapMax ?? 0), transform: 'translateX(-50%)', color: '#d32f2f', whiteSpace: 'nowrap' }}>红线 = 历史最大间隔 {rp.gapMax} 期</span>
                <span style={{ position: 'absolute', right: 0, color: '#667', whiteSpace: 'nowrap' }}>间隔 {SCALE}</span>
              </Box>
              <Box sx={{ display: { xs: 'flex', sm: 'none' }, flexWrap: 'wrap', gap: '2px 12px', mb: 2, fontSize: 11, lineHeight: 1.6 }}>
                <span style={{ color: '#667' }}>间隔 0</span>
                <span style={{ color: '#e65100' }}>橙虚线 = 平均间隔 {rp.gapAvg} 期</span>
                <span style={{ color: '#d32f2f' }}>红线 = 历史最大间隔 {rp.gapMax} 期</span>
                <span style={{ color: '#667' }}>间隔 {SCALE}</span>
              </Box>
            </>);
          })()}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Mini bg="#e3f0fd" fg="#1565c0" label="历史连肖次数" value={`${rp.count} 次`} hint={`占 ${rp.pct}%（理论 8.33%）`} />
            <Mini bg="#e3f0fd" fg="#1565c0" label="间隔 平均 / 中位" value={`${rp.gapAvg} / ${rp.gapMedian} 期`} hint="两次连肖之间相隔的期数" />
            <Mini bg="#e3f0fd" fg="#1565c0" label="最长连开同肖" value={`${rp.maxRun} 期`} hint={rp.maxRunZodiac ? `${rp.maxRunDate} ${rp.maxRunZodiac}` : undefined} />
            <Mini bg="#e3f0fd" fg="#1565c0" label="历史最大间隔" value={`${rp.gapMax} 期`} hint={rp.gapMaxDate ? `截止 ${rp.gapMaxDate}` : undefined} />
          </Box>
          <Note>回测：连肖后下一期同肖再出只有 3.7%（理论 8.3%）；“很久没连肖就会连”没有数据支持。</Note>
        </Card>

        <Card title="特码各属性：遗漏热度" sub="每格 = 该值的当前遗漏期数，小字为本月次数。颜色与「遗漏统计 → 热力图」一致（绿→红，档位见各行左侧色条，悬停可看期数区间）">
          {data.board.map((b) => (
            <Box key={b.key} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, borderTop: '1px solid #eef1f5' }}>
              <Box sx={{ width: 160, flex: 'none' }}>
                <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{b.key}</Typography>
                <Typography sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>连开 {b.current.value}×{b.current.run}（最长{b.maxRun}）</Typography>
                <Box sx={{ display: 'flex', gap: 0.25, mt: 0.5 }}>
                  {OMIT_SCALES[CAT_OF[b.key] ?? 'parity'].colors.map((c, i) => (
                    <Box key={c} sx={{ width: 30, textAlign: 'center' }}>
                      <Box sx={{ height: 6, bgcolor: c, borderRadius: 0.5 }} />
                      <Typography sx={{ fontSize: 9, lineHeight: 1.3, color: '#667', whiteSpace: 'nowrap' }}>{omitBandLabels(CAT_OF[b.key] ?? 'parity')[i]}</Typography>
                    </Box>
                  ))}
                </Box>
              </Box>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {b.items.map((it) => {
                  const cat = CAT_OF[b.key] ?? 'parity';
                  const bg = omitColorOf(cat, it.miss);
                  return (
                    <Tooltip key={it.value} title={`${b.key}「${it.value}」历史占比 ${it.histPct}%，遗漏 ${it.miss} 期，本月 ${it.monthCount} 次`}>
                      <Box sx={{ minWidth: 46, px: 0.75, py: 0.5, borderRadius: 1, textAlign: 'center', bgcolor: bg, color: '#fff' }}>
                        <Typography sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{it.value}</Typography>
                        <Typography sx={{ fontSize: 12, lineHeight: 1.2 }}>{it.miss === 0 ? '刚开' : `${it.miss}期`}</Typography>
                        <Typography sx={{ fontSize: 10, opacity: 0.85, lineHeight: 1.2 }}>本月{it.monthCount}</Typography>
                      </Box>
                    </Tooltip>
                  );
                })}
              </Box>
            </Box>
          ))}
          <Note>回测：遗漏很久的值，下期出现率与随机期望相差在噪声范围内（五行、波色遗漏很久甚至略低于期望）。颜色只描述“冷热”，不代表会补出。</Note>
        </Card>
      </div>
    </div>
  );
}
