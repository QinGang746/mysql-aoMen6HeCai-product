'use client';

// 开奖侧 · 号码对：展示号码同现（两号同现频率 vs 均匀期望 + 卡方残差）。
// 原「重号邻号连号」已迁到独立「重肖重号」Tab，这里不再做子切换。
import CooccurPanel from './CooccurPanel';

export default function ShapePanel({ reload = 0, until = '' }: { reload?: number; until?: string }) {
  return <CooccurPanel reload={reload} until={until} />;
}
