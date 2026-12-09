// 由特码派生各类属性（规则与参考报表一致）
export const BEAST = new Set(['鼠', '虎', '兔', '龙', '蛇', '猴']); // 野兽；其余为家禽

export type RawDraw = {
  draw_date: string; issue_number: string;
  special_number: number; special_zodiac: string; special_color: string; special_wuxing: string;
};

export function derive(r: RawDraw) {
  const n = Number(r.special_number);
  const dx = n >= 25 ? '大' : '小';
  const ds = n % 2 === 1 ? '单' : '双';
  return {
    tema: n,
    tx: r.special_zodiac,
    bose: `${r.special_color}波`,
    dx, ds,
    qs: BEAST.has(r.special_zodiac) ? '野兽' : '家禽',
    wx: r.special_wuxing,
    tou: String(Math.floor(n / 10)),
    wei: String(n % 10),
    colds: `${r.special_color}${ds}`,
    combo: `${dx}${ds}`,
  };
}
