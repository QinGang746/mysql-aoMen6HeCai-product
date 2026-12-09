'use client';
import { Alert, CircularProgress } from '@mui/material';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid } from 'recharts';
import { useApi } from '@/components/useApi';
import { DrawBalls } from '@/components/NumberBall';
import { DistBox, ZodGapBars, ZodFreqBars, chipColor } from '@/components/Dash';
import NextDrawCountdown from '@/components/NextDrawCountdown';

const AXIS = { fontSize: 12, fill: '#6b7788' };

export default function Home() {
  const latest = useApi('/api/draws/latest');
  const recent = useApi('/api/stats?recent=100');
  const rank = useApi('/api/predictions/rank');
  const ov = useApi('/api/freq');

  if (latest.loading || ov.loading) return <CircularProgress />;
  if (latest.error || ov.error) return <Alert severity="error">{latest.error ?? ov.error}</Alert>;
  const d = latest.data.latest;
  const o = ov.data;

  return (
    <div className="dash-page">
      {/* 最新一期 + 下一期倒计时 */}
      <div className="dash-grid2 latest-row">
        <div className="dash-card">
          <h2>最新一期开奖</h2>
          <p className="dash-note">{d.draw_year} 年第 {d.issue_number} 期 · {d.draw_date}</p>
          <DrawBalls d={d} showWuxing />
          <p className="dash-note latest-special">
            特码 {d.special_number} · {d.special_zodiac} · {d.special_color}波 · {d.special_wuxing}
          </p>
        </div>
        <div className="dash-card">
          <h2>下一期开奖</h2>
          <NextDrawCountdown />
        </div>
      </div>

      {/* 数据概览（融入） */}
      <div className="dash-card">
        <h2>数据概览</h2>
        <p className="dash-note">基于库中全部已开奖期数的特码统计。</p>
        <div className="dash-grid4">
          <div className="stat-tile"><div className="lbl">总期数</div><div className="val">{o.total}</div><div className="sub">{o.dateFrom} ~ {o.dateTo}</div></div>
          <div className="stat-tile"><div className="lbl">最新一期</div><div className="val">{o.latest.issue}期</div><div className="sub">{o.latest.year}年 {o.latest.date}</div></div>
          <div className="stat-tile"><div className="lbl">热号 Top3</div><div className="val">{o.hot5.slice(0, 3).map((x: any) => x.k).join(' ')}</div><div className="sub">{o.hot5.slice(0, 3).map((x: any) => `${x.k}(${x.n}次)`).join('  ')}</div></div>
          <div className="stat-tile"><div className="lbl">冷号 Top3</div><div className="val">{o.cold5.slice(0, 3).map((x: any) => x.k).join(' ')}</div><div className="sub">{o.cold5.slice(0, 3).map((x: any) => `${x.k}(${x.n}次)`).join('  ')}</div></div>
          <div className="stat-tile"><div className="lbl">最久未出</div><div className="val">{o.mostMissing.k}</div><div className="sub">已遗漏 {o.mostMissing.gap} 期</div></div>
        </div>
      </div>

      <div className="dash-card">
        <h2>热门 / 冷门号码</h2>
        <p className="dash-note">出现次数最多与最少的 5 个特码号码。</p>
        <div className="hc-row">
          <div className="hc-box"><h3>热门 Top5</h3><div className="hc-cards">{o.hot5.map((x: any) => <div key={x.k} className="hc-card"><div className="num">{x.k}</div><div className="cnt">{x.n}次</div></div>)}</div></div>
          <div className="hc-box cold"><h3>冷门 Top5</h3><div className="hc-cards">{o.cold5.map((x: any) => <div key={x.k} className="hc-card"><div className="num">{x.k}</div><div className="cnt">{x.n}次</div></div>)}</div></div>
        </div>
      </div>

      <div className="dash-card">
        <h2>基础属性分布</h2>
        <p className="dash-note">特码的大小、单双、波色、家禽野兽整体分布（次数 / 占比）。</p>
        <div className="dist-grid">
          <DistBox title="大小" rows={o.dist.dx} />
          <DistBox title="单双" rows={o.dist.ds} />
          <DistBox title="波色" rows={o.dist.bose} />
          <DistBox title="家禽野兽" rows={o.dist.qs} />
        </div>
      </div>

      <div className="dash-grid2">
        <div className="dash-card"><h2>生肖偏差排行（总览）</h2><p className="dash-note">按当前遗漏期数降序，越久未出越靠前；阈值：忽略 &lt;25 ≤ 提醒 &lt;30 ≤ 可以追。</p><ZodGapBars rows={o.zodGap} /></div>
        <div className="dash-card"><h2>生肖出现频率（总览）</h2><p className="dash-note">各生肖出现次数与实际占比；野兽偏红，家禽偏绿。</p><ZodFreqBars rows={o.zodFreq} /></div>
      </div>
      <div className="dash-grid2">
        <div className="dash-card"><h2>生肖偏差排行（{o.cur.year}年）</h2><p className="dash-note">仅统计当年，口径同上。</p><ZodGapBars rows={o.cur.zodGap} /></div>
        <div className="dash-card"><h2>生肖出现频率（{o.cur.year}年）</h2><p className="dash-note">当年共 {o.cur.total} 期。</p><ZodFreqBars rows={o.cur.zodFreq} /></div>
      </div>

      {/* 原有：近 100 期图表 + 平台命中率 */}
      <div className="dash-grid2">
        <div className="dash-card">
          <h2>近 100 期特码生肖分布</h2>
          <div style={{ height: 260, marginTop: 8 }}>
            <ResponsiveContainer>
              <BarChart data={recent.data?.zodiac ?? []}>
                <CartesianGrid vertical={false} stroke="#e5e9ef" />
                <XAxis dataKey="value" tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="cnt" name="次数" radius={[6, 6, 0, 0]}>
                  {(recent.data?.zodiac ?? []).map((z: any, i: number) => <Cell key={z.value} fill={chipColor(z.value, i)} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="dash-card">
          <h2>近 100 期特码波色分布</h2>
          <div style={{ height: 260, marginTop: 8 }}>
            <ResponsiveContainer>
              <BarChart data={recent.data?.color ?? []}>
                <CartesianGrid vertical={false} stroke="#e5e9ef" />
                <XAxis dataKey="value" tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="cnt" name="次数" radius={[6, 6, 0, 0]}>
                  {(recent.data?.color ?? []).map((c: any) => <Cell key={c.value} fill={({ 红: '#f2a0a0', 蓝: '#86c5e8', 绿: '#96d6a6' } as any)[c.value]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="dash-card">
        <h2>平台命中率 Top 5</h2>
        <p className="dash-note">样本不少于 10 条的平台；仅为历史统计，不代表未来命中率。</p>
        {(rank.data?.rows ?? []).slice(0, 5).map((r: any) => (
          <div key={r.platform_name} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid #e5e9ef' }}>
            <span>{r.platform_name}</span>
            <span style={{ fontWeight: 600 }}>{r.rate}% <span style={{ color: '#6b7788', fontWeight: 400 }}>({r.hits}/{r.total})</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}
