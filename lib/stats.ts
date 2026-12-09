// 统计严谨性工具：Wilson 置信区间 + 可靠样本阈值
// 用途：命中率/开出率附 95% CI，样本 <30 灰显提示，避免把小样本噪声当信号。

export const MIN_RELIABLE_SAMPLE = 30;

// Wilson score interval（默认 95%，z=1.96）；n<=0 返回 null
export function wilson(hits: number, n: number, z = 1.96): { lo: number; hi: number } | null {
  if (!n || n <= 0) return null;
  const p = Math.min(1, Math.max(0, hits / n));
  const denom = 1 + (z * z) / n;
  const center = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return { lo: Math.max(0, (center - margin) / denom), hi: Math.min(1, (center + margin) / denom) };
}