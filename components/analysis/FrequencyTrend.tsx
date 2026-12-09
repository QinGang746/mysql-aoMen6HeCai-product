'use client';
import { useMemo, useState } from 'react';
import { CatKey, Draw, catDef, statsFor, numColor, COLOR_HEX, trendSeries } from '@/lib/analysis/categories';
import { Ball, CatButtons, cardStyle, thStyle, tdStyle } from './Controls';

// 开奖统计：每个分类值的出现次数、占比、最新开出
export function FrequencyTab({ draws, pos }: { draws: Draw[]; pos: number }) {
  const [cat, setCat] = useState<CatKey>('zodiac');
  const [by, setBy] = useState<'pct' | 'count'>('pct');

  const rows = useMemo(() => {
    const s = statsFor(draws, pos, cat);
    return [...s].sort((a, b) => (by === 'pct' ? b.count - a.count : b.count - a.count || a.value.localeCompare(b.value)));
  }, [draws, pos, cat, by]);
  const max = Math.max(1, ...rows.map((r) => r.count));
  const total = draws.length;

  return (
    <div>
      <div style={{ margin: '10px 0 8px' }}><CatButtons value={cat} onChange={setCat} /></div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <SortBtn active={by === 'pct'} onClick={() => setBy('pct')}>按比例排序</SortBtn>
        <SortBtn active={by === 'count'} onClick={() => setBy('count')}>按期数排序</SortBtn>
      </div>
      <div style={{ ...cardStyle, padding: 8, maxHeight: '68vh' }}>
        {rows.map((r) => {
          const c = cat === 'number' ? numColor(Number(r.value)) : cat === 'color' ? r.value : undefined;
          return (
            <div key={r.value} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 4px', borderBottom: '1px solid #f0f0f0' }}>
              <div style={{ width: 84, textAlign: 'center', border: '1px solid #e0e0e0', borderRadius: 4, padding: '4px 0' }}>
                {cat === 'number' || cat === 'color' || cat === 'zodiac' || cat === 'wuxing' ? (
                  <Ball label={cat === 'zodiac' || cat === 'wuxing' || cat === 'color' ? r.value : r.value} color={c} size={26} />
                ) : (
                  <span style={{ fontWeight: 700, color: '#1a3a6b' }}>{r.value}</span>
                )}
                <div style={{ fontSize: 13, marginTop: 3, color: '#333' }}>{(r.pct * 100).toFixed(1)}%</div>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ height: 16, width: `${(r.count / max) * 100}%`, minWidth: 2, borderRadius: 3,
                  background: 'linear-gradient(90deg,#8fd18a,#2e9e5b)' }} />
                <div style={{ fontSize: 13, marginTop: 4, color: '#333' }}>
                  <b>{r.count}次</b>
                  <span style={{ color: '#888', marginLeft: 12 }}>
                    最新开出：{r.lastIssue ? `${r.lastIssue}期` : '窗口内未出现'}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>统计窗口共 {total} 期。</div>
    </div>
  );
}

function SortBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`subtab-btn${active ? ' active' : ''}`}
      style={{ border: '1px solid #cdd8ea', borderRadius: 4, padding: '4px 14px' }}>{children}</button>
  );
}

// 走势图：每期一行，标记该分类的值，并用折线连接相邻期
export function TrendTab({ draws, pos }: { draws: Draw[]; pos: number }) {
  const [cat, setCat] = useState<CatKey>('wuxing');
  const def = catDef(cat);
  const cols = def.values;
  const colW = cat === 'number' ? 44 : 84;
  const rowH = 34;
  const series = useMemo(() => trendSeries(draws, pos, cat), [draws, pos, cat]);
  const idx = (v: string) => cols.indexOf(v);
  const width = cols.length * colW;
  const height = series.length * rowH;

  const points = series
    .map((s, r) => { const c = idx(s.value); return c >= 0 ? { x: c * colW + colW / 2, y: r * rowH + rowH / 2 } : null; });
  const polyPts = points.filter(Boolean).map((p) => `${p!.x},${p!.y}`).join(' ');

  return (
    <div>
      <div style={{ margin: '10px 0 10px' }}><CatButtons value={cat} onChange={setCat} /></div>
      <div style={{ ...cardStyle, maxHeight: '70vh' }}>
        <div style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 3, background: '#f5f7fa' }}>
          <div style={{ ...thStyle, width: 120, minWidth: 120, position: 'sticky', left: 0, zIndex: 4 }}>期数 / 日期</div>
          {cols.map((c) => (
            <div key={c} style={{ ...thStyle, width: colW, minWidth: colW, color: cat === 'color' ? COLOR_HEX[c] : '#333' }}>{c}</div>
          ))}
        </div>
        <div style={{ position: 'relative', width: 120 + width }}>
          <svg width={width} height={height} style={{ position: 'absolute', left: 120, top: 0, pointerEvents: 'none' }}>
            <polyline points={polyPts} fill="none" stroke="#9aa6e8" strokeWidth={1.5} />
          </svg>
          {series.map((s, r) => {
            const c = idx(s.value);
            return (
              <div key={s.issue + s.date} style={{ display: 'flex', height: rowH, background: r % 2 ? '#f7fbff' : '#fff', borderBottom: '1px solid #f0f0f0' }}>
                <div style={{ width: 120, minWidth: 120, position: 'sticky', left: 0, zIndex: 1, background: r % 2 ? '#f7fbff' : '#fff',
                  fontSize: 12, lineHeight: '15px', textAlign: 'center', paddingTop: 2, color: '#333', borderRight: '1px solid #e5e5e5' }}>
                  <div>{s.date.slice(0, 4)}</div>
                  <div style={{ fontWeight: 700 }}>{s.issue}</div>
                </div>
                {cols.map((col, k) => (
                  <div key={col} style={{ width: colW, minWidth: colW, position: 'relative' }}>
                    {k === c && (
                      <span style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)' }}>
                        <Ball label={cat === 'number' ? s.value : s.value} color={cat === 'color' ? s.value : cat === 'number' ? numColor(Number(s.value)) : undefined} size={24} />
                      </span>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
