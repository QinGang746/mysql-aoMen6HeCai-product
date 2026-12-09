'use client';
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis, Area, AreaChart, Treemap,
} from 'recharts';
import {
  CatKey, Draw, COLOR_HEX, OMIT_THRESHOLD, Sel, Stat, catDef, catsOf, cumulativeSeries, gapByPred, isGroup,
  matcherOf, numColor, omissionByPred, rollingPctSeries, selLabel, statsFor, valueOf,
  OMIT_SCALES, omitBandLabels, omitColorOf,
} from '@/lib/analysis/categories';
import { ChartCard, PALETTE } from './ChartCard';
import { useIsMobile } from '@/components/useDevice';

const AXIS = { fontSize: 11, fill: '#666' };
const GRID = '#eef1f5';
// 多系列图（累计/滚动/堆叠）只适用于取值较少的单分类；号码(49 个值)会画 49 条线，不再绘制
const MULTI_MAX = 12;
const isMulti = (cat: CatKey) => catDef(cat).values.length <= MULTI_MAX;

// —— 图表 hover 提示：字段与左侧统计表保持一致 ——
type TipField = { k: string; v: React.ReactNode };
const issueText = (s: string | null) => (s ? `${s}期` : '—');

function baseTipFields(s: Stat, sel: Sel, zodiacMap: Record<string, string>): TipField[] {
  const out: TipField[] = [];
  if (isGroup(sel)) out.push({ k: '类别', v: catDef(s.cat).label });
  if (s.cat === 'number') {
    out.push({ k: '号码', v: s.value });
    out.push({ k: '生肖', v: zodiacMap[s.value] ?? '—' });
  } else {
    out.push({ k: isGroup(sel) ? '取值' : selLabel(sel), v: s.label });
  }
  return out;
}

function freqTipFields(s: Stat, sel: Sel, zodiacMap: Record<string, string>): TipField[] {
  return [
    ...baseTipFields(s, sel, zodiacMap),
    { k: '次数', v: s.count },
    { k: '占比', v: `${(s.pct * 100).toFixed(1)}%` },
    { k: '期数', v: issueText(s.lastIssue) },
    { k: '期数时间', v: s.lastDate ?? '—' },
  ];
}

function omitTipFields(s: Stat, sel: Sel, zodiacMap: Record<string, string>): TipField[] {
  return [
    ...baseTipFields(s, sel, zodiacMap),
    { k: '遗漏', v: s.neverInWindow ? `≥${s.current}` : s.current },
    { k: '期数', v: issueText(s.lastIssue) },
    { k: '期数时间', v: s.lastDate ?? '—' },
    { k: '最大', v: s.maxOmit },
    { k: '次数', v: s.count },
  ];
}

// 预测查看页：去掉期数/期数时间，并在末尾追加平台备注（多个备注去重后由调用方拼好）
function tipFields(
  s: Stat, sel: Sel, zodiacMap: Record<string, string>, kind: 'freq' | 'omit',
  hideIssue: boolean, remarkOf?: (label: string) => string | null,
): TipField[] {
  const fields = kind === 'omit' ? omitTipFields(s, sel, zodiacMap) : freqTipFields(s, sel, zodiacMap);
  const out = hideIssue ? fields.filter((f) => f.k !== '期数' && f.k !== '期数时间') : fields;
  if (remarkOf) out.push({ k: '备注', v: remarkOf(s.label) ?? '—' });
  return out;
}

function StatTipBox({ fields }: { fields: TipField[] }) {
  return (
    <div className="stat-tip">
      {fields.map((f) => (
        <div className={`stat-tip-row${f.k === '备注' ? ' remark' : ''}`} key={f.k}>
          <span className="stat-tip-k">{f.k}</span>
          <span className="stat-tip-v">{f.v}</span>
        </div>
      ))}
    </div>
  );
}

// 柱状图用：Recharts 会把 active / payload 注入进来
function StatChartTip({ active, payload, kind, sel, zodiacMap, hideIssue, remarkOf }: any) {
  if (!active || !payload?.length) return null;
  const s: Stat | undefined = payload[0]?.payload?.s;
  if (!s) return null;
  return <StatTipBox fields={tipFields(s, sel, zodiacMap, kind, !!hideIssue, remarkOf)} />;
}

// 热力图用：固定定位提示。悬停状态只在这个小组件内部更新，
// 移动鼠标时直接改 DOM 的 left/top，不触发树图重渲染，保证跟手顺滑。
export type HeatTipApi = {
  show: (label: string, x: number, y: number) => void;
  move: (x: number, y: number) => void;
  hide: () => void;
};

const HeatHover = forwardRef<HeatTipApi, {
  stats: Stat[]; sel: Sel; zodiacMap: Record<string, string>; kind: 'freq' | 'omit';
  hideIssue?: boolean; remarkOf?: (label: string) => string | null;
}>(
  function HeatHover({ stats, sel, zodiacMap, kind, hideIssue, remarkOf }, ref) {
    const [label, setLabel] = useState<string | null>(null);
    const boxRef = useRef<HTMLDivElement>(null);
    const posRef = useRef<{ x: number; y: number } | null>(null);

    const placeTip = (el: HTMLElement, x: number, y: number) => {
      const w = 240, h = 260, m = 8;
      el.style.display = '';
      el.style.left = `${Math.max(m, Math.min(x + 8, window.innerWidth - w - m))}px`;
      el.style.top = `${Math.max(m, Math.min(y + 8, window.innerHeight - h - m))}px`;
    };
    const place = (x: number, y: number) => {
      posRef.current = { x, y };
      if (boxRef.current) placeTip(boxRef.current, x, y);
    };

    // 首次出现时节点刚挂载，在绘制前定位，避免闪一下
    useLayoutEffect(() => {
      if (label && posRef.current && boxRef.current) placeTip(boxRef.current, posRef.current.x, posRef.current.y);
    }, [label]); // eslint-disable-line react-hooks/exhaustive-deps

    useImperativeHandle(ref, () => ({
      show: (l, x, y) => {
        setLabel((prev) => (prev === l ? prev : l));
        place(x, y);
      },
      move: (x, y) => place(x, y),
      hide: () => {
        if (boxRef.current) boxRef.current.style.display = 'none';
        setLabel((prev) => (prev ? null : prev));
      },
    }), []);

    const stat = label ? stats.find((s) => s.label === label) : undefined;
    if (!label || !stat) return null;
    return (
      <div ref={boxRef} className="stat-tip stat-tip-fixed heat-tip">
        <StatTipBox fields={tipFields(stat, sel, zodiacMap, kind, !!hideIssue, remarkOf)} />
      </div>
    );
  },
);

// 遗漏分级颜色：≥10 深红，≥阈值(4) 浅红，其余蓝色；选中为深蓝
const TIER_DEEP = 10;
const omitColor = (v: number, sel: boolean) =>
  sel ? '#1a3a6b' : v >= TIER_DEEP ? '#c62828' : v >= OMIT_THRESHOLD ? '#ef9a9a' : '#8fb4e3';

// —— 当前遗漏柱状图：号码用竖向（按号码顺序），其它用横向（按遗漏降序）——
export function OmissionBars({ stats, selected, onSelect, sel }:
  { stats: Stat[]; selected: string | null; onSelect: (label: string) => void; sel: Sel }) {
  const vertical = sel === 'number';
  const data = useMemo(() => {
    const base = stats.map((s) => ({ name: s.label, omit: s.current }));
    return vertical ? base : base.sort((a, b) => b.omit - a.omit);
  }, [stats, vertical]);
  const sub = `浅红 ≥${OMIT_THRESHOLD} 期 · 深红 ≥${TIER_DEEP} 期 · 点击柱子联动左侧`;
  const cells = data.map((d) => <Cell key={d.name} fill={omitColor(d.omit, d.name === selected)} />);
  if (vertical) {
    return (
      <ChartCard title="当前遗漏（竖向柱状图）" sub={sub}>
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="name" tick={{ ...AXIS, fontSize: 10 }} interval={0} />
            <YAxis tick={AXIS} allowDecimals={false} />
            <Tooltip formatter={(v) => [`${v} 期`, '当前遗漏']} />
            <Bar dataKey="omit" onClick={(e: any) => onSelect(e.name)} cursor="pointer">{cells}</Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    );
  }
  const h = Math.min(260, Math.max(200, data.length * 17 + 36));
  return (
    <ChartCard title="当前遗漏（横向柱状图）" sub={sub}>
      <ResponsiveContainer width="100%" height={h}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, left: 4, bottom: 4 }}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" tick={AXIS} allowDecimals={false} />
          <YAxis type="category" dataKey="name" tick={AXIS} width={64} interval={0} />
          <Tooltip formatter={(v) => [`${v} 期`, '当前遗漏']} />
          <Bar dataKey="omit" barSize={10} onClick={(e: any) => onSelect(e.name)} cursor="pointer">{cells}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

// —— 选中项的详情：两个图表 tab（折线图 默认 / 柱状图）——
// 外层用 key={label} 渲染，切换选中项时回到默认的折线图
export function OmissionDetail({ draws, pos, stat }: { draws: Draw[]; pos: number; stat: Stat }) {
  const [mode, setMode] = useState<'line' | 'bar'>('line');
  const pred = useMemo(() => matcherOf(stat, pos), [stat, pos]);
  const line = useMemo(() => [...omissionByPred(draws, pred)].reverse(), [draws, pred]);
  const gaps = useMemo(() => gapByPred(draws, pred), [draws, pred]);
  const title = mode === 'line' ? `遗漏走势（折线图）：${stat.label}` : `历次遗漏（柱状图）：${stat.label}`;
  return (
    <ChartCard title={title} sub={mode === 'line' ? '遗漏为 0 即本期开出' : '每两次出现之间相隔的期数'}>
      <div className="subtab-bar" style={{ marginBottom: 8, borderBottom: '1px solid #e3e6ea' }}>
        <button className={`subtab-btn${mode === 'line' ? ' active' : ''}`} onClick={() => setMode('line')}>折线图</button>
        <button className={`subtab-btn${mode === 'bar' ? ' active' : ''}`} onClick={() => setMode('bar')}>柱状图</button>
      </div>
      {mode === 'line' ? (
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={line} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
            <CartesianGrid stroke={GRID} />
            <XAxis dataKey="issue" tick={AXIS} minTickGap={24} />
            <YAxis tick={AXIS} allowDecimals={false} />
            <Tooltip formatter={(v) => [`${v} 期`, '遗漏']} labelFormatter={(l) => `期数 ${l}`} />
            <Line type="monotone" dataKey="omit" stroke="#1e88e5" strokeWidth={1.5} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={gaps} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="issue" tick={AXIS} minTickGap={24} />
            <YAxis tick={AXIS} allowDecimals={false} />
            <Tooltip formatter={(v) => [`${v} 期`, '相隔']} labelFormatter={(l) => `期数 ${l}`} />
            <Bar dataKey="gap" fill="#8fb4e3" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}

// —— 遗漏统计右侧：当前遗漏热力图 / 柱状图 / 选中项遗漏折线，一个卡片内切换 ——
// 热力图为树图：面积=当前遗漏期数，颜色按遗漏程度分级
function OmitHeatCell(p: any) {
  const { x, y, width, height, name, colorMap, onSelect, selected, currentMap, neverMap, tip } = p;
  if (!name || p.depth === 0 || !width || !height || width < 3 || height < 3) return null;
  const v = currentMap?.[name] ?? Math.round(p.value ?? p.size ?? 0);
  const fill = colorMap?.[name] ?? '#ccc';
  const big = width > 46 && height > 36;
  return (
    <g
      onClick={() => onSelect?.(name)}
      onMouseEnter={(e) => tip?.current?.show(name, e.clientX, e.clientY)}
      onMouseMove={(e) => tip?.current?.move(e.clientX, e.clientY)}
      onMouseLeave={() => tip?.current?.hide()}
      style={{ cursor: 'pointer' }}
    >
      <rect x={x} y={y} width={width} height={height} fill={fill} shapeRendering="crispEdges"
        stroke={name === selected ? '#1a3a6b' : '#fff'} strokeWidth={name === selected ? 3 : 1} />
      {big && <text x={x + width / 2} y={y + height / 2 - 3} textAnchor="middle" fill="#fff" fontSize={13} fontWeight={700}>{name}</text>}
      {big && <text x={x + width / 2} y={y + height / 2 + 13} textAnchor="middle" fill="#fff" fontSize={11}>{neverMap?.[name] ? `≥${v}` : v}期</text>}
    </g>
  );
}


export function OmissionTabCard({ draws, pos, sel, stats, selected, onSelect, zodiacMap = {} }:
  { draws: Draw[]; pos: number; sel: Sel; stats: Stat[]; selected: string | null; onSelect: (label: string) => void; zodiacMap?: Record<string, string> }) {
  const [view, setView] = useState<'heat' | 'bars' | 'line'>('heat');
  const tipRef = useRef<HeatTipApi>(null);
  const isMobile = useIsMobile();
  const selectedStat = selected ? stats.find((s) => s.label === selected) : undefined;

  // 热力图：面积=当前遗漏期数（0 期不显示）
  const currentMap = useMemo(() => Object.fromEntries(stats.map((s) => [s.label, s.current])), [stats]);
  const neverMap = useMemo(() => Object.fromEntries(stats.map((s) => [s.label, s.neverInWindow])), [stats]);
  const heatColor = useMemo(() => Object.fromEntries(stats.map((s) => [s.label, omitColorOf(s.cat, s.current)])), [stats]);
  const heatData = useMemo(() => stats.filter((s) => s.current > 0)
    .sort((a, b) => b.current - a.current || a.label.localeCompare(b.label))
    .map((s) => ({ name: s.label, size: s.current })), [stats]);

  // 图例：分组时每个分类各有一组档位（绿 → 红）
  const legendRows = useMemo(() => {
    const cats = [...new Set(stats.map((s) => s.cat))];
    return cats.map((c) => ({
      cat: c,
      label: catDef(c).label,
      bands: omitBandLabels(c).map((l, i) => ({ l, color: OMIT_SCALES[c].colors[i] })),
    }));
  }, [stats]);

  // 柱状图：号码用竖向（49 个值），其余横向
  const vertical = sel === 'number';
  const barData = useMemo(() => {
    const base = stats.map((s) => ({ name: s.label, omit: s.current, cat: s.cat, s }));
    return vertical ? base : base.sort((a, b) => b.omit - a.omit);
  }, [stats, vertical]);

  // 折线：选中值的遗漏走势（按时间正序）
  const pred = useMemo(() => (selectedStat ? matcherOf(selectedStat, pos) : null), [selectedStat, pos]);
  const line = useMemo(() => (pred ? [...omissionByPred(draws, pred)].reverse() : []), [draws, pred]);

  const title = view === 'heat' ? '当前遗漏（热力图）'
    : view === 'bars' ? `当前遗漏（${vertical ? '竖向' : '横向'}柱状图）`
    : selectedStat ? `遗漏走势（折线图）：${selectedStat.label}` : '遗漏走势（折线图）';
  const sub = view === 'heat' ? '面积=当前遗漏期数（0 期不显示），颜色按各分类的漏期档位（绿→红）；hover 查看明细，点击格子联动左侧'
    : view === 'bars' ? '颜色按各分类的漏期档位（绿→红） · hover 查看明细，点击柱子联动左侧'
    : '遗漏为 0 即本期开出';

  return (
    <ChartCard title={title} sub={sub}
      style={{ height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
      <div className="subtab-bar" style={{ marginBottom: 8, borderBottom: '1px solid #e3e6ea' }}>
        <button className={`subtab-btn${view === 'heat' ? ' active' : ''}`} onClick={() => { tipRef.current?.hide(); setView('heat'); }}>热力图</button>
        <button className={`subtab-btn${view === 'bars' ? ' active' : ''}`} onClick={() => { tipRef.current?.hide(); setView('bars'); }}>柱状图</button>
        <button className={`subtab-btn${view === 'line' ? ' active' : ''}`} onClick={() => { tipRef.current?.hide(); setView('line'); }}>遗漏走势</button>
      </div>

      <div style={{ flex: 1, minHeight: 300, position: 'relative' }}>
        {view === 'heat' && (
          heatData.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <Treemap data={heatData} dataKey="size" aspectRatio={2} isAnimationActive={false}
                content={<OmitHeatCell colorMap={heatColor} currentMap={currentMap} neverMap={neverMap} onSelect={onSelect} selected={selected} tip={tipRef} />} />
            </ResponsiveContainer>
          ) : (
            <div style={emptyStyle}>所有取值当前遗漏都是 0 期</div>
          )
        )}

        {view === 'heat' && (
          <HeatHover ref={tipRef} stats={stats} sel={sel} zodiacMap={zodiacMap} kind="omit" />
        )}

        {view === 'bars' && (
          <ResponsiveContainer width="100%" height="100%">
            {vertical ? (
              <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="name" tick={{ ...AXIS, fontSize: 10 }} interval={isMobile ? 'preserveStartEnd' : 0} minTickGap={isMobile ? 26 : 6} />
                <YAxis tick={AXIS} allowDecimals={false} />
                <Tooltip content={<StatChartTip kind="omit" sel={sel} zodiacMap={zodiacMap} />} />
                <Bar dataKey="omit" cursor="pointer" onClick={(e: any) => onSelect(e.name)}>
                  {barData.map((d) => (
                    <Cell key={d.name} fill={omitColorOf(d.cat, d.omit)}
                      stroke={d.name === selected ? '#1a3a6b' : undefined} strokeWidth={d.name === selected ? 2 : 0} />
                  ))}
                </Bar>
              </BarChart>
            ) : (
              <BarChart data={barData} layout="vertical" margin={{ top: 4, right: 24, left: 4, bottom: 4 }}>
                <CartesianGrid horizontal={false} stroke={GRID} />
                <XAxis type="number" tick={AXIS} allowDecimals={false} />
                <YAxis type="category" dataKey="name" tick={AXIS} width={64} interval={0} />
                <Tooltip content={<StatChartTip kind="omit" sel={sel} zodiacMap={zodiacMap} />} />
                <Bar dataKey="omit" barSize={10} cursor="pointer" onClick={(e: any) => onSelect(e.name)}>
                  {barData.map((d) => (
                    <Cell key={d.name} fill={omitColorOf(d.cat, d.omit)}
                      stroke={d.name === selected ? '#1a3a6b' : undefined} strokeWidth={d.name === selected ? 2 : 0} />
                  ))}
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
        )}

        {view === 'line' && (
          selectedStat ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={line} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid stroke={GRID} />
                <XAxis dataKey="issue" tick={AXIS} minTickGap={24} />
                <YAxis tick={AXIS} allowDecimals={false} />
                <Tooltip formatter={(v) => [`${v} 期`, '遗漏']} labelFormatter={(l) => `期数 ${l}`} />
                <Line type="monotone" dataKey="omit" stroke="#1e88e5" strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : <div style={emptyStyle}>点击左侧表格、热力图或柱状图选择一个值，查看它的遗漏走势</div>
        )}
      </div>

      {view !== 'line' && (
        <div style={{ display: 'grid', gridTemplateColumns: legendRows.length > 1 ? '1fr 1fr' : '1fr', columnGap: 16, rowGap: 2, marginTop: 8 }}>
          {legendRows.map((row) => (
            <div key={row.cat} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11, color: '#666', lineHeight: '16px' }}>
              <b style={{ color: '#3b4656', fontWeight: 600 }}>{row.label}</b>
              {row.bands.map((b) => (
                <span key={b.l} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <span style={{ width: 10, height: 10, background: b.color, display: 'inline-block', borderRadius: 1 }} />{b.l}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
    </ChartCard>
  );
}

const emptyStyle: React.CSSProperties = { height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: '#888' };

// —— 次数柱状图（纵向）：分组时各分类的柱子按各自颜色 ——

export function CountBars({ stats, selected, onSelect, title }:
  { stats: Stat[]; selected: string | null; onSelect: (label: string) => void; title: string }) {
  const data = stats.map((s) => ({ name: s.label, count: s.count, cat: s.cat, raw: s.value }));
  return (
    <ChartCard title={title} sub="点击柱子联动左侧">
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="name" tick={AXIS} interval={0} />
          <YAxis tick={AXIS} allowDecimals={false} />
          <Tooltip formatter={(v) => [`${v} 次`, '出现']} />
          <Bar dataKey="count" onClick={(e: any) => onSelect(e.name)} cursor="pointer">
            {data.map((d, i) => (
              <Cell key={d.name} fill={d.name === selected ? '#1a3a6b' : colorFor(d.cat, d.raw, i)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

// —— 饼图：大小 / 单双 / 波色 占比（单分类）——
export function ShareDonut({ draws, pos, cat, title }: { draws: Draw[]; pos: number; cat: CatKey; title: string }) {
  const data = useMemo(() => {
    const s = statsFor(draws, pos, cat);
    return s.filter((x) => x.count > 0).map((x) => ({ name: x.value, value: x.count }));
  }, [draws, pos, cat]);
  return (
    <ChartCard title={title} sub={`${draws.length} 期占比`}>
      <ResponsiveContainer width="100%" height={240}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={48} outerRadius={84} paddingAngle={2}>
            {data.map((d, i) => <Cell key={d.name} fill={colorFor(cat, d.name, i)} />)}
          </Pie>
          <Tooltip formatter={(v, n) => [`${v} 次`, n]} />
          <Legend verticalAlign="bottom" height={28} />
        </PieChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

// —— 累计折线（单分类）——
export function CumulativeLines({ draws, pos, cat }: { draws: Draw[]; pos: number; cat: CatKey }) {
  const values = catDef(cat).values;
  const data = useMemo(() => cumulativeSeries(draws, pos, cat, values), [draws, pos, cat, values]);
  if (!isMulti(cat)) return null;
  return (
    <ChartCard title="累计次数（折线图）" sub="按时间正序，观察增长快慢">
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
          <CartesianGrid stroke={GRID} />
          <XAxis dataKey="issue" tick={AXIS} minTickGap={28} />
          <YAxis tick={AXIS} allowDecimals={false} />
          <Tooltip />
          <Legend verticalAlign="top" height={24} wrapperStyle={{ fontSize: 11 }} />
          {values.map((v, i) => (
            <Line key={v} type="monotone" dataKey={v} stroke={colorFor(cat, v, i)} strokeWidth={1.4} dot={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

// —— 滚动占比面积图（单分类）——
export function RollingArea({ draws, pos, cat, win = 30 }: { draws: Draw[]; pos: number; cat: CatKey; win?: number }) {
  const values = catDef(cat).values;
  const data = useMemo(() => rollingPctSeries(draws, pos, cat, values, win), [draws, pos, cat, values, win]);
  if (!isMulti(cat)) return null;
  return (
    <ChartCard title="滚动占比（面积图）" sub={`每期向前 ${win} 期内的占比，单位 %`}>
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
          <CartesianGrid stroke={GRID} />
          <XAxis dataKey="issue" tick={AXIS} minTickGap={28} />
          <YAxis tick={AXIS} unit="%" />
          <Tooltip />
          <Legend verticalAlign="top" height={24} wrapperStyle={{ fontSize: 11 }} />
          {values.map((v, i) => (
            <Area key={v} type="monotone" dataKey={v} stackId="1" stroke={colorFor(cat, v, i)} fill={colorFor(cat, v, i)} fillOpacity={0.55} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

// —— 号码走势（折线图）：特码数值随期数，点按波色着色 ——
export function TrendLine({ draws, pos }: { draws: Draw[]; pos: number }) {
  const data = useMemo(() => [...draws].reverse().map((d) => ({
    issue: d.issue_number, value: d.numbers[pos], color: d.colors[pos],
  })), [draws, pos]);
  const Dot = (p: any) => {
    const { cx, cy, payload } = p;
    if (cx == null) return null;
    return <circle cx={cx} cy={cy} r={3.2} fill={COLOR_HEX[payload.color] ?? '#999'} />;
  };
  return (
    <ChartCard title="号码走势（折线图）" sub="点的颜色为该号码波色">
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
          <CartesianGrid stroke={GRID} />
          <XAxis dataKey="issue" tick={AXIS} minTickGap={28} />
          <YAxis tick={AXIS} domain={[0, 49]} ticks={[0, 10, 20, 30, 40, 49]} />
          <Tooltip formatter={(v) => [String(v).padStart(2, '0'), '号码']} labelFormatter={(l) => `期数 ${l}`} />
          <Line type="monotone" dataKey="value" stroke="#9aa6e8" strokeWidth={1.2} dot={<Dot />} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

// —— 分布走势（面积图，单分类）：逐期 100% 堆叠；号码类不绘制 ——
export function TrendArea({ draws, pos, cat }: { draws: Draw[]; pos: number; cat: CatKey }) {
  const values = catDef(cat).values;
  const data = useMemo(() => rollingPctSeries(draws, pos, cat, values, 1), [draws, pos, cat, values]);
  if (!isMulti(cat)) return null;
  return (
    <ChartCard title="分布走势（面积图）" sub="当前分类在各期的分布，逐期 100% 堆叠">
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
          <CartesianGrid stroke={GRID} />
          <XAxis dataKey="issue" tick={AXIS} minTickGap={28} />
          <YAxis tick={AXIS} unit="%" domain={[0, 100]} />
          <Tooltip />
          <Legend verticalAlign="top" height={24} wrapperStyle={{ fontSize: 11 }} />
          {values.map((v, i) => (
            <Area key={v} type="monotone" dataKey={v} stackId="1" stroke={colorFor(cat, v, i)} fill={colorFor(cat, v, i)} fillOpacity={0.6} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

// 颜色规则：波色用固定色；号码用其固定波色；其它分类用色板
export function colorFor(cat: CatKey, value: string, i: number) {
  if (cat === 'color') return COLOR_HEX[value] ?? '#999';
  if (cat === 'number') return COLOR_HEX[numColor(Number(value))];
  if (cat === 'half') return COLOR_HEX[value.slice(0, 1)] ?? PALETTE[i % PALETTE.length];
  return PALETTE[i % PALETTE.length];
}

// —— 热力图（树图：面积=次数，颜色=相对同分类平均次数的偏离）+ 柱状图：卡片内两个 tab，默认热力图 ——
const HEAT_BANDS = [
  { label: '偏少 <-15%', color: '#2f6fb3', test: (d: number) => d < -15 },
  { label: '略少 -15%~-5%', color: '#8fb4e3', test: (d: number) => d >= -15 && d < -5 },
  { label: '均衡 ±5%', color: '#cfd8e3', test: (d: number) => d >= -5 && d <= 5 },
  { label: '略多 5%~15%', color: '#f0a07a', test: (d: number) => d > 5 && d <= 15 },
  { label: '偏多 >15%', color: '#e53935', test: (d: number) => d > 15 },
];
const bandColor = (dev: number) => (HEAT_BANDS.find((b) => b.test(dev)) ?? HEAT_BANDS[2]).color;

// 树图单元格：面积按次数；名称与次数写在较大的格子里
function HeatCell(p: any) {
  const { x, y, width, height, name, colorMap, onSelect, selected, tip } = p;
  if (!name || p.depth === 0 || !width || !height || width < 3 || height < 3) return null;
  const v = p.value ?? p.size;
  const fill = colorMap?.[name] ?? '#ccc';
  const big = width > 46 && height > 36;
  return (
    <g
      onClick={() => onSelect?.(name)}
      onMouseEnter={(e) => tip?.current?.show(name, e.clientX, e.clientY)}
      onMouseMove={(e) => tip?.current?.move(e.clientX, e.clientY)}
      onMouseLeave={() => tip?.current?.hide()}
      style={{ cursor: 'pointer' }}
    >
      <rect x={x} y={y} width={width} height={height} fill={fill} shapeRendering="crispEdges"
        stroke={name === selected ? '#1a3a6b' : '#fff'} strokeWidth={name === selected ? 3 : 1} />
      {big && <text x={x + width / 2} y={y + height / 2 - 3} textAnchor="middle" fill="#fff" fontSize={13} fontWeight={700}>{name}</text>}
      {big && <text x={x + width / 2} y={y + height / 2 + 13} textAnchor="middle" fill="#fff" fontSize={11}>{v}次</text>}
    </g>
  );
}

export function ShareHeatCard({ stats, sel, selected, onSelect, zodiacMap = {}, hideIssue = false, remarkOf }:
  { stats: Stat[]; sel: Sel; selected: string | null; onSelect: (label: string) => void; zodiacMap?: Record<string, string>;
    hideIssue?: boolean; remarkOf?: (label: string) => string | null }) {
  const [mode, setMode] = useState<'heat' | 'bar'>('heat');
  const tipRef = useRef<HeatTipApi>(null);
  const isMobile = useIsMobile();
  const label = selLabel(sel);
  // 偏离按“同一分类内”的平均次数计算，避免分类之间取值个数不同造成不公平
  const avgByCat = useMemo(() => {
    const m = new Map<CatKey, number>();
    catsOf(sel).forEach((c) => {
      const items = stats.filter((s) => s.cat === c);
      m.set(c, items.length ? items.reduce((a, s) => a + s.count, 0) / items.length : 0);
    });
    return m;
  }, [stats, sel]);
  const dev = (s: Stat) => { const a = avgByCat.get(s.cat) ?? 0; return a ? (s.count / a - 1) * 100 : 0; };
  const colorMap = useMemo(() => Object.fromEntries(stats.map((s) => [s.label, bandColor(dev(s))])), [stats, avgByCat]); // eslint-disable-line react-hooks/exhaustive-deps
  // 热力图按次数从大到小排序（次数相同按标签排序）
  const treeData = useMemo(() => stats.filter((s) => s.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((s) => ({ name: s.label, size: s.count })), [stats]);
  const barData = useMemo(() => stats.map((s) => ({ name: s.label, count: s.count, color: bandColor(dev(s)), s })), [stats, avgByCat]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ChartCard title={mode === 'heat' ? `${label}出现（热力图）` : `${label}出现（柱状图）`}
      sub={mode === 'heat' ? '面积=次数（从大到小），颜色=同分类内相对平均的偏离；hover 查看明细' : 'hover 查看明细 · 点击柱子联动左侧'}
      style={{ height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
      <div className="subtab-bar" style={{ marginBottom: 8, borderBottom: '1px solid #e3e6ea' }}>
        <button className={`subtab-btn${mode === 'heat' ? ' active' : ''}`} onClick={() => { tipRef.current?.hide(); setMode('heat'); }}>热力图</button>
        <button className={`subtab-btn${mode === 'bar' ? ' active' : ''}`} onClick={() => { tipRef.current?.hide(); setMode('bar'); }}>柱状图</button>
      </div>
      <div style={{ flex: 1, minHeight: 300, position: 'relative' }}>
        <ResponsiveContainer width="100%" height="100%">
          {mode === 'heat' ? (
            <Treemap data={treeData} dataKey="size" aspectRatio={4 / 3} isAnimationActive={false}
              content={<HeatCell colorMap={colorMap} onSelect={onSelect} selected={selected} tip={tipRef} />} />
          ) : (
            <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="name" tick={AXIS} interval={isMobile ? 'preserveStartEnd' : 0} minTickGap={isMobile ? 26 : 6} />
              <YAxis tick={AXIS} allowDecimals={false} />
              <Tooltip content={<StatChartTip kind="freq" sel={sel} zodiacMap={zodiacMap} hideIssue={hideIssue} remarkOf={remarkOf} />} />
              <Bar dataKey="count" onClick={(e: any) => onSelect(e.name)} cursor="pointer">
                {barData.map((d) => (
                  <Cell key={d.name} fill={d.name === selected ? '#1a3a6b' : d.color} />
                ))}
              </Bar>
            </BarChart>
          )}
        </ResponsiveContainer>
        {mode === 'heat' && (
          <HeatHover ref={tipRef} stats={stats} sel={sel} zodiacMap={zodiacMap} kind="freq" hideIssue={hideIssue} remarkOf={remarkOf} />
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
        {HEAT_BANDS.map((b) => (
          <span key={b.label} style={{ background: b.color, color: '#fff', fontSize: 11, padding: '3px 8px' }}>{b.label}</span>
        ))}
      </div>
    </ChartCard>
  );
}

export { valueOf, isGroup };
