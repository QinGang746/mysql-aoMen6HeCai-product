// 命中判定（采集结算 / 历史命中重算共用）：不同玩法不能用「特肖是否在内容里」一把梭。
// 跟随类生肖（9/8/7/6/4肖）：特肖在推荐内容里 = 命中；
// 杀肖类（2肖/杀2肖/杀4肖，或历史反推为杀肖的平台）：特肖不在内容里 = 命中；
// 波色/大小/单双/家野/五行：按特码对应属性判断；未知类型返回 null（保持待开奖/原值）。
export const BEAST = new Set(['鼠', '虎', '兔', '龙', '蛇', '猴']); // 野兽；其余为家禽
export const FOLLOW_ZODIAC = new Set(['9肖', '8肖', '7肖', '6肖', '4肖']);
export const KILL_ZODIAC = new Set(['2肖', '杀2肖', '杀4肖']);

export type DrawAttrs = {
  z: string | null;       // special_zodiac
  n: number | null;       // special_number
  color: string | null;   // special_color
  wuxing: string | null;  // special_wuxing
};

export function deriveHit(type: string, content: string, d: DrawAttrs, killMode = false): '命中' | '未命中' | null {
  const c = content ?? '';
  // 「不确定 / 不明确」是漏录占位值，不能命中
  if (c.trim() === '不确定' || c.trim() === '不明确') return '未命中';
  if (FOLLOW_ZODIAC.has(type) || KILL_ZODIAC.has(type)) {
    if (!d.z) return null;
    const inSet = c.includes(d.z);
    const kill = killMode || KILL_ZODIAC.has(type);
    return kill ? (inSet ? '未命中' : '命中') : (inSet ? '命中' : '未命中');
  }
  if (type === '波色') {
    if (!d.color) return null;
    return (c.includes(`${d.color}波`) || c.includes(d.color)) ? '命中' : '未命中';
  }
  if (type === '大小') {
    if (d.n == null || !Number.isFinite(d.n)) return null;
    return c.includes(d.n <= 24 ? '小' : '大') ? '命中' : '未命中';
  }
  if (type === '单双') {
    if (d.n == null || !Number.isFinite(d.n)) return null;
    return c.includes(d.n % 2 === 1 ? '单' : '双') ? '命中' : '未命中';
  }
  if (type === '家野') {
    if (!d.z) return null;
    return c.includes(BEAST.has(d.z) ? '野兽' : '家禽') ? '命中' : '未命中';
  }
  if (type === '五行') {
    if (!d.wuxing) return null;
    return c.includes(d.wuxing) ? '命中' : '未命中';
  }
  return null;
}

export const killKey = (pid: number | string, type: string) => `${pid}|${type}`;

/** 由已结算历史反推「杀 N 肖」：命中主要发生在特肖不在内容里（out_hit）→ 杀肖口径 */
export function inferKillKeys(
  rows: { pid: number | string; t: string; in_hit: number | string | null; out_hit: number | string | null }[],
): Set<string> {
  const out = new Set<string>();
  for (const h of rows) {
    const nOut = Number(h.out_hit ?? 0);
    const nIn = Number(h.in_hit ?? 0);
    if (nOut >= 5 && nOut > nIn) out.add(killKey(h.pid, h.t));
  }
  return out;
}
