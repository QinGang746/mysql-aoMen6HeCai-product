'use client';
import { useMemo, useState } from 'react';
import { CAT_SOFT_BG, Draw, Sel, Stat, catDef, catsOf, isGroup, numColor, numberZodiacMap, selLabel, statsForSel } from '@/lib/analysis/categories';
import { Ball, cardStyle, thStyle, tdStyle } from './Controls';
import { ShareHeatCard } from './charts/Charts';

// 左侧统计表（分组时多一列“类别”）：点击行联动右侧
export function StatTable({ stats, sel, selected, onPick, fill = false, zodiacMap = {}, className }:
  { stats: Stat[]; sel: Sel; selected: string | null; onPick: (label: string) => void; fill?: boolean; zodiacMap?: Record<string, string>; className?: string }) {
  const grouped = isGroup(sel);
  const showZodiac = !grouped && sel === 'number';
  // 分组时先按“类别”分组（组内顺序固定），再按次数排序
  const catOrder = useMemo(() => (grouped ? catsOf(sel) : []), [sel, grouped]);
  const rows = useMemo(() => [...stats].sort((a, b) => {
    if (catOrder.length) {
      const ca = catOrder.indexOf(a.cat);
      const cb = catOrder.indexOf(b.cat);
      if (ca !== cb) return ca - cb;
    }
    return b.count - a.count || a.label.localeCompare(b.label);
  }), [stats, catOrder]);
  return (
    <div className={className} style={{ ...cardStyle, flex: showZodiac ? '0 0 420px' : '0 0 380px', ...(fill ? { height: '100%' } : { maxHeight: '74vh' }) }}>
      <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontSize: 13 }}>
        <thead>
          <tr>
            {grouped && <th style={thStyle}>类别</th>}
            <th style={thStyle}>{grouped ? '取值' : selLabel(sel)}</th>
            {showZodiac && <th style={thStyle}>生肖</th>}
            <th style={thStyle}>次数</th>
            <th style={thStyle}>占比</th>
            <th style={thStyle}>期数</th>
            <th style={thStyle}>期数时间</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const on = selected === r.label;
            const visual = r.cat === 'number' || r.cat === 'color' || r.cat === 'zodiac' || r.cat === 'wuxing';
            const c = r.cat === 'number' ? numColor(Number(r.value)) : r.cat === 'color' ? r.value : undefined;
            return (
              <tr key={r.label} onClick={() => onPick(r.label)} style={{ cursor: 'pointer', background: on ? '#e8f0fb' : undefined }}>
                {grouped && <td style={{ ...tdStyle, color: '#5b6673', background: CAT_SOFT_BG[r.cat], fontWeight: 600 }}>{catDef(r.cat).label}</td>}
                <td style={tdStyle}>{visual ? <Ball label={r.value} color={c} size={22} /> : <b>{r.label}</b>}</td>
                {showZodiac && <td style={tdStyle}>{zodiacMap[r.value] ?? '—'}</td>}
                <td style={tdStyle}>{r.count}</td>
                <td style={tdStyle}>{(r.pct * 100).toFixed(1)}%</td>
                <td style={tdStyle}>{r.lastIssue ? `${r.lastIssue}期` : '—'}</td>
                <td style={{ ...tdStyle, whiteSpace: 'nowrap', color: '#6b7788' }}>{r.lastDate ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// —— 开奖统计：左表 + 右：热力图 / 柱状图（按第二行选择的分类/分组统计）——
// 频率统计页的「生肖统计（按期）」也复用这个组件，传入 sel="zodiac"
export function DistributionTab({ draws, pos, sel }: { draws: Draw[]; pos: number; sel: Sel }) {
  const [cur, setCur] = useState<string | null>(null);
  const stats = useMemo(() => statsForSel(draws, pos, sel), [draws, pos, sel]);
  const zodiacMap = useMemo(() => numberZodiacMap(draws), [draws]);
  const pick = (l: string) => setCur((s) => (s === l ? null : l));
  const selected = cur && stats.some((s) => s.label === cur) ? cur : null;
  return (
    <div className="dist-layout" style={{ display: 'flex', gap: 12, alignItems: 'stretch', height: 'calc(100vh - 220px)', minHeight: 480 }}>
      <StatTable stats={stats} sel={sel} selected={selected} onPick={pick} fill zodiacMap={zodiacMap} className="dist-table" />
      <div className="dist-chart" style={{ flex: 1, minWidth: 0, height: '100%' }}>
        <ShareHeatCard stats={stats} sel={sel} selected={selected} onSelect={pick} zodiacMap={zodiacMap} />
      </div>
    </div>
  );
}
