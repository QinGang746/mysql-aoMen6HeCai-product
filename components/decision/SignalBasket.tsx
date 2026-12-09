'use client';

// 信号总表 · 回本测算内的方案篮测算：接收主信号表勾选的行 → 覆盖号码并集去重 → 合成测算。
// 勾选发生在下方「信号总表」主表（basketMode 勾选列），本组件只负责算并集与展示，不另列列表。
import { useMemo } from 'react';
import { colorOf, type NumberMeta } from '@/lib/lotteryMap';
import type { SignalRow } from '@/lib/insights/signalsTable';

const SOFT: Record<string, { bg: string; fg: string }> = {
  '红': { bg: '#f2a0a0', fg: '#7a2430' }, '蓝': { bg: '#86c5e8', fg: '#12406b' }, '绿': { bg: '#96d6a6', fg: '#1d5c30' },
};

export default function SignalBasket({
  selected, unit, odds, gross = true, numberMap, onClear,
}: {
  selected: SignalRow[]; unit: number; odds: number; gross?: boolean;
  onUnit?: (n: number) => void; onOdds?: (n: number) => void;
  numberMap?: NumberMeta[]; onClear: () => void; showInputs?: boolean;
}) {
  const colorByLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of numberMap ?? []) m.set(x.label, x.color);
    return m;
  }, [numberMap]);

  const union = useMemo(() => {
    const s = new Set<string>();
    for (const r of selected) for (const n of r.numbers) s.add(n);
    return [...s].sort((a, b) => Number(a) - Number(b));
  }, [selected]);

  const n = union.length;
  const cost = n * unit;
  // 命中时只有 1 注中奖：返还 = 单注 × 赔率（含本金）或 单注 ×（赔率+1）（不含本金），再扣全部覆盖成本
  const profit = n ? unit * (gross ? odds : odds + 1) - cost : null;

  return (
    <>
      <div className="sys-calc-scene">
        方案篮合成
        <span className="ins-muted" style={{ marginLeft: 8, fontWeight: 400 }}>勾选信号 → 号码并集去重</span>
        <button className={`ins-toggle ${selected.length ? 'on' : ''}`} style={{ marginLeft: 'auto' }} onClick={onClear} disabled={!selected.length}>清空勾选</button>
      </div>
      <div className="sys-calc-line">
        <span>已选 <b>{selected.length}</b> 条</span>
        <span>覆盖 <b>{n}</b> 码</span>
        <span>每期投入 <b>{cost ? `¥${cost}` : '—'}</b></span>
        <span>命中净收益 <b style={{ color: profit == null ? undefined : profit > 0 ? '#2e7d5b' : profit < 0 ? '#b23a3a' : '#8a94a3' }}>{profit == null ? '—' : `¥${profit.toFixed(0)}`}</b></span>
        <span>命中概率 <b>{n ? `${((n / 49) * 100).toFixed(1)}%` : '—'}</b></span>
      </div>
      {n > 0 ? (
        <div style={{ margin: '4px 0' }}>
          <span className="ins-num-chips">
            {union.map((num) => {
              const s = SOFT[colorByLabel.get(num) ?? colorOf(Number(num))];
              return <span key={num} className="ins-num-chip" style={{ background: s?.bg ?? '#dfe3e8', color: s?.fg ?? '#3b4656' }}>{num}</span>;
            })}
          </span>
        </div>
      ) : (
        <div className="ins-muted" style={{ margin: '4px 0', fontSize: 12 }}>👇 在下方「信号总表」勾选信号（左侧勾选列），这里自动合成覆盖号码与测算。命中概率 = 码数÷49（纯数学）；净收益已扣全部覆盖成本。</div>
      )}
    </>
  );
}