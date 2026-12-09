'use client';
import { useMemo, useState } from 'react';
import { Draw, POS_LABELS, ZODIACS, numColor } from '@/lib/analysis/categories';
import { Ball, cardStyle, thStyle, tdStyle } from './Controls';

// 生肖统计：按位置 + 生肖条件高亮开奖号码（参考截图的“位置 / 条件”筛选）
export default function ZodiacTab({ draws }: { draws: Draw[] }) {
  const [positions, setPositions] = useState<number[]>([]);   // 空 = 全部位置
  const [conds, setConds] = useState<string[]>([]);           // 选中的生肖

  const togglePos = (p: number) => setPositions((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]));
  const toggleCond = (z: string) => setConds((s) => (s.includes(z) ? s.filter((x) => x !== z) : [...s, z]));
  const posOrder = [0, 1, 2, 3, 4, 5, 6];

  const matched = useMemo(() => {
    if (!conds.length) return null;
    return draws.map((d) => posOrder.filter((p) => (positions.length === 0 || positions.includes(p)) && conds.includes(d.zodiacs[p])).length);
  }, [draws, conds, positions]);

  return (
    <div>
      <div style={{ ...cardStyle, padding: '10px 12px', marginBottom: 10, background: '#fffbe6', border: '1px solid #f0e4a8' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 8 }}>
          <span style={{ width: 40, fontWeight: 600, color: '#8a6d00' }}>位置</span>
          {posOrder.map((p) => (
            <Chip key={p} label={POS_LABELS[p]} active={positions.includes(p)} onClick={() => togglePos(p)} />
          ))}
          <Chip label="清空" clear onClick={() => setPositions([])} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ width: 40, fontWeight: 600, color: '#8a6d00' }}>条件</span>
          {ZODIACS.map((z) => (
            <Chip key={z} label={z} active={conds.includes(z)} onClick={() => toggleCond(z)} tone="red" />
          ))}
          <Chip label="清空" clear onClick={() => setConds([])} />
        </div>
        <div style={{ fontSize: 12, color: '#8a6d00', marginTop: 8 }}>
          {conds.length
            ? `已选条件：${conds.join('、')}（${positions.length ? positions.map((p) => POS_LABELS[p]).join('、') : '全部位置'}），命中的号码高亮显示`
            : '未选条件时显示全部号码；选择生肖后，符合条件的号码会高亮。'}
        </div>
      </div>

      <div style={{ ...cardStyle, maxHeight: '70vh' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={thStyle}>期数</th>
              <th style={thStyle}>开奖日期</th>
              {POS_LABELS.map((l) => <th key={l} style={thStyle}>{l}</th>)}
              {matched && <th style={thStyle}>命中数</th>}
            </tr>
          </thead>
          <tbody>
            {draws.map((d, i) => (
              <tr key={d.issue_number + d.draw_date}>
                <td style={{ ...tdStyle, fontWeight: 600 }}>{d.issue_number}</td>
                <td style={tdStyle}>{d.draw_date}</td>
                {posOrder.map((p) => {
                  const z = d.zodiacs[p];
                  const hit = conds.length > 0 && conds.includes(z) && (positions.length === 0 || positions.includes(p));
                  const faded = conds.length > 0 && !hit;
                  return (
                    <td key={p} style={{ ...tdStyle, background: hit ? '#fff3c4' : undefined }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                        <Ball label={String(d.numbers[p]).padStart(2, '0')} color={numColor(d.numbers[p])} faded={faded} bold={hit} />
                        <span style={{ fontSize: 12, color: hit ? '#c62828' : '#666', fontWeight: hit ? 700 : 400, opacity: faded ? 0.35 : 1 }}>{z}</span>
                      </div>
                    </td>
                  );
                })}
                {matched && <td style={tdStyle}>{matched[i]}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Chip({ label, active = false, onClick, tone, clear }:
  { label: string; active?: boolean; onClick: () => void; tone?: 'red'; clear?: boolean }) {
  const base = { height: 26, minWidth: 30, padding: '0 8px', borderRadius: 4, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', border: '1px solid #cdd8ea' } as const;
  if (clear) return <button onClick={onClick} style={{ ...base, background: '#2e9e5b', color: '#fff', border: 'none' }}>{label}</button>;
  const on = tone === 'red' ? { background: '#e53935', color: '#fff', border: 'none' } : { background: '#1e88e5', color: '#fff', border: 'none' };
  return <button onClick={onClick} style={{ ...base, background: active ? on.background : '#fff', color: active ? '#fff' : '#333', border: active ? on.border : base.border }}>{label}</button>;
}
