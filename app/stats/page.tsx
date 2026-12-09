'use client';
import { useEffect, useMemo, useState } from 'react';
import { Alert, CircularProgress } from '@mui/material';
import { useApi } from '@/components/useApi';
import { pct, chipColor, barColor } from '@/components/Dash';
import { BEAST } from '@/lib/attrs';
import { Draw, GROUPS, POS_LABELS, Sel } from '@/lib/analysis/categories';
import { DistributionTab } from '@/components/analysis/OtherTabs';

type R = { k: string; n: number; p: number };

// 统一色：标签浅底 + 同色系横条（中等明度）
const UNI_CHIP = '#e4edf8';
const UNI_BAR = '#6f9fd8';
// 按期统计的窗口：最近 50 / 100 / 200 / 500 / 全部（默认 200）
const WINDOWS = [
  { v: 50, l: '最近50期' }, { v: 100, l: '最近100期' }, { v: 200, l: '最近200期' },
  { v: 500, l: '最近500期' }, { v: 0, l: '全部' },
];
// 二级筛选：单分类 + 三个合并分组（与遗漏统计页一致）
const SEL_TABS: { key: Sel; label: string }[] = [
  { key: 'number', label: '号码' },
  { key: 'zodiac', label: '生肖' },
  { key: 'wdx', label: GROUPS.wdx.label },
  { key: 'htw', label: GROUPS.htw.label },
  { key: 'wdb', label: GROUPS.wdb.label },
];

// 顶部选项统一用“按钮”样式，避免和下方表格/标签混淆
const segBtn = (active: boolean): React.CSSProperties => ({
  height: 32, padding: '0 16px', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
  fontSize: 13, fontWeight: active ? 600 : 400,
  background: active ? '#4f7fc0' : '#fff', color: active ? '#fff' : '#3b4656',
});
const filterBtn = (active: boolean): React.CSSProperties => ({
  height: 30, padding: '0 12px', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit',
  fontSize: 13, border: `1px solid ${active ? '#4f7fc0' : '#cdd8ea'}`,
  background: active ? '#4f7fc0' : '#fff', color: active ? '#fff' : '#3b4656',
  boxShadow: active ? '0 1px 2px rgba(79,127,192,.25)' : 'none',
});

function FreqTable({ title, note, rows }: { title: string; note: string; rows: R[] }) {
  const isZod = title === '生肖';
  const [sort, setSort] = useState<{ col: 0 | 1 | 2; dir: 1 | -1 } | null>(null);
  const avgP = rows.length ? rows.reduce((a, r) => a + r.p, 0) / rows.length : 0;
  const max = Math.max(...rows.map((r) => r.n), 1);
  const shown = sort
    ? [...rows].sort((a, b) => (sort.col === 0 ? a.k.localeCompare(b.k, 'zh') : sort.col === 1 ? a.n - b.n : a.p - b.p) * sort.dir)
    : rows;
  const th = (col: 0 | 1 | 2, label: string) => (
    <th className={sort?.col === col ? 'on' : ''} onClick={() => setSort(sort?.col === col ? { col, dir: (-sort.dir) as 1 | -1 } : { col, dir: -1 })}>
      {label}<span className="arr">{sort?.col === col ? (sort.dir === 1 ? '▲' : '▼') : '⇅'}</span>
    </th>
  );
  const label = (k: string) => (isZod ? `${k}(${BEAST.has(k) ? '野' : '家'})` : k);
  // 波色、家禽野兽、生肖（按家禽/野兽）使用各自配色；其余维度统一使用同一种颜色
  const keepColors = title === '波色' || title === '家禽野兽' || title === '生肖';
  const chipBg = (k: string, i: number) => (keepColors ? chipColor(k, i) : UNI_CHIP);
  const barBg = (k: string, i: number) => (keepColors ? barColor(title, k, i) : UNI_BAR);
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="fq-tb">
        <thead>
          <tr>{th(0, '类型')}{th(1, '次数')}{th(2, '占比')}<th className="fq-dist-h">分布</th></tr>
        </thead>
        <tbody>
          {shown.map((r) => {
            const i = rows.indexOf(r);
            return (
              <tr key={r.k}>
                <td className="k"><span className="k-chip" style={{ background: chipBg(r.k, i) }}>{label(r.k)}</span></td>
                <td>{r.n}</td>
                <td className={avgP > 0 && r.p > avgP * 1.3 ? 'hot' : ''}>{pct(r.p)}</td>
                <td className="fq-dist">
                  <div className="fb-track"><div className="fb-fill" style={{ width: `${Math.max((r.n / max) * 100, 2)}%`, background: barBg(r.k, i) }} /></div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function Stats() {
  const [mode, setMode] = useState<'year' | 'period'>('period'); // 默认按期统计
  const [year, setYear] = useState('latest'); // 'latest' 默认当年 | 'all' 全部 | 具体年份
  const [active, setActive] = useState('');
  const { data, loading, error } = useApi(`/api/freq?year=${year}`);
  const freqs: { title: string; note: string; rows: R[] }[] = data?.freqs ?? [];
  // 'latest' = 默认当年；高亮按钮时换算成具体年份
  const sel = year === 'latest' ? String(data?.years?.[0] ?? '') : year;
  const go = (t: string) => {
    setActive(t);
    document.getElementById(`freq-${t}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // 按期统计：切到该视图时才加载全量开奖数据
  const [pos, setPos] = useState(6);        // 默认特码
  const [win, setWin] = useState(200);
  const [periodSel, setPeriodSel] = useState<Sel>('zodiac');
  const [drawsAll, setDrawsAll] = useState<Draw[] | null>(null);
  const [periodErr, setPeriodErr] = useState('');

  useEffect(() => {
    if (mode !== 'period' || drawsAll) return;
    let alive = true;
    fetch('/api/analysis')
      .then((r) => r.json())
      .then((j) => { if (!alive) return; if (j.error) setPeriodErr(j.error); else setDrawsAll(j.draws); })
      .catch((e) => alive && setPeriodErr(String(e)));
    return () => { alive = false; };
  }, [mode, drawsAll]);

  const periodDraws = useMemo(
    () => (drawsAll ? (win > 0 ? drawsAll.slice(0, win) : drawsAll) : []),
    [drawsAll, win],
  );

  return (
    <div className="dash-page">
      <span data-export-scope style={{ display: 'none' }}>
        {mode === 'year'
          ? `按年统计：${sel === 'all' ? '全部年份' : `${sel}年`}`
          : `按期统计：${POS_LABELS[pos]} · ${WINDOWS.find((w) => w.v === win)?.l ?? `最近${win}期`} · ${SEL_TABS.find((t) => t.key === periodSel)?.label ?? ''}`}
      </span>
      <div
        className="sticky-bar plain"
        style={{
          background: '#fff', border: '1px solid #e5e9ef', borderRadius: 12,
          padding: '10px 14px 12px', boxShadow: '0 2px 8px rgba(47,58,74,.06)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* 视图切换：做成分段按钮，默认按期统计 */}
          <div style={{ display: 'inline-flex', border: '1px solid #cdd8ea', borderRadius: 8, overflow: 'hidden' }}>
            <button style={segBtn(mode === 'period')} onClick={() => setMode('period')}>按期统计</button>
            <button style={{ ...segBtn(mode === 'year'), borderLeft: '1px solid #cdd8ea' }} onClick={() => setMode('year')}>按年统计</button>
          </div>
          <span style={{ width: 1, height: 22, background: '#dfe4ec' }} />
          {mode === 'year' ? (
            <div className="pill-row">
              <button style={filterBtn(year === 'all')} onClick={() => setYear('all')}>全部年份</button>
              {(data?.years ?? []).map((y: number) => (
                <button key={y} style={filterBtn(sel === String(y))} onClick={() => setYear(String(y))}>{y}年</button>
              ))}
            </div>
          ) : (
            <>
              <select value={pos} onChange={(e) => setPos(Number(e.target.value))} style={{ height: 30, border: '1px solid #cdd8ea', borderRadius: 6, padding: '0 8px', fontSize: 13, background: '#fff' }}>
                {[6, 0, 1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>{POS_LABELS[p]}</option>)}
              </select>
              <select value={win} onChange={(e) => setWin(Number(e.target.value))} style={{ height: 30, border: '1px solid #cdd8ea', borderRadius: 6, padding: '0 8px', fontSize: 13, background: '#fff' }}>
                {WINDOWS.map((w) => <option key={w.v} value={w.v}>{w.l}</option>)}
              </select>
              {drawsAll && <span style={{ fontSize: 12, color: '#888', marginLeft: 'auto' }}>共 {drawsAll.length} 期，统计 {periodDraws.length} 期</span>}
            </>
          )}
        </div>
        {mode === 'period' && (
          <>
            <div className="pill-row" style={{ marginTop: 10 }}>
              {SEL_TABS.map((t) => (
                <button key={t.key} style={filterBtn(periodSel === t.key)} onClick={() => setPeriodSel(t.key)}>
                  {t.label}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 12, color: '#8a94a3', marginTop: 6 }}>
              按「期数」统计所选分类在所选位置的出现次数；与「按年统计」不是同一口径。
            </div>
          </>
        )}
      </div>

      {mode === 'year' ? (
        <>
          {error && <Alert severity="error">{error}</Alert>}
          {loading && !data && <CircularProgress />}
          {data && (
            <div className="fq-layout">
              <div className="fq-nav">
                {freqs.map((f) => (
                  <button key={f.title} className={(active || freqs[0].title) === f.title ? 'active' : ''} onClick={() => go(f.title)}>{f.title}</button>
                ))}
              </div>
              <div className="fq-body">
                {freqs.map((f) => (
                  <div key={f.title} id={`freq-${f.title}`} className="dash-card">
                    <h2>{f.title}</h2>
                    <p className="dash-note">{f.note}</p>
                    <FreqTable title={f.title} note={f.note} rows={f.rows} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {periodErr && <Alert severity="error">{periodErr}</Alert>}
          {!drawsAll && !periodErr && <CircularProgress />}
          {drawsAll && <DistributionTab key={`p-${pos}-${win}-${periodSel}`} draws={periodDraws} pos={pos} sel={periodSel} />}
        </>
      )}
    </div>
  );
}
