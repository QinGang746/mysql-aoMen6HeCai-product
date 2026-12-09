'use client';
import { BEAST } from '@/lib/attrs';

export const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;

// 生肖标签底色：野兽偏红、家禽偏绿（中等明度）
export const zodClass = (z: string) => (BEAST.has(z) ? 'wild' : 'dom');

const SOFT: Record<string, string> = {
  大: '#f6dfc0', 小: '#ddd2ee', 单: '#cfe3f3', 双: '#f4e7bd',
  红波: '#f2a0a0', 蓝波: '#86c5e8', 绿波: '#96d6a6',
  家禽: '#8ccfa6', 野兽: '#eba79c', 质: '#d9e5f5', 合: '#efe6d6',
  大单: '#f6dcc6', 大双: '#efd5e6', 小单: '#d3e5f3', 小双: '#dcedd0',
  金: '#f5e6b5', 木: '#cfe5c6', 水: '#c8e2ef', 火: '#f2cfc8', 土: '#e6dac3',
};
const PALETTE = ['#9fbfe8', '#eeaaa8', '#9bd5b3', '#efd49a', '#c6b4df', '#94d0d0', '#f0c196', '#a9c4e8', '#eaa9c3', '#98d0dc', '#c4dc9b', '#dcc29a'];

export const chipColor = (k: string, i = 0) => {
  if (SOFT[k]) return SOFT[k];
  if (BEAST.has(k)) return '#eba79c';
  if ('牛马羊鸡狗猪'.includes(k) && k.length === 1) return '#8ccfa6';
  return /^\d+$/.test(k) ? (Number(k) % 2 ? '#e6edf6' : '#ece8f3') : PALETTE[i % PALETTE.length];
};
// 横条用色：比标签底色深一档（中等明度/饱和度），与深色文字仍保持足够对比
const BAR_FIXED: Record<string, string> = {
  红波: '#ec7a7a', 蓝波: '#52aee0', 绿波: '#62be7c',
  家禽: '#5fb98a', 野兽: '#e58577',
  金: '#dfb54a', 木: '#79b66a', 水: '#5aa7d4', 火: '#e5806f', 土: '#bf9c66',
  大: '#ec9d4f', 小: '#9f86d0', 单: '#5aa7d4', 双: '#e8b84e', 质: '#6f9fd8', 合: '#d0a56e',
};
const BAR_PALETTE = ['#6f9fd8', '#e58f8c', '#6fc294', '#e6b95e', '#a98fd0', '#5fbfbf', '#ee9f64', '#7a9fd6', '#d97fa6', '#62b8cc', '#a7cc5f', '#cfa468'];
export const barColor = (title: string, k: string, i: number) =>
  BAR_FIXED[k] ?? (BEAST.has(k) ? BAR_FIXED['野兽'] : k.length === 1 && '牛马羊鸡狗猪'.includes(k) ? BAR_FIXED['家禽'] : BAR_PALETTE[i % BAR_PALETTE.length]);

export function DistBox({ title, rows }: { title: string; rows: { k: string; n: number; p: number }[] }) {
  return (
    <div className="dist-box">
      <h4>{title}</h4>
      <div className="dist-cards">
        {rows.map((r, i) => (
          <div key={r.k} className="dist-card" style={{ background: chipColor(r.k, i) }}>
            <div className="k">{r.k}</div>
            <div className="p">{r.n} / {pct(r.p)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// 生肖偏差：按当前遗漏降序，阈值 忽略<25≤提醒<30≤可以追（沿用参考页口径）
const devTag = (g: number) => (g >= 30 ? { t: '可以追', bg: '#cfe8d2' } : g >= 25 ? { t: '提醒', bg: '#f6e7b4' } : { t: '忽略', bg: '#e9ecf0' });

export function ZodGapBars({ rows }: { rows: { k: string; gap: number }[] }) {
  const max = Math.max(...rows.map((r) => r.gap), 1);
  return (
    <div className="zbars">
      {rows.map((r) => {
        const tag = devTag(r.gap);
        return (
          <div key={r.k} className="zbar-row">
            <div className={`zbar-lbl ${zodClass(r.k)}`}>{r.k}</div>
            <div className="zbar-track"><div className={`zbar-fill gap${r.gap === 0 ? ' zero' : ''}`} style={{ width: `${Math.max((r.gap / max) * 100, r.gap > 0 ? 4 : 0)}%` }} /></div>
            <div className="zbar-val">+{r.gap}</div>
            <div style={{ width: 54, textAlign: 'center', fontSize: 11.5, padding: '3px 0', borderRadius: 6, background: tag.bg, flex: 'none' }}>{tag.t}</div>
          </div>
        );
      })}
    </div>
  );
}

export function ZodFreqBars({ rows }: { rows: { k: string; n: number; p: number }[] }) {
  const max = Math.max(...rows.map((r) => r.n), 1);
  return (
    <div className="zbars">
      {rows.map((r) => (
        <div key={r.k} className="zbar-row">
          <div className={`zbar-lbl ${zodClass(r.k)}`}>{r.k}</div>
          <div className="zbar-track"><div className="zbar-fill freq" style={{ width: `${Math.max((r.n / max) * 100, 4)}%` }}><span>{r.n}</span></div></div>
          <div className="zbar-val">{pct(r.p)}</div>
        </div>
      ))}
    </div>
  );
}
