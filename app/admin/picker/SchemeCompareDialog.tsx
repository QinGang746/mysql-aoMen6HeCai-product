'use client';
// 收藏方案 → 比较工具：比较勾选方案之间哪些号码重叠、哪些只属于某一个方案。
// 纯前端计算，不写库；口径可切换「精准号码 / 备选号码」。
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Dialog, DialogContent, DialogTitle, IconButton, Snackbar,
} from '@mui/material';
import Close from '@mui/icons-material/Close';
import { copyText } from '@/lib/clipboard';
import { SOFT_HEX } from '@/lib/util';
import { compareSchemeSets, type PickNumber } from '@/lib/picker';

export type CompareScheme = {
  id: number;
  name: string;
  numbers: number[];
  anyNumbers: number[];
  lunarYear?: number;
  ownerName?: string;
  createdAt?: string;
};

type Mode = 'precise' | 'any';
type Filter = 'all' | 'common' | 'partial' | 'exclusive';

const pad = (n: number) => String(n).padStart(2, '0');
const btnSx = { textTransform: 'none', minWidth: 0, px: 0.8, fontSize: 12 } as const;

function NumChip({ n, meta }: { n: number; meta?: PickNumber }) {
  const c = SOFT_HEX[meta?.color ?? ''] ?? { bg: '#eef1f5', fg: '#3b4656' };
  const label = pad(n);
  return (
    <span className="pick-cmp-num" style={{ background: c.bg, color: c.fg }}
      title={`${label}${meta ? ` · ${meta.zodiac} · ${meta.color}波${meta.wuxing ? ` · ${meta.wuxing}` : ''}` : ''}`}>
      {label}
    </span>
  );
}

export default function SchemeCompareDialog({
  open, onClose, onRemove, schemes, rows,
}: {
  open: boolean;
  onClose: () => void;
  onRemove: (id: number) => void;
  schemes: CompareScheme[];
  rows: PickNumber[];
}) {
  const [mode, setMode] = useState<Mode>('precise');
  const [filter, setFilter] = useState<Filter>('all');
  const [tip, setTip] = useState('');

  const preciseTotal = useMemo(() => new Set(schemes.flatMap((s) => s.numbers ?? [])).size, [schemes]);
  const anyTotal = useMemo(() => new Set(schemes.flatMap((s) => s.anyNumbers ?? [])).size, [schemes]);

  // 打开时重置筛选；若所有方案的精准都为空但有备选，自动切到备选
  useEffect(() => {
    if (!open) return;
    setFilter('all');
    const noPrecise = schemes.every((s) => (s.numbers ?? []).length === 0);
    setMode(noPrecise && anyTotal > 0 ? 'any' : 'precise');
  }, [open, schemes, anyTotal]);

  const cmp = useMemo(() => compareSchemeSets(schemes.map((s) => ({
    id: s.id,
    name: s.name,
    numbers: mode === 'precise' ? (s.numbers ?? []) : (s.anyNumbers ?? []),
  }))), [schemes, mode]);

  const pickByNumber = useMemo(() => new Map(rows.map((r) => [r.number, r])), [rows]);

  const matrix = useMemo(() => {
    const n = cmp.labels.length;
    return cmp.union.filter((x) => {
      const k = cmp.occurrences.get(x)?.length ?? 0;
      if (filter === 'common') return k === n;
      if (filter === 'partial') return k > 1 && k < n;
      if (filter === 'exclusive') return k === 1;
      return true;
    });
  }, [cmp, filter]);

  const partialNumbers = useMemo(() => cmp.partial.flatMap((g) => g.numbers), [cmp]);
  const exclusiveNumbers = useMemo(() => cmp.exclusive.flatMap((e) => e.numbers), [cmp]);
  const crossYear = useMemo(() => new Set(schemes.map((s) => s.lunarYear).filter(Boolean)).size > 1, [schemes]);

  const copy = async (list: number[], label: string) => {
    if (!list.length) return;
    const ok = await copyText(list.map(pad).join(','));
    setTip(ok ? `已复制${label}（${list.length} 码）` : '复制失败，请手动选择');
  };

  const unit = mode === 'precise' ? '精准' : '备选';
  const n = cmp.labels.length;

  // 方案小块（固定宽度、固定 3 行）：① 序号 + 删除 ② 标题 + 创建人 ③ 时间 · 精准数 · 备选数
  const cardOf = (s: CompareScheme, i: number) => {
    const time = String(s.createdAt ?? '').slice(0, 16).replace('T', ' ');
    const precise = (s.numbers ?? []).length;
    const any = (s.anyNumbers ?? []).length;
    return (
      <div className="pick-cmp-card" key={s.id}>
        <div className="pick-cmp-top">
          <span className="pick-cmp-seq">序{i + 1}</span>
          <button type="button" className="pick-cmp-del" title="从比较中移除" aria-label="从比较中移除"
            onClick={() => onRemove(s.id)}>×</button>
        </div>
        <div className="pick-cmp-mid">
          <span className="pick-cmp-title" title={s.name}>{s.name}</span>
          <span className="pick-cmp-owner" title={s.ownerName ?? ''}>{s.ownerName || '—'}</span>
        </div>
        <div className="pick-cmp-meta" title={`${time ? `${time} · ` : ''}精准 ${precise} 码 · 备选 ${any} 码`}>
          {time ? `${time} · ` : ''}精准 {precise} · 备选 {any}
        </div>
      </div>
    );
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle sx={{ pr: 5, fontSize: 15, fontWeight: 700, color: '#2f3a4a' }}>
        方案比较
        <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: '#8a94a3' }}>
          {n} 个方案 · {unit}号码 · 重叠与独有
        </span>
        <IconButton size="small" onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
          <Close fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 1.5 }}>
        {n === 0 ? (
          <Alert severity="info" sx={{ py: 0.25 }}>请至少勾选 2 个方案后再比较。</Alert>
        ) : n === 1 ? (
          <>
            <Alert severity="info" sx={{ mb: 1, py: 0.25 }}>当前只有 1 个方案，请再勾选至少 1 个；也可以点卡片右上角 × 移除。</Alert>
            <div className="pick-cmp-cards">{schemes.map(cardOf)}</div>
          </>
        ) : (
          <>
            {crossYear && (
              <div className="pick-cmp-warn">
                所选方案跨农历年，重叠只按号码本身判断；号码的生肖/波色按当前页面所选农历年展示。
              </div>
            )}

            {/* 口径 + 复制 */}
            <div className="pick-cmp-toolbar">
              <span className="pick-scheme-label">口径</span>
              <div className="pick-cmp-seg">
                <button type="button" className={mode === 'precise' ? 'on' : ''} onClick={() => setMode('precise')}>
                  精准号码（{preciseTotal}）
                </button>
                <button type="button" className={mode === 'any' ? 'on' : ''} onClick={() => setMode('any')}
                  disabled={anyTotal === 0}>
                  备选号码（{anyTotal}）
                </button>
              </div>
              <span style={{ flex: 1 }} />
              <Button size="small" onClick={() => { void copy(cmp.intersection, '共有号码'); }}
                disabled={!cmp.intersection.length} sx={btnSx}>复制共有</Button>
              <Button size="small" onClick={() => { void copy(partialNumbers, '部分重叠'); }}
                disabled={!partialNumbers.length} sx={btnSx}>复制部分重叠</Button>
              <Button size="small" onClick={() => { void copy(exclusiveNumbers, '独有号码'); }}
                disabled={!exclusiveNumbers.length} sx={btnSx}>复制独有</Button>
              <Button size="small" variant="outlined" onClick={() => { void copy(cmp.union, '全部并集'); }}
                disabled={!cmp.union.length} sx={btnSx}>复制并集</Button>
            </div>

            {mode === 'any' && anyTotal === 0 && (
              <Alert severity="info" sx={{ mb: 1, py: 0.25 }}>所选方案都没有备选号码，请切回「精准号码」。</Alert>
            )}

            {/* 方案概览 */}
            <div className="pick-cmp-cards">{schemes.map(cardOf)}</div>

            {/* 全部共有 */}
            <div className="pick-cmp-block">
              <div className="pick-cmp-block-head">
                <h3>全部共有</h3>
                <span className="n">{n}/{n} 个方案 · {cmp.intersection.length} 码</span>
                <button type="button" className="pick-copy-mini" disabled={!cmp.intersection.length}
                  onClick={() => { void copy(cmp.intersection, '共有号码'); }}>复制</button>
              </div>
              {cmp.intersection.length ? (
                <div className="pick-cmp-nums">
                  {cmp.intersection.map((x) => <NumChip key={x} n={x} meta={pickByNumber.get(x)} />)}
                </div>
              ) : <div className="pick-cmp-hint">没有所有方案共有的号码</div>}
            </div>

            {/* 部分重叠（至少 3 个方案时才存在） */}
            {n >= 3 && (
              <div className="pick-cmp-block">
                <div className="pick-cmp-block-head">
                  <h3>部分重叠</h3>
                  <span className="n">被 2 ~ {n - 1} 个方案包含 · {partialNumbers.length} 码</span>
                </div>
                {!cmp.partial.length ? (
                  <div className="pick-cmp-hint">没有被部分方案共同包含的号码</div>
                ) : (
                  <div className="pick-cmp-table">
                    <table>
                      <thead>
                        <tr>
                          <th style={{ width: '26%' }}>重叠组合</th>
                          <th style={{ width: 64 }}>号码数</th>
                          <th>号码</th>
                          <th style={{ width: 64 }}>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cmp.partial.map((g) => {
                          const label = g.indices.map((i) => `序${i + 1}`).join('<>');
                          return (
                            <tr key={g.indices.join('-')}>
                              <td className="left">
                                <span className="pick-cmp-k">{label}</span>
                                <div className="pick-cmp-sub" title={g.indices.map((i) => `序${i + 1}：${schemes[i]?.name ?? ''}`).join(' / ')}>
                                  {g.indices.map((i) => schemes[i]?.name ?? `序${i + 1}`).join(' / ')}
                                </div>
                              </td>
                              <td>{g.numbers.length}</td>
                              <td className="nums">
                                <div className="pick-cmp-nums">
                                  {g.numbers.map((x) => <NumChip key={x} n={x} meta={pickByNumber.get(x)} />)}
                                </div>
                              </td>
                              <td>
                                <button type="button" className="pick-copy-mini" disabled={!g.numbers.length}
                                  onClick={() => { void copy(g.numbers, `部分重叠（${label}）`); }}>复制</button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* 各方案独有 */}
            <div className="pick-cmp-block">
              <div className="pick-cmp-block-head">
                <h3>各方案独有</h3>
                <span className="n">只出现在一个方案中 · {exclusiveNumbers.length} 码</span>
              </div>
              <div className="pick-cmp-table">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: '30%' }}>方案</th>
                      <th style={{ width: 64 }}>号码数</th>
                      <th>独有号码</th>
                      <th style={{ width: 64 }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cmp.exclusive.map((e, i) => (
                      <tr key={e.id}>
                        <td className="left">
                          <span className="pick-cmp-seq-inline">序{i + 1}</span>
                          <span className="pick-cmp-ename" title={e.name}>{e.name}</span>
                        </td>
                        <td>{e.numbers.length}</td>
                        <td className="nums">
                          {e.numbers.length ? (
                            <div className="pick-cmp-nums">
                              {e.numbers.map((x) => <NumChip key={x} n={x} meta={pickByNumber.get(x)} />)}
                            </div>
                          ) : <span className="pick-cmp-hint">没有独有号码</span>}
                        </td>
                        <td>
                          <button type="button" className="pick-copy-mini" disabled={!e.numbers.length}
                            onClick={() => { void copy(e.numbers, `${e.name} 独有`); }}>复制</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 明细矩阵 */}
            <div className="pick-cmp-block">
              <div className="pick-cmp-block-head">
                <h3>明细矩阵</h3>
                <span className="n">{matrix.length} / {cmp.union.length} 码</span>
                <div className="pick-cmp-seg" style={{ marginLeft: 'auto' }}>
                  {([['all', '全部'], ['common', '共有'], ['partial', '部分'], ['exclusive', '独有']] as const).map(([k, t]) => (
                    <button key={k} type="button" className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{t}</button>
                  ))}
                </div>
              </div>
              <div className="pick-cmp-matrix">
                <table>
                  <thead>
                    <tr>
                      <th>号码</th>
                      {cmp.labels.map((label, i) => <th key={i} title={label}>{label}</th>)}
                      <th>出现</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.map((x) => {
                      const occ = cmp.occurrences.get(x) ?? [];
                      return (
                        <tr key={x}>
                          <td><NumChip n={x} meta={pickByNumber.get(x)} /></td>
                          {cmp.labels.map((_, i) => (
                            <td key={i} className={`c${occ.includes(i) ? ' on' : ''}`}>{occ.includes(i) ? '✓' : ''}</td>
                          ))}
                          <td className="c on">{occ.length}/{n}</td>
                        </tr>
                      );
                    })}
                    {!matrix.length && (
                      <tr>
                        <td colSpan={n + 2} style={{ textAlign: 'center', color: '#8a94a3', padding: 18 }}>
                          没有符合当前筛选的号码
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 两两重叠 */}
            {n >= 2 && n <= 6 && (
              <div className="pick-cmp-block">
                <div className="pick-cmp-block-head">
                  <h3>两两重叠</h3>
                  <span className="n">交集 / 并集 · 重合度 = 交集 ÷ 并集</span>
                </div>
                <div className="pick-cmp-matrix" style={{ maxHeight: 'none' }}>
                  <table>
                    <thead>
                      <tr><th>方案对</th><th>交集</th><th>并集</th><th>重合度</th></tr>
                    </thead>
                    <tbody>
                      {cmp.pairs.map((p) => (
                        <tr key={`${p.i}-${p.j}`}>
                          <td>{cmp.labels[p.i]} ↔ {cmp.labels[p.j]}</td>
                          <td className="c on">{p.overlap}</td>
                          <td className="c">{p.union}</td>
                          <td className="c on">{p.union ? `${Math.round(p.jaccard * 100)}%` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {n > 6 && <div className="pick-cmp-hint">方案较多（{n} 个），已隐藏两两重叠矩阵；可用上方筛选查看重叠情况。</div>}
          </>
        )}
      </DialogContent>
      <Snackbar open={!!tip} autoHideDuration={2200} onClose={() => setTip('')} message={tip}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </Dialog>
  );
}