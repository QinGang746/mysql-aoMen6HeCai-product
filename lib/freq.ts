import { derive } from './attrs';

// 与参考报表脚本口径一致：1 也记作"质"（数学上 1 并非质数）
const PRIMES = new Set([1, 2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47]);
export const ZODIACS = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪'];
const pad2 = (n: number) => String(n).padStart(2, '0');

type Row = {
  draw_year: number; draw_date: string; issue_number: string;
  special_number: number; special_zodiac: string; special_color: string; special_wuxing: string;
};
type Attr = ReturnType<typeof derive> & { zh: string };

const DIMS: { title: string; note: string; cols: string[]; get: (a: Attr) => string }[] = [
  { title: '大小', note: '特码 ≥25 记"大"、≤24 记"小"', cols: ['大', '小'], get: (a) => a.dx },
  { title: '单双', note: '特码奇数记"单"、偶数记"双"', cols: ['单', '双'], get: (a) => a.ds },
  { title: '大小单双组合', note: '大小 × 单双 组合', cols: ['大单', '大双', '小单', '小双'], get: (a) => a.combo },
  { title: '波色', note: '按特码波色（红 / 蓝 / 绿）', cols: ['红波', '蓝波', '绿波'], get: (a) => a.bose },
  { title: '质合', note: '特码为质数记"质"（含 01），否则记"合"', cols: ['质', '合'], get: (a) => a.zh },
  { title: '家禽野兽', note: '家禽：牛马羊鸡狗猪；野兽：鼠虎兔龙蛇猴', cols: ['家禽', '野兽'], get: (a) => a.qs },
  { title: '五行', note: '按特码五行', cols: ['金', '木', '水', '火', '土'], get: (a) => a.wx },
  { title: '号头(0-4)', note: '号头 = 特码十位', cols: ['0', '1', '2', '3', '4'], get: (a) => a.tou },
  { title: '生肖', note: '按特码生肖', cols: ZODIACS, get: (a) => a.tx },
  { title: '号尾(0-9)', note: '号尾 = 特码个位', cols: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], get: (a) => a.wei },
];

// rows 必须按 新→旧 排序
export function buildFreq(rows: Row[]) {
  const total = rows.length;
  const attrs: Attr[] = rows.map((r) => {
    const d = derive(r);
    return { ...d, zh: PRIMES.has(d.tema) ? '质' : '合' };
  });

  const freqs = DIMS.map((d) => {
    const cnt = new Map<string, number>(d.cols.map((c) => [c, 0]));
    attrs.forEach((a) => cnt.set(d.get(a), (cnt.get(d.get(a)) ?? 0) + 1));
    return {
      title: d.title, note: d.note,
      rows: d.cols.map((k) => ({ k, n: cnt.get(k) ?? 0, p: total ? (cnt.get(k) ?? 0) / total : 0 })),
    };
  });
  const byTitle = (t: string) => freqs.find((f) => f.title === t)!.rows;

  // 号码出现次数 / 当前遗漏
  const numCnt = new Map<number, number>();
  const numFirst = new Map<number, number>();
  const zodFirst = new Map<string, number>();
  attrs.forEach((a, i) => {
    numCnt.set(a.tema, (numCnt.get(a.tema) ?? 0) + 1);
    if (!numFirst.has(a.tema)) numFirst.set(a.tema, i);
    if (!zodFirst.has(a.tx)) zodFirst.set(a.tx, i);
  });
  const nums = Array.from({ length: 49 }, (_, i) => i + 1).map((n) => ({
    k: pad2(n), n: numCnt.get(n) ?? 0, gap: numFirst.get(n) ?? total,
  }));
  const hot5 = [...nums].sort((a, b) => b.n - a.n || a.k.localeCompare(b.k)).slice(0, 5).map(({ k, n }) => ({ k, n }));
  const cold5 = [...nums].sort((a, b) => a.n - b.n || a.k.localeCompare(b.k)).slice(0, 5).map(({ k, n }) => ({ k, n }));
  const most = [...nums].sort((a, b) => b.gap - a.gap || a.k.localeCompare(b.k))[0];

  const zodGap = ZODIACS.map((k) => ({ k, gap: zodFirst.get(k) ?? total })).sort((a, b) => b.gap - a.gap);
  const first = rows[0];
  const last = rows[rows.length - 1];

  return {
    total,
    dateFrom: last?.draw_date ?? '', dateTo: first?.draw_date ?? '',
    latest: first ? { year: first.draw_year, issue: first.issue_number, date: first.draw_date } : null,
    hot5, cold5, mostMissing: most ? { k: most.k, gap: most.gap } : null,
    dist: { dx: byTitle('大小'), ds: byTitle('单双'), bose: byTitle('波色'), qs: byTitle('家禽野兽') },
    freqs, zodFreq: byTitle('生肖'), zodGap,
  };
}
