'use client';
import { useState } from 'react';
import { Alert, CircularProgress } from '@mui/material';
import { useApi } from '@/components/useApi';

type Def = { key: string; title: string; cols: string[]; colors: Record<string, string> };

// 与参考报表一致的列定义与配色
const TREND_DEFS: Def[] = [
  { key: 'dx', title: '大小', cols: ['大', '小'], colors: { 大: '#F8C471', 小: '#C39BD3' } },
  { key: 'ds', title: '单双', cols: ['单', '双'], colors: { 单: '#85C1E9', 双: '#F7DC6F' } },
  { key: 'bose', title: '波色', cols: ['红波', '蓝波', '绿波'], colors: { 红波: '#FD7272', 蓝波: '#2FC8EE', 绿波: '#65EC74' } },
  { key: 'qs', title: '家禽野兽', cols: ['家禽', '野兽'], colors: { 家禽: '#82C99A', 野兽: '#F1948A' } },
];
const TREND_DEFS2: Def[] = [
  { key: 'wx', title: '五行', cols: ['金', '木', '水', '火', '土'], colors: { 金: '#F9E79F', 木: '#ABEBC6', 水: '#AED6F1', 火: '#F1948A', 土: '#D7BDE2' } },
  { key: 'tou', title: '号头(0-4)', cols: ['0', '1', '2', '3', '4'], colors: { '0': '#E8DAEF', '1': '#D4E6F1', '2': '#D5F5E3', '3': '#FCF3CF', '4': '#FADBD8' } },
  { key: 'wei', title: '号尾(0-9)', cols: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], colors: {} },
];
const AUTO_COLORS = ['#F8C471', '#85C1E9', '#F1948A', '#82C99A', '#AED6F1', '#D7BDE2', '#F9E79F', '#ABEBC6', '#E8DAEF', '#F5B7B1'];
const CI_COLORS = ['#E8A13B', '#1a73e8', '#e74c3c', '#2e9e5b'];
const BOSE_BG: Record<string, string> = { 红波: '#FD7272', 蓝波: '#2FC8EE', 绿波: '#65EC74' };

function textColorFor(bg: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(bg);
  if (!m) return '#333';
  const lum = 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16);
  return lum > 150 ? '#333' : '#fff';
}

function TrendCol({ tr, def, ci }: { tr: any; def: Def; ci: number }) {
  const seq: string[] = tr[def.key];
  const color = CI_COLORS[ci % CI_COLORS.length];
  return (
    <div className="trend-col" style={{ borderTop: `3px solid ${color}` }}>
      <h3 style={{ color }}>{def.title}</h3>
      <table className="trend-tb">
        <thead><tr><th>日期</th><th>期数</th>{def.cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {tr.labels.map((lb: string, i: number) => (
            <tr key={i}>
              <td className="dt">{tr.dates[i]}</td><td className="qi">{lb}</td>
              {def.cols.map((c, k) => {
                if (seq[i] !== c) return <td key={c} />;
                const bg = def.colors[c] || AUTO_COLORS[k % AUTO_COLORS.length];
                return <td key={c} className="trend-cell" style={{ background: bg, color: textColorFor(bg) }}>{c}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NumPanel({ tr }: { tr: any }) {
  const MAX = Math.min(tr.labels.length, 200);
  const nums = Array.from({ length: 49 }, (_, i) => i + 1);
  return (
    <>
      <div className="num-wrap">
        <table className="num-tb">
          <thead><tr><th style={{ width: 72, minWidth: 72 }}>日期</th><th style={{ width: 58, minWidth: 58 }}>期数</th>{nums.map((n) => <th key={n}>{n}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: MAX }, (_, r) => (
              <tr key={r}>
                <td className="nd">{tr.dates[r]}</td><td className="nq">{tr.labels[r]}</td>
                {nums.map((n) => {
                  const hit = n === tr.tema[r];
                  if (!hit) return <td key={n} className="free" />;
                  const bg = BOSE_BG[tr.bose[r]] ?? '#fff';
                  return <td key={n} className="hit" style={{ background: bg, color: textColorFor(bg) }}>{n}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const SUBTABS = [
  { st: 0, label: '属性走势', note: '大小、单双、波色、家禽野兽属性按每期色块展示，X=属性 / Y=期数（上=新→下=旧）' },
  { st: 3, label: '属性走势02', note: '五行、号头、号尾属性按每期色块展示，X=属性 / Y=期数（上=新→下=旧）' },
  { st: 1, label: '号码走势', note: '' },
];

export default function Trend() {
  const [st, setSt] = useState(0);
  const [year, setYear] = useState('latest'); // 'latest' 默认当年 | 'all' 全部 | 具体年份
  const { data, loading, error } = useApi(`/api/trend?year=${year}`);
  const years: number[] = data?.years ?? [];
  const sel = year === 'latest' ? String(years[0] ?? '') : year;
  const tr = data?.trend;

  return (
    <div className="ref-card fill-card">
      <span data-export-scope style={{ display: 'none' }}>
        走势图：{SUBTABS.find((t) => t.st === st)?.label ?? ''} · {year === 'all' ? '全部年份' : `${sel}年`}
      </span>
      <div className="sticky-bar">
        <div className="subtab-bar sheet-tabs">
          {SUBTABS.map((t) => (
            <button key={t.st} className={`subtab-btn${st === t.st ? ' active' : ''}`} onClick={() => setSt(t.st)}>{t.label}</button>
          ))}
        </div>
        <div className="year-btns" style={{ marginBottom: 10 }}>
          <button className={`year-btn${year === 'all' ? ' active' : ''}`} onClick={() => setYear('all')}>全部</button>
          {years.map((y) => (
            <button key={y} className={`year-btn${sel === String(y) ? ' active' : ''}`} onClick={() => setYear(String(y))}>{y}年</button>
          ))}
        </div>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {loading && !tr && <CircularProgress />}
      {tr && (
        <>
          {st === 1 ? <NumPanel tr={tr} /> : (
            <div className="trend-body">
              <div className="trend-wrap">
                {(st === 3 ? TREND_DEFS2 : TREND_DEFS).map((d, i) => <TrendCol key={d.key} tr={tr} def={d} ci={i} />)}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
