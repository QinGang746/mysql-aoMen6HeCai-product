'use client';
// 列表内联进度条：用一条横条展示「当前值 / 阈值 / 历史参考」的关系。
// 参照「重点推荐 → 特码统计 → 连肖」的刻度条，压缩成表格单元格尺寸。
import { Box } from '@mui/material';

export type GaugeMarker = { value: number; color: string; dashed?: boolean; label?: string };

export default function GaugeBar({
  value, max, markers = [], color = '#90caf9', text, width = 132, height = 8,
}: {
  value: number;
  max?: number;
  markers?: GaugeMarker[];
  color?: string;
  text?: React.ReactNode;
  width?: number;
  height?: number;
}) {
  const scale = Math.max(1, max ?? 0, value, ...markers.map((m) => m.value));
  const pos = (v: number) => `${Math.min(100, Math.max(0, (v / scale) * 100))}%`;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: width }}>
      <Box sx={{ position: 'relative', flex: 1, height, bgcolor: '#eef1f5', borderRadius: 1 }}>
        <Box sx={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: pos(value), bgcolor: color, borderRadius: 1 }} />
        {markers.map((m, i) => (
          <Box key={i} title={m.label} sx={{
            position: 'absolute', top: -2, bottom: -2, left: pos(m.value),
            borderLeft: `2px ${m.dashed ? 'dashed' : 'solid'} ${m.color}`,
          }} />
        ))}
      </Box>
      {text != null && (
        <Box component="span" sx={{ fontSize: 10.5, color: '#6b7788', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          {text}
        </Box>
      )}
    </Box>
  );
}
