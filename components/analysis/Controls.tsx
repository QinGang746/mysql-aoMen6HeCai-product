'use client';
import { CSSProperties } from 'react';
import { CATS, CatKey, COLOR_HEX, POS_LABELS } from '@/lib/analysis/categories';

// 分类按钮（参考平台页 subtab 样式）
export function CatButtons({ value, onChange, keys }: { value: CatKey; onChange: (k: CatKey) => void; keys?: CatKey[] }) {
  const list = CATS.filter((c) => !keys || keys.includes(c.key));
  return (
    <div className="subtab-bar" style={{ flexWrap: 'wrap', marginBottom: 10, borderBottom: 'none' }}>
      {list.map((c) => (
        <button key={c.key} className={`subtab-btn${value === c.key ? ' active' : ''}`} onClick={() => onChange(c.key)}>
          {c.label}
        </button>
      ))}
    </div>
  );
}

// 位置下拉：特码 / 平一..平六
export function PosSelect({ value, onChange }: { value: number; onChange: (p: number) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} style={selStyle}>
      {[6, 0, 1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>{POS_LABELS[p]}</option>)}
    </select>
  );
}

export const selStyle: CSSProperties = {
  height: 30, padding: '0 8px', border: '1px solid #cdd8ea', borderRadius: 6, background: '#fff',
  fontSize: 13, color: '#333', fontFamily: 'inherit',
};

// 号码球：按波色着色，无号码时显示文字
export function Ball({ label, color, size = 30, faded = false, bold = false }:
  { label: string; color?: string; size?: number; faded?: boolean; bold?: boolean }) {
  const bg = color ? COLOR_HEX[color] : '#4f7fc0';
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size, height: size, borderRadius: '50%', background: bg, color: '#fff',
      fontSize: size > 26 ? 13 : 12, fontWeight: bold ? 800 : 700,
      opacity: faded ? 0.25 : 1, flexShrink: 0,
    }}>{label}</span>
  );
}

export const cardStyle: CSSProperties = {
  background: '#fff', border: '1px solid #d4d4d4', borderRadius: 6, overflow: 'auto',
};

export const thStyle: CSSProperties = {
  padding: '8px 10px', fontWeight: 600, color: '#333', background: '#f5f7fa',
  borderBottom: '1px solid #d4d4d4', borderRight: '1px solid #e5e5e5', textAlign: 'center',
  position: 'sticky', top: 0, zIndex: 2, whiteSpace: 'nowrap',
};

export const tdStyle: CSSProperties = {
  padding: '6px 10px', borderBottom: '1px solid #ececec', borderRight: '1px solid #f0f0f0',
  textAlign: 'center', color: '#333', whiteSpace: 'nowrap',
};
