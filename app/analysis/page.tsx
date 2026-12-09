'use client';
import { useEffect, useMemo, useState } from 'react';
import { Draw, GROUPS, POS_LABELS, Sel } from '@/lib/analysis/categories';
import OmissionTab from '@/components/analysis/OmissionTab';
import { selStyle } from '@/components/analysis/Controls';

// 二级筛选：单分类 + 三个合并分组
const SEL_TABS: { key: Sel; label: string }[] = [
  { key: 'number', label: '号码' },
  { key: 'zodiac', label: '生肖' },
  { key: 'wdx', label: GROUPS.wdx.label },
  { key: 'htw', label: GROUPS.htw.label },
  { key: 'wdb', label: GROUPS.wdb.label },
];
// 统计窗口：最近 50 / 100 / 200 / 500 / 全部（默认 200）
const WINDOWS = [
  { v: 50, l: '最近50期' }, { v: 100, l: '最近100期' }, { v: 200, l: '最近200期' },
  { v: 500, l: '最近500期' }, { v: 0, l: '全部' },
];

// 顶部筛选按钮（与频率统计页保持一致）
const filterBtn = (active: boolean): React.CSSProperties => ({
  height: 30, padding: '0 12px', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit',
  fontSize: 13, border: `1px solid ${active ? '#4f7fc0' : '#cdd8ea'}`,
  background: active ? '#4f7fc0' : '#fff', color: active ? '#fff' : '#3b4656',
  boxShadow: active ? '0 1px 2px rgba(79,127,192,.25)' : 'none',
});

export default function AnalysisPage() {
  const [win, setWin] = useState(200);
  const [pos, setPos] = useState(6);          // 默认特码
  const [sel, setSel] = useState<Sel>('number');
  const [all, setAll] = useState<Draw[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/analysis').then((r) => r.json())
      .then((j) => (j.error ? setErr(j.error) : setAll(j.draws)))
      .catch((e) => setErr(String(e)));
  }, []);

  const draws = useMemo(() => (all ? (win > 0 ? all.slice(0, win) : all) : []), [all, win]);

  return (
    <div className="ana-page">{/* 筛选 + 左右报表：宽度铺满，高度随视口自适应 */}
      <span data-export-scope style={{ display: 'none' }}>
        遗漏统计：{POS_LABELS[pos]} · {WINDOWS.find((w) => w.v === win)?.l ?? `最近${win}期`} · {SEL_TABS.find((t) => t.key === sel)?.label ?? ''}
      </span>
      {/* 位置 · 窗口 · 分类筛选（同一行，样式与频率统计页一致） */}
      <div style={{
        background: '#fff', border: '1px solid #e5e9ef', borderRadius: 12,
        padding: '10px 14px', boxShadow: '0 2px 8px rgba(47,58,74,.06)',
        display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12, flex: '0 0 auto',
      }}>
        <select value={pos} onChange={(e) => setPos(Number(e.target.value))} style={selStyle}>
          {[6, 0, 1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>{POS_LABELS[p]}</option>)}
        </select>
        <select value={win} onChange={(e) => setWin(Number(e.target.value))} style={selStyle}>
          {WINDOWS.map((w) => <option key={w.v} value={w.v}>{w.l}</option>)}
        </select>
        <span style={{ width: 1, height: 22, background: '#cdd8ea', margin: '0 4px' }} />
        {SEL_TABS.map((t) => (
          <button key={t.key} style={filterBtn(sel === t.key)} onClick={() => setSel(t.key)}>
            {t.label}
          </button>
        ))}
        {all && <span style={{ fontSize: 12, color: '#888', marginLeft: 'auto' }}>共 {all.length} 期，统计 {draws.length} 期</span>}
      </div>

      {err && <div style={{ color: '#c62828', marginBottom: 10 }}>加载失败：{err}</div>}
      {!all && !err && <div style={{ color: '#666' }}>加载中…</div>}

      {/* key={sel}：切换分类/分组时整块重新挂载，右侧滚动条与选中状态复原 */}
      {all && <OmissionTab key={sel} draws={draws} pos={pos} sel={sel} />}
    </div>
  );
}
