'use client';
import { useMemo, useState } from 'react';
import { CAT_SOFT_BG, Draw, OMIT_THRESHOLD, Sel, catDef, catsOf, isGroup, numColor, numberZodiacMap, selLabel, statsForSel } from '@/lib/analysis/categories';
import { Ball, cardStyle, thStyle, tdStyle } from './Controls';
import { OmissionTabCard } from './charts/Charts';

type SortKey = 'label' | 'current' | 'maxOmit' | 'count';

// 遗漏统计：左侧统计表（分组时多一列“类别”）+ 右侧（柱状图；点击左侧行或柱子后，下方出现详情面板）
export default function OmissionTab({ draws, pos, sel }: { draws: Draw[]; pos: number; sel: Sel }) {
  const [cur, setCur] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'current', dir: 1 });
  const grouped = isGroup(sel);

  const stats = useMemo(() => statsForSel(draws, pos, sel), [draws, pos, sel]);
  const zodiacMap = useMemo(() => numberZodiacMap(draws), [draws]);
  const showZodiac = !grouped && sel === 'number';
  // 分组时先按“类别”分组（组内顺序固定），再按当前排序键排序
  const catOrder = useMemo(() => (isGroup(sel) ? catsOf(sel) : []), [sel]);
  const rows = useMemo(() => [...stats].sort((a, b) => {
    if (catOrder.length) {
      const ca = catOrder.indexOf(a.cat);
      const cb = catOrder.indexOf(b.cat);
      if (ca !== cb) return ca - cb;
    }
    const av = sort.key === 'label' ? a.label : a[sort.key];
    const bv = sort.key === 'label' ? b.label : b[sort.key];
    if (av < bv) return -1 * sort.dir;
    if (av > bv) return 1 * sort.dir;
    return a.label.localeCompare(b.label);
  }), [stats, sort, catOrder]);

  const toggle = (key: SortKey) => setSort((p) => ({ key, dir: p.key === key ? (p.dir === 1 ? -1 : 1) : 1 }));
  const arrow = (key: SortKey) => (sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : '');
  const pick = (l: string) => setCur((s) => (s === l ? null : l));
  const selected = cur && stats.some((s) => s.label === cur) ? cur : null;

  return (
    <div className="omission-layout" style={{ display: 'flex', gap: 12, alignItems: 'stretch', flex: 1, minHeight: 520 }}>
      {/* 左：统计表 */}
      <div className="omission-table" style={{ ...cardStyle, flex: showZodiac ? '0 0 clamp(500px, 30vw, 700px)' : '0 0 clamp(450px, 27vw, 640px)', height: '100%' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontSize: 13 }}>
          <thead>
            <tr>
              {grouped && <th style={thStyle}>类别</th>}
              <th style={{ ...thStyle, cursor: 'pointer' }} onClick={() => toggle('label')}>{grouped ? '取值' : selLabel(sel)}</th>
              {showZodiac && <th style={thStyle}>生肖</th>}
              <th style={{ ...thStyle, cursor: 'pointer' }} onClick={() => toggle('current')}>遗漏{arrow('current')}</th>
              <th style={thStyle}>期数</th>
              <th style={thStyle}>期数时间</th>
              <th style={{ ...thStyle, cursor: 'pointer' }} onClick={() => toggle('maxOmit')}>最大{arrow('maxOmit')}</th>
              <th style={{ ...thStyle, cursor: 'pointer' }} onClick={() => toggle('count')}>次数{arrow('count')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const hot = r.current >= OMIT_THRESHOLD;
              const on = selected === r.label;
              const visual = r.cat === 'number' || r.cat === 'color';
              const c = r.cat === 'number' ? numColor(Number(r.value)) : r.cat === 'color' ? r.value : undefined;
              return (
                <tr key={r.label} onClick={() => pick(r.label)} style={{ cursor: 'pointer', background: on ? '#e8f0fb' : hot ? '#fff6f6' : undefined }}>
                  {grouped && <td style={{ ...tdStyle, color: '#5b6673', background: CAT_SOFT_BG[r.cat], fontWeight: 600 }}>{catDef(r.cat).label}</td>}
                  <td style={tdStyle}>{visual ? <Ball label={r.value} color={c} size={22} /> : <b>{r.label}</b>}</td>
                  {showZodiac && <td style={tdStyle}>{zodiacMap[r.value] ?? '—'}</td>}
                  <td style={{ ...tdStyle, fontWeight: hot ? 700 : 500, color: hot ? '#c62828' : '#333' }}>
                    {r.neverInWindow ? `≥${r.current}` : r.current}
                  </td>
                  <td style={tdStyle}>{r.lastIssue ? `${r.lastIssue}期` : '—'}</td>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap', color: '#6b7788' }}>{r.lastDate ?? '—'}</td>
                  <td style={tdStyle}>{r.maxOmit}</td>
                  <td style={tdStyle}>{r.count}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 右：热力图 / 柱状图 / 遗漏走势，合并为一个卡片 */}
      <div className="omission-chart" style={{ flex: 1, minWidth: 0, height: '100%' }}>
        <OmissionTabCard draws={draws} pos={pos} sel={sel} stats={stats} selected={selected} onSelect={pick} zodiacMap={zodiacMap} />
      </div>
    </div>
  );
}
