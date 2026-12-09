'use client';
import { CSSProperties, ReactNode } from 'react';

// 图表卡片：统一边框、标题、副标题（与平台页一致的浅色风格）
export function ChartCard({ title, sub, children, style }:
  { title: string; sub?: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #d4d4d4', borderRadius: 6, padding: '10px 12px', ...style }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
        <span style={{ fontWeight: 600, color: '#1a3a6b', fontSize: 14 }}>{title}</span>
        {sub && <span style={{ fontSize: 12, color: '#888' }}>{sub}</span>}
      </div>
      {children}
    </div>
  );
}

// 颜色板：非波色分类使用的固定色（与走势图页的配色接近，避免过于杂乱）
export const PALETTE = ['#4f7fc0', '#e8a13b', '#2e9e5b', '#e74c3c', '#8e6cc7', '#26a69a', '#f0b94a', '#7a8493',
  '#ef7bb1', '#5c6bc0', '#8bc34a', '#ff8a65'];
