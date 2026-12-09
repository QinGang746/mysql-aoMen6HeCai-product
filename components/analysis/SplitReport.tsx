'use client';
import { CatKey, Draw, numColor, valueOf, catDef } from '@/lib/analysis/categories';
import { Ball, cardStyle, thStyle, tdStyle } from './Controls';

// 右侧报表：列 = 分类值，行 = 期（最新在上）。命中格放号码球。
// 与左侧表格的行顺序一致（左侧按排序后的值），这里按左侧顺序展示列。
export function SplitReport({ draws, pos, cat, rowKeys }: { draws: Draw[]; pos: number; cat: CatKey; rowKeys: string[] }) {
  const cols = rowKeys.length ? rowKeys : catDef(cat).values;
  const cellW = cat === 'number' ? 34 : 56;
  return (
    <div style={{ ...cardStyle, maxHeight: '70vh' }}>
      <table style={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: 12, tableLayout: 'fixed', width: 120 + cols.length * cellW }}>
        <thead>
          <tr>
            <th style={{ ...thStyle, width: 120, minWidth: 120, position: 'sticky', left: 0, zIndex: 4 }}>期数 / 日期</th>
            {cols.map((c) => <th key={c} style={{ ...thStyle, width: cellW, minWidth: cellW, padding: '6px 2px' }}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {draws.map((d, r) => {
            const hitVal = valueOf(d, pos, cat);
            return (
              <tr key={d.issue_number + d.draw_date} style={{ background: r % 2 ? '#f9fbfe' : '#fff' }}>
                <td style={{ ...tdStyle, width: 120, position: 'sticky', left: 0, zIndex: 1, background: r % 2 ? '#f9fbfe' : '#fff', padding: '3px 6px', lineHeight: '14px' }}>
                  <span style={{ color: '#888' }}>{d.draw_date}</span> <b>{d.issue_number}</b>
                </td>
                {cols.map((c) => {
                  if (c !== hitVal) return <td key={c} style={{ ...tdStyle, padding: 0, height: 28, background: '#fafbfc' }} />;
                  const color = cat === 'number' ? numColor(d.numbers[pos]) : cat === 'color' ? hitVal : undefined;
                  return (
                    <td key={c} style={{ ...tdStyle, padding: 2 }}>
                      <Ball label={cat === 'number' ? hitVal : hitVal} color={color} size={22} />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
