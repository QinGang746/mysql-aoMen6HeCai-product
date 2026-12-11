// 连中/连断的统一口径。
// 占位值（不确定/不明确）的语义是「不对称」的：
//   - 连中：占位视为一次非命中，会中断连中；
//   - 连断：占位不计数、也不中断，只看真实命中/未命中。
// 这样补默认值不会把连断刷成几十次，也不会让连中跨过未预测的日期。
export type StreakItem = {
  hit: boolean;
  placeholder?: boolean;
  pending?: boolean; // 真实预测但尚未结算：跳过
  date?: string;
};

export type StreakStats = {
  maxHit: number;
  maxMiss: number;
  maxHitEndIndex: number;
  maxMissEndIndex: number;
  current: number;
  currentStatus: 'hit' | 'miss' | 'none';
  averageHit: number | null;
  averageMiss: number | null;
  hits: number;
  valid: number;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function computeStreakStats(items: StreakItem[]): StreakStats {
  let maxHit = 0;
  let maxMiss = 0;
  let maxHitEndIndex = -1;
  let maxMissEndIndex = -1;
  let hitRun = 0;
  let missRun = 0;
  let hits = 0;
  let valid = 0;
  const hitRuns: number[] = [];
  const missRuns: number[] = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.pending) continue;
    if (it.placeholder) {
      // 占位中断连中；连断忽略占位，继续累计
      if (hitRun > 0) { hitRuns.push(hitRun); hitRun = 0; }
      continue;
    }
    valid++;
    if (it.hit) {
      hits++;
      if (missRun > 0) { missRuns.push(missRun); missRun = 0; }
      hitRun++;
      if (hitRun > maxHit) { maxHit = hitRun; maxHitEndIndex = i; }
    } else {
      if (hitRun > 0) { hitRuns.push(hitRun); hitRun = 0; }
      missRun++;
      if (missRun > maxMiss) { maxMiss = missRun; maxMissEndIndex = i; }
    }
  }

  const currentStatus: StreakStats['currentStatus'] = hitRun > 0 ? 'hit' : missRun > 0 ? 'miss' : 'none';
  return {
    maxHit,
    maxMiss,
    maxHitEndIndex,
    maxMissEndIndex,
    current: currentStatus === 'hit' ? hitRun : currentStatus === 'miss' ? missRun : 0,
    currentStatus,
    averageHit: mean(hitRuns),
    averageMiss: mean(missRuns),
    hits,
    valid,
  };
}

/** 每一行处理完后的历史最大连中/连断（预测历史弹窗逐行展示用） */
export function computePrefixMax(items: StreakItem[]): { maxHit: number[]; maxMiss: number[] } {
  const maxHit: number[] = [];
  const maxMiss: number[] = [];
  let mh = 0;
  let mm = 0;
  let hitRun = 0;
  let missRun = 0;
  for (const it of items) {
    if (!it.pending) {
      if (it.placeholder) {
        hitRun = 0;
      } else if (it.hit) {
        missRun = 0;
        hitRun++;
        if (hitRun > mh) mh = hitRun;
      } else {
        hitRun = 0;
        missRun++;
        if (missRun > mm) mm = missRun;
      }
    }
    maxHit.push(mh);
    maxMiss.push(mm);
  }
  return { maxHit, maxMiss };
}