'use client';
import { useState } from 'react';
import { Alert, CircularProgress } from '@mui/material';
import { useApi } from '@/components/useApi';
import { HEAD_COLORS } from '@/lib/platform';
import PlatformTypeTabs, { FOCUS_TAB, ALL_TAB } from '@/components/PlatformTypeTabs';

const TYPE_TABS = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '波色', '大小', '单双', '家野'];

const pad2 = (n: number) => String(n).padStart(2, '0');
const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '-' : `${v}%`);
const monthLabel = (ym: string) => `${ym.slice(0, 4)}年${Number(ym.slice(5))}月`;
const rateColor = (v: number | null | undefined) => (v === null || v === undefined ? undefined : v >= 85 ? '#d5f0c8' : v >= 75 ? '#eaf6d9' : v >= 65 ? '#fff4cc' : '#fde0e0');

const NO_DATA = '#e9ecef'; // 确认无数据的单元格
const T = '2px solid #3a3a3a'; // 区块外边框（加粗）；区块内部用 .pf-grid 的 1px 细线
const EDGE = new Set([2, 7]); // 右边界为粗线的列：网址名称（平台信息块结束）、波动幅度（历史+数据分析块结束）
const LEGEND = [
  { c: '#d5f0c8', t: '≥85%' }, { c: '#eaf6d9', t: '75%–85%' }, { c: '#fff4cc', t: '65%–75%' }, { c: '#fde0e0', t: '<65%' }, { c: NO_DATA, t: '无数据' },
];

// 分组标题 + 分析描述：色块图例、指标口径、本组月均命中率概况
function GroupHead({ g }: { g: any }) {
  const withAvg = g.rows.filter((r: any) => r.avg !== null);
  const best = withAvg.reduce((a: any, b: any) => (b.avg > a.avg ? b : a), withAvg[0]);
  const worst = withAvg.reduce((a: any, b: any) => (b.avg < a.avg ? b : a), withAvg[0]);
  const mean = withAvg.length ? withAvg.reduce((s: number, r: any) => s + r.avg, 0) / withAvg.length : 0;
  const name = (r: any) => `【${pad2(r.idx)}】${r.channel || r.platform}`;
  return (
    <div style={{ margin: '18px 0 8px' }}>
      <div className="pf-title" style={{ margin: 0 }}>{g.type}（{g.rows.length} 个栏目）</div>
      <div className="rk-desc">
        <span className="rk-legend">
          比例列底色：
          {LEGEND.map((l) => <span key={l.t} className="rk-chip"><i style={{ background: l.c }} />{l.t}</span>)}
        </span>
        {withAvg.length > 0 && (
          <span>
            本组月均命中率：平均 <b>{mean.toFixed(1)}%</b>，最高 <b>{best.avg}%</b>（{name(best)}），最低 <b>{worst.avg}%</b>（{name(worst)}）
          </span>
        )}
        <span>历史连中 / 连断 = 该栏目最长连续命中 / 未命中天数；波动幅度 = 各月命中率最高 − 最低；排行 = 同预测类型内按月均命中率排序；灰色 = 该月无数据。</span>
      </div>
    </div>
  );
}

export default function PlatformRank() {
  const [typeFilter, setTypeFilter] = useState(FOCUS_TAB);
  const { data, loading, error } = useApi(
    `/api/platform/rank` +
    (typeFilter === FOCUS_TAB ? '?focus=1' : typeFilter === ALL_TAB ? '?all=1' : `?type=${encodeURIComponent(typeFilter)}`),
  );
  const months: string[] = data?.months ?? [];

  return (
    <div className="ref-card">
      <div className="sticky-bar">
        <div className="subtab-bar sheet-tabs" style={{ marginBottom: 0, borderBottom: 'none' }}>
          <PlatformTypeTabs
            value={typeFilter}
            onChange={setTypeFilter}
            types={TYPE_TABS}
            focusCount={data?.focusCount}
          />
        </div>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {loading && !data && <CircularProgress />}
      {data && (
        <div style={{ opacity: loading ? 0.5 : 1, transition: 'opacity .15s' }}>
          {data.groups.map((g: any) => (
            <div key={g.type}>
              <GroupHead g={g} />
              <div className="pf-scroll">
                <table className="pf-tb pf-grid rk-tb">
                  <thead>
                    <tr>
                      <th colSpan={3} style={{ background: '#b4c7e7', borderTop: T, borderLeft: T, borderRight: T }}>平台信息</th>
                      <th colSpan={2} style={{ background: '#b4c7e7', borderTop: T }}>历史</th>
                      <th colSpan={3} style={{ background: '#f4b6dc', borderTop: T, borderRight: T }}>数据分析</th>
                      {months.map((m) => <th key={m} colSpan={2} style={{ background: '#c9d3ea', borderTop: T, borderRight: T }}>{monthLabel(m)}</th>)}
                    </tr>
                    <tr>
                      {['序号', '平台', '网址名称', '历史连中', '历史连断', '排行', '月均命中率', '波动幅度'].map((t, ci) => (
                        <th key={t} style={{ top: 30, background: '#b4c7e7', borderBottom: T, ...(ci === 0 ? { borderLeft: T } : {}), ...(EDGE.has(ci) ? { borderRight: T } : {}) }}>{t}</th>
                      ))}
                      {months.map((m) => [
                        <th key={`a${m}`} style={{ top: 30, background: '#dfe6f3', borderBottom: T }}>比例</th>,
                        <th key={`b${m}`} style={{ top: 30, background: '#dfe6f3', borderBottom: T, borderRight: T }}>命中</th>,
                      ])}
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((r: any, i: number) => {
                      const bot = i === g.rows.length - 1 ? { borderBottom: T } : {};
                      return (
                        <tr key={i}>
                          <td style={{ ...bot, borderLeft: T }}>{r.idx}</td>
                          <td style={{ ...bot, background: HEAD_COLORS[i % HEAD_COLORS.length], minWidth: 80 }}>{r.platform}</td>
                          <td style={{ ...bot, borderRight: T, background: HEAD_COLORS[i % HEAD_COLORS.length], minWidth: 150, textAlign: 'left' }}>【{pad2(r.idx)}】{r.channel}</td>
                          <td style={{ ...bot, color: r.maxHit >= 20 ? '#d32f2f' : undefined }}>最高{r.maxHit}连</td>
                          <td style={{ ...bot, color: r.maxMiss >= 4 ? '#d32f2f' : undefined }}>最高{r.maxMiss}断</td>
                          <td style={bot}>{r.rank ?? '-'}</td>
                          <td style={bot}>{fmt(r.avg)}</td>
                          <td style={{ ...bot, borderRight: T }}>{fmt(r.swing)}</td>
                          {months.map((m) => {
                            const v = r.months[m];
                            return [
                              <td key={`a${m}`} style={{ ...bot, background: v ? rateColor(v.rate) : NO_DATA }}>{v ? `${v.rate}%` : ''}</td>,
                              <td key={`b${m}`} style={{ ...bot, borderRight: T, ...(v ? {} : { background: NO_DATA }) }}>{v ? `中${pad2(v.hit)}-死${pad2(v.miss)}` : ''}</td>,
                            ];
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          <div className="pf-hint" style={{ marginTop: 12 }}>平台等级、评定等级、备注暂不提供，后续由分析表补充。以上为历史统计，不代表未来命中率。</div>
        </div>
      )}
    </div>
  );
}
