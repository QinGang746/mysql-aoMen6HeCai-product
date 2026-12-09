'use client';
import { useState } from 'react';
import { Alert, CircularProgress } from '@mui/material';
import { useApi } from '@/components/useApi';
import { HEAD_COLORS } from '@/lib/platform';
import PlatformTypeTabs, { FOCUS_TAB, ALL_TAB } from '@/components/PlatformTypeTabs';

const T = '2px solid #3a3a3a'; // 区块外边框（加粗）；区块内部沿用 .pf-grid 的 1px 细线

// 表格列：group 决定表头分块与粗边框；w 为最小宽度；long 表示允许换行并左对齐
type Col = { key: string; label: string; w: number; group: 0 | 1 | 2 | 3; sort?: string; long?: boolean };
const COLS: Col[] = [
  { key: 'idx', label: '序号', w: 40, group: 0 },
  { key: 'ptype', label: '类型', w: 64, group: 0 },
  { key: 'platform', label: '平台', w: 84, group: 0 },
  { key: 'name', label: '预测名称', w: 170, group: 0 },
  { key: 'remark', label: '备注', w: 120, group: 1, long: true },
  { key: 'reminder', label: '提醒', w: 80, group: 1 },
  { key: 'hit', label: '历史连中', w: 88, group: 1, sort: 'hit' },
  { key: 'miss', label: '历史连断', w: 88, group: 1, sort: 'miss' },
  { key: 'rank', label: '综合排名', w: 84, group: 2, sort: 'rank' },
  { key: 'score', label: '稳定性评分', w: 96, group: 2, sort: 'score' },
  { key: 'risk', label: '风险等级', w: 84, group: 2, sort: 'risk' },
  { key: 'stars', label: '推荐指数', w: 100, group: 2, sort: 'stars' },
  { key: 'scene', label: '使用场景', w: 108, group: 2 },
  { key: 'trend', label: '近期趋势', w: 104, group: 2 },
  { key: 'stability', label: '连中稳定性', w: 124, group: 2 },
  { key: 'wave', label: '月度波动', w: 100, group: 2 },
  { key: 'complete', label: '数据完整度', w: 100, group: 2 },
  { key: 'strength', label: '核心优势', w: 140, group: 2 },
  { key: 'level', label: '平台等级分析', w: 160, group: 2, long: true },
  { key: 'mine', label: '个人备注', w: 160, group: 3, long: true },
];
const GROUPS = [
  { title: '平台信息', bg: '#b4c7e7', sub: '#b4c7e7' },
  { title: '平台表现', bg: '#c9d3ea', sub: '#dfe6f3' },
  { title: 'AI 分析', bg: '#f4b6dc', sub: '#f9d5ec' },
  { title: '个人', bg: '#d9d9d9', sub: '#ececec' },
];
// 每块最后一列：右边界为粗线
const LAST = new Set(COLS.map((c, i) => (i === COLS.length - 1 || COLS[i + 1].group !== c.group ? i : -1)).filter((i) => i >= 0));
const FIX = [40, 64, 84, 170]; // 左侧固定列宽（序号/类型/平台/预测名称）
const FIX_LEFT = FIX.map((_, i) => FIX.slice(0, i).reduce((a, b) => a + b, 0));

const num = (s: string | null) => (s ? Number((s.match(/\d+/) ?? ['0'])[0]) : null);
const RISK_ORDER: Record<string, number> = { 低风险: 0, 中风险: 1, 高风险: 2 };
const sortVal: Record<string, (r: any) => number | null> = {
  rank: (r) => r.rank,
  score: (r) => r.score,
  hit: (r) => num(r.hit),
  miss: (r) => num(r.miss),
  risk: (r) => (r.risk ? RISK_ORDER[r.risk] ?? null : null),
  stars: (r) => (r.stars ? (r.stars.match(/★/g) ?? []).length : null),
};
const sceneCat = (s: string | null) => (!s ? '其它' : s.startsWith('主力') ? '主力' : s.startsWith('辅助') ? '辅助' : s.startsWith('观察') ? '观察中' : s.startsWith('避免') ? '避免使用' : '其它');
const riskCat = (s: string | null) => (s === '低风险' || s === '中风险' || s === '高风险' ? s : '其它');
const remarkCat = (s: string | null) => (s?.includes('劣质平台') ? '劣质平台' : s?.includes('优质平台') ? '优质平台' : '一般平台');
const REMARK_BG: Record<string, string> = { 优质平台: '#c1e87f', 劣质平台: '#f4a7b0' };

const RISK_BG: Record<string, string> = { 低风险: '#8ccfa6', 中风险: '#f1d98f', 高风险: '#eba79c' };
const SCENE_BG: Record<string, string> = { 主力: '#8ccfa6', 辅助: '#a9c4e8', 观察中: '#f1d98f', 避免使用: '#eba79c' };
const scoreBg = (v: number) => (v >= 85 ? '#d5f0c8' : v >= 75 ? '#eaf6d9' : v >= 65 ? '#fff4cc' : '#fde0e0');
const trendColor = (s: string) => (s.startsWith('↗') ? '#2e7d32' : s.startsWith('↘') ? '#c62828' : '#6b7788');

function chip(text: string, bg: string) {
  return <span className="k-chip" style={{ background: bg, minWidth: 0, padding: '2px 10px', fontSize: 12.5 }}>{text}</span>;
}

// 单元格内容；返回 [内容, 额外样式]。空值由外层统一置灰
function render(c: Col, r: any, i: number): [React.ReactNode, React.CSSProperties?] {
  switch (c.key) {
    case 'idx': return [i + 1];
    case 'ptype': return [r.ptype];
    case 'platform': return [r.platform, { background: HEAD_COLORS[i % HEAD_COLORS.length] }];
    case 'name': return [<span title={r.urlName ?? ''}>{r.name}</span>, { background: HEAD_COLORS[i % HEAD_COLORS.length], textAlign: 'left' }];
    case 'remark': return [r.remark, REMARK_BG[remarkCat(r.remark)] ? { background: REMARK_BG[remarkCat(r.remark)] } : undefined];
    case 'reminder': return [r.reminder, { color: r.reminder?.includes('连中') ? '#2e7d32' : r.reminder?.includes('断') ? '#c62828' : undefined }];
    case 'hit': return [r.hit, (num(r.hit) ?? 0) >= 20 ? { color: '#d32f2f', fontWeight: 700 } : undefined];
    case 'miss': return [r.miss, (num(r.miss) ?? 0) >= 4 ? { color: '#d32f2f', fontWeight: 700 } : undefined];
    case 'rank': return [r.rank === null ? null : `#${r.rank}`];
    case 'score': return [r.score === null ? null : r.score.toFixed(1), r.score === null ? undefined : { background: scoreBg(r.score) }];
    case 'risk': return [r.risk ? chip(r.risk, RISK_BG[r.risk] ?? '#e4edf8') : null];
    case 'stars': return [r.stars, { color: '#c98a00', letterSpacing: 1 }];
    case 'scene': return [r.scene ? chip(r.scene, SCENE_BG[sceneCat(r.scene)] ?? '#e4edf8') : null];
    case 'trend': return [r.trend, { color: r.trend ? trendColor(r.trend) : undefined }];
    default: return [r[c.key]];
  }
}

export default function PlatformQuality() {
  const [typeFilter, setTypeFilter] = useState(FOCUS_TAB);
  const [risk, setRisk] = useState('');
  const [scene, setScene] = useState('');
  const [remark, setRemark] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null) // null = 接口默认顺序（先类型、再综合排名）;
  const { data, loading, error } = useApi(
    `/api/platform/info` +
    (typeFilter === FOCUS_TAB ? '?focus=1' : typeFilter !== ALL_TAB ? `?type=${encodeURIComponent(typeFilter)}` : ''),
  );

  const all: any[] = data?.rows ?? [];
  const hasAi = all.some((r) => r.rank !== null);
  const rows = all
    .filter((r) => (!risk || riskCat(r.risk) === risk) && (!scene || sceneCat(r.scene) === scene) && (!remark || remarkCat(r.remark) === remark))
    .sort((a, b) => {
      if (!sort) return 0;
      const f = sortVal[sort.key];
      const x = f(a), y = f(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1; // 空值始终排最后
      if (y === null) return -1;
      return (x - y) * sort.dir;
    });
  const aiCount = all.filter((r) => r.rank !== null).length;

  const onSort = (key: string) => setSort((s) => (s && s.key === key ? { key, dir: (-s.dir) as 1 | -1 } : { key, dir: 1 }));
  const pills = (label: string, opts: string[], val: string, set: (v: string) => void) => (
    <>
      <span className="pf-flabel">{label}</span>
      <button className={`year-btn${val === '' ? ' active' : ''}`} onClick={() => set('')}>全部</button>
      {opts.map((o) => <button key={o} className={`year-btn${val === o ? ' active' : ''}`} onClick={() => set(val === o ? '' : o)}>{o}</button>)}
    </>
  );

  return (
    <div className="ref-card">
      <div className="sticky-bar pf-compact">
        <div className="subtab-bar" style={{ borderBottom: 'none' }}>
          <PlatformTypeTabs
            value={typeFilter}
            onChange={(v) => { setTypeFilter(v); setRisk(''); setScene(''); setRemark(''); }}
            types={(data?.types ?? []) as string[]}
            focusCount={data?.focusCount}
          />
        </div>
        <div className="year-btns">
          {pills('备注', ['优质平台', '劣质平台', '一般平台'], remark, setRemark)}
          {hasAi && (
            <>
              <span className="pin-sep" />
              {pills('风险', ['低风险', '中风险', '高风险', '其它'], risk, setRisk)}
              <span className="pin-sep" />
              {pills('场景', ['主力', '辅助', '观察中', '避免使用', '其它'], scene, setScene)}
            </>
          )}
        </div>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {loading && !data && <CircularProgress />}
      {data && (
        <div style={{ opacity: loading ? 0.5 : 1, transition: 'opacity .15s' }}>
          <div className="pf-hint" style={{ margin: '4px 0 8px' }}>
            共 {all.length} 个栏目，当前显示 {rows.length} 个，其中 {aiCount} 个有 AI 分析{aiCount < all.length ? '' : ''}；点击带 ⇅ 的列标题可排序。
            数据来自 platform_info，仅为历史表现评估，不代表未来命中率。
          </div>
          <div className="pf-scroll">
            <table className="pf-tb pf-grid rk-tb">
              <thead>
                <tr>
                  {GROUPS.map((g, gi) => {
                    const n = COLS.filter((c) => c.group === gi).length;
                    const first = COLS.findIndex((c) => c.group === gi);
                    const fixed = gi === 0;
                    return (
                      <th key={g.title} colSpan={n} className={fixed ? 'sl' : undefined}
                        style={{ background: g.bg, borderTop: T, borderRight: T, ...(first === 0 ? { borderLeft: T } : {}), ...(fixed ? { left: 0, minWidth: FIX.reduce((a, b) => a + b, 0) } : {}) }}>
                        {g.title}
                      </th>
                    );
                  })}
                </tr>
                <tr>
                  {COLS.map((c, ci) => {
                    const fixed = ci < FIX.length;
                    return (
                      <th key={c.key} className={fixed ? 'sl' : undefined}
                        onClick={c.sort ? () => onSort(c.sort!) : undefined}
                        style={{
                          top: 30, minWidth: c.w, background: GROUPS[c.group].sub, borderBottom: T, cursor: c.sort ? 'pointer' : undefined,
                          ...(ci === 0 ? { borderLeft: T } : {}), ...(LAST.has(ci) ? { borderRight: T } : {}),
                          ...(fixed ? { left: FIX_LEFT[ci], width: FIX[ci], maxWidth: FIX[ci], boxSizing: 'border-box' } : {}),
                        }}>
                        {c.label}
                        {c.sort && <span style={{ marginLeft: 3, fontSize: 11, opacity: sort?.key === c.sort ? 1 : 0.4, color: sort?.key === c.sort ? '#4f7fc0' : undefined }}>{sort?.key === c.sort ? (sort?.dir === 1 ? '▲' : '▼') : '⇅'}</span>}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const last = i === rows.length - 1;
                  return (
                    <tr key={r.id} style={r.status === 0 ? { opacity: 0.55 } : undefined}>
                      {COLS.map((c, ci) => {
                        const [content, st] = render(c, r, i);
                        const empty = content === null || content === undefined || content === '';
                        const fixed = ci < FIX.length;
                        return (
                          <td key={c.key} className={fixed ? 'sl' : undefined}
                            style={{
                              minWidth: c.w, textAlign: c.long ? 'left' : undefined, whiteSpace: c.key === 'mine' ? 'normal' : undefined, lineHeight: c.long ? 1.5 : undefined,
                              padding: c.long ? '4px 8px' : undefined,
                              ...st,
                              ...(ci === 0 ? { borderLeft: T } : {}), ...(LAST.has(ci) ? { borderRight: T } : {}), ...(last ? { borderBottom: T } : {}),
                              ...(fixed ? { left: FIX_LEFT[ci], width: FIX[ci], maxWidth: FIX[ci], boxSizing: 'border-box', overflow: 'hidden' } : {}),
                            }}>
                            {empty ? '' : content}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr><td colSpan={COLS.length} style={{ padding: 24, color: '#888' }}>没有符合筛选条件的平台</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
