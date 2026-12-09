'use client';

// 数据雷达二期 · 前端共享小组件（信号标签 / 加载 / 错误 / 百分比格式化）
import { Alert, Box, CircularProgress, Tooltip } from '@mui/material';
import { zodClass } from '@/components/Dash';
import { SOFT_HEX } from '@/lib/util';
import { colorOf } from '@/lib/lotteryMap';
import type { NumberMeta } from '@/lib/lotteryMap';
import type { SmartLevel } from '@/lib/insights/signal';
import { MIN_RELIABLE_SAMPLE, wilson } from '@/lib/stats';

export const LEVEL: Record<SmartLevel, { label: string; color: string; bg: string }> = {
  high: { label: '强提醒', color: '#a1262b', bg: '#fde0e0' },
  medium: { label: '提醒', color: '#9a6200', bg: '#fdf0cf' },
  watch: { label: '关注中', color: '#3f6fb0', bg: '#e4ecf8' },
  none: { label: '—', color: '#8a94a3', bg: '#f0f2f5' },
};

export function LevelTag({ level }: { level: SmartLevel }) {
  const s = LEVEL[level];
  return <span className="ins-tag" style={{ color: s.color, background: s.bg }}>{s.label}</span>;
}

// 生肖药丸：与一期遗漏信号的值列同款（家/野淡底），替代旧的 zbar-lbl 大方块
export function ZodiacChip({ z }: { z: string }) {
  return <span className={`ins-value ins-value-zod ${zodClass(z)}`}>{z}</span>;
}

// 号码 chip：全站统一波色浅色系（浅底深字，与覆盖号码列一致）
export function NumChip({ label }: { label: string }) {
  const color = colorOf(Number(label));
  const s = SOFT_HEX[color];
  return <span className="ins-num-chip" style={{ background: s?.bg ?? '#dfe3e8', color: s?.fg ?? '#3b4656' }}>{label}</span>;
}

// 生肖 + 该生肖全部号码（按号码对照表波色着色）——重点关注所有生肖展示的统一形态
export function ZodiacWithNumbers({ z, numberMap }: { z: string; numberMap?: NumberMeta[] }) {
  const nums = (numberMap ?? []).filter((m) => m.zodiac === z);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      <ZodiacChip z={z} />
      {nums.length > 0 && (
        <span className="ins-num-chips">
          {nums.map((m) => <NumChip key={m.label} label={m.label} />)}
        </span>
      )}
    </span>
  );
}

export function pct(x: number | null | undefined, digits = 1): string {
  return x == null ? '—' : `${(x * 100).toFixed(digits)}%`;
}

// 样本量徽章：<30 灰显「样本不足」，hover 说明波动风险
export function SampleBadge({ n }: { n: number }) {
  const low = n < MIN_RELIABLE_SAMPLE;
  return (
    <Tooltip title={low ? `样本 ${n} < ${MIN_RELIABLE_SAMPLE}，命中率波动大，仅供参考` : `样本 ${n} ≥ ${MIN_RELIABLE_SAMPLE}，统计上较稳定`}>
      <span className={`ins-sample${low ? ' low' : ''}`}>{n}{low ? ' ⚠' : ''}</span>
    </Tooltip>
  );
}

// 样本列（丰富版）：n + 命中/未命中拆分 + 命中率 + 可信标记，hover 看完整口径
export function SampleDetail({ n, hits, hitLabel = '中', minN }: { n: number; hits: number; hitLabel?: string; minN?: number }) {
  const gate = minN && minN > 0 ? minN : MIN_RELIABLE_SAMPLE;
  const low = n < gate;
  const miss = n - hits;
  const rate = n ? Math.round((hits / n) * 100) : 0;
  return (
    <Tooltip title={
      <span style={{ whiteSpace: 'pre-line', fontSize: 12, lineHeight: 1.7 }}>
        {`样本 n = ${n}（已开奖：命中+未命中；待开奖不计）\n${hitLabel} ${hits} · 未${hitLabel} ${miss}\n${hitLabel}率 = ${hits} ÷ ${n} = ${rate}%\n${low ? `样本 < ${gate}：波动大，仅供参考` : `样本 ≥ ${gate}：统计上较稳定`}`}
      </span>
    }>
      <span className={`ins-sample${low ? ' low' : ''}`} style={{ display: 'inline-flex', gap: 5, alignItems: 'baseline' }}>
        <b>{n}</b>
        <span style={{ fontSize: 11, color: '#2e7d5b' }}>{hitLabel} {hits}</span>
        <span style={{ fontSize: 11, color: '#b23a3a' }}>未{hitLabel} {miss}</span>
        <span style={{ fontSize: 11, color: low ? '#9a6200' : '#8a94a3' }}>{rate}%{low ? ' ⚠' : ''}</span>
      </span>
    </Tooltip>
  );
}

// 命中率 + 95% Wilson 置信区间（区间小字附后，hover 看完整口径）；样本不足整体灰显
export function RateCI({ hits, n, bold = false }: { hits: number; n: number; bold?: boolean }) {
  if (!n) return <span style={{ color: '#8a94a3' }}>—</span>;
  const ci = wilson(hits, n);
  const low = n < MIN_RELIABLE_SAMPLE;
  const rate = hits / n;
  return (
    <Tooltip title={`95% 置信区间 ${pct(ci!.lo)} ~ ${pct(ci!.hi)}（Wilson score interval，n=${n}）${low ? ' · 样本不足，区间宽，谨慎参考' : ''}`}>
      <span style={{ fontWeight: bold ? 700 : undefined, color: low ? '#9aa4b2' : undefined, whiteSpace: 'nowrap' }}>
        {pct(rate)}
        {ci && <span className="ins-ci">[{pct(ci.lo, 0)}–{pct(ci.hi, 0)}]</span>}
      </span>
    </Tooltip>
  );
}

export function Loading() {
  return <Box sx={{ p: 5, textAlign: 'center' }}><CircularProgress size={26} /></Box>;
}

export function ErrorAlert({ error }: { error: string | null }) {
  if (!error) return null;
  return <Alert severity="error">{error}</Alert>;
}

// 表格视觉体系（柔和版）：轻格线 #d5dce6；表头淡三色 + 细底线，靠底色层次区分信息而非线条强度
export const TABLE_SX = {
  '& th, & td': { border: '1px solid #d5dce6', py: 0.55, px: 0.75, fontSize: 12.5, whiteSpace: 'nowrap' },
  '& th': { bgcolor: '#eef2f8', fontWeight: 600, color: '#3b4656', borderBottom: '1px solid #c0cad6' },
} as const;

// 下拉/输入框统一规格：与 ins-field-box 原生输入框同款（30px 高、#cfd8e3 细边、7px 圆角、12.5px 字号）
export const PICKER_SX = {
  fontSize: 12.5,
  '& .MuiInputBase-root': { height: 30, minHeight: 30, fontSize: 12.5 },
  '& .MuiSelect-select': { py: '4px', fontSize: 12.5 },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: '#cfd8e3', borderRadius: '7px' },
  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#cfd8e3' },
  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#4f7fc0', boxShadow: '0 0 0 1px #b9cdea inset' },
} as const;
