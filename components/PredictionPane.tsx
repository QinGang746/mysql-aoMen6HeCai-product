'use client';
// 预测查看：左侧选日期 + 勾选平台，右侧内容由 showRight 控制。「开发中ing」页与「重点推荐 → 预测查看」tab 共用。
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Checkbox, CircularProgress, Table, TableBody, TableCell, TableHead, TableRow, Tooltip,
} from '@mui/material';
import { useApi } from '@/components/useApi';
import DayNav from '@/components/DayNav';
import PredictionRight, { typeOf, postOf } from '@/components/PredictionRight';
import { localToday } from '@/lib/dates';

type Nav = { minDate?: string | null; counts?: Record<string, number>; issueMap?: Record<string, string> };
type P = {
  id: number; type: string; platform: string; channel: string; post: string; sheet: string; issue: string;
  content: string; killed: string; kill: boolean;
  risk: string | null; remark: string | null; histHit: string | number | null; histMiss: string | number | null;
};
type Draw = any;
type Data = { date: string | null; issue: string | null; hasDraw: boolean; nav: Nav; platforms: P[]; recent: Draw[] };
type Seg = { span: number; text: string; bg?: string };

const ZODS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
const RISK: Record<string, { bg: string; fg: string }> = {
  低风险: { bg: '#e3f2e6', fg: '#2e7d32' },
  中风险: { bg: '#fdf0cf', fg: '#9a6a00' },
  高风险: { bg: '#fde0e0', fg: '#a1262b' },
};
// 平台备注 hover 的底色：优质=浅绿，劣质=浅红，其它/无关键词=浅灰
const TIP_TONE = {
  good: { bg: '#eaf6e6', fg: '#2e6b12', line: '#b7d9a8' },
  bad: { bg: '#fdecec', fg: '#b3261e', line: '#f0b8b8' },
  none: { bg: '#f3f6fa', fg: '#3b4656', line: '#d9e2ef' },
};
const tipTone = (remark: string | null | undefined) =>
  remark?.includes('优质平台') ? TIP_TONE.good
    : remark?.includes('劣质平台') ? TIP_TONE.bad
      : TIP_TONE.none;

const ZOD_TYPES = new Set(['4肖', '6肖', '7肖', '8肖', '9肖']); // 本页只分析 4/6/7/8/9 肖平台
export default function PredictionPane({ api, showRight }: { api: string; showRight: boolean }) {
  const today = localToday();
  // 首次进入不传日期：后端返回最近一个有预测内容的日期，再回填到日期按钮
  const [date, setDate] = useState('');
  const [openYm, setOpenYm] = useState<string | null>(today.slice(0, 7));
  const [navOpen, setNavOpen] = useState(false);
  const [leftPct, setLeftPct] = useState(25); // 左侧平台栏默认 25%，可拖动 20%~30%
  const dateWrapRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const { data, loading, error } = useApi<Data>(
    `${api}${date ? `?date=${encodeURIComponent(date)}` : ''}`,
  );
  // 只展示 4/6/7/8/9 肖平台：排除 杀4肖/杀2肖/大小/家野/波色
  const platforms = useMemo(
    () => (data?.platforms ?? []).filter((p) => !p.kill && ZOD_TYPES.has(p.type)),
    [data],
  );
  
  // 首次载入回填日期；切换日期/重新加载后默认全选当天有内容的平台
  useEffect(() => {
    if (data?.date && !date) {
      setDate(data.date);
      setOpenYm(data.date.slice(0, 7));
    }
    setSelected(new Set(platforms.map((p) => p.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const selectedRows = useMemo(() => platforms.filter((p) => selected.has(p.id)), [platforms, selected]);
  const allChecked = platforms.length > 0 && selectedRows.length === platforms.length;
  const someChecked = selectedRows.length > 0 && !allChecked;

  // 日期下拉：点外部自动收起；不占用平台列表高度
  useEffect(() => {
    if (!navOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!dateWrapRef.current?.contains(e.target as Node)) setNavOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [navOpen]);

  // 拖动左侧平台栏：按页面宽度百分比换算，限制 20%~30%
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = pageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const startX = e.clientX;
    const startPct = leftPct;
    const move = (ev: PointerEvent) => {
      const next = startPct + ((ev.clientX - startX) / rect.width) * 100;
      setLeftPct(Math.min(30, Math.max(20, Math.round(next * 10) / 10)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const toggle = (id: number) => setSelected((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(platforms.map((p) => p.id)));

  if (loading && !data) return <CircularProgress />;
  if (error) return <Alert severity="error">{error}</Alert>;

  const pickDate = (d: string) => {
    setDate(d);
    setOpenYm(d.slice(0, 7));
    setNavOpen(false);
  };

  return (
    <div
      className="pv-page"
      ref={pageRef}
      style={{ '--pv-left-pct': `${leftPct}%` } as React.CSSProperties}
    >
      {/* 左侧：时间 + 平台选择，可拖动调整宽度 */}
      <div className="pv-left">
        <div className="pv-left-head">
          <span className="pv-flabel">选择日期</span>
          <div className="pv-date-wrap" ref={dateWrapRef}>
            <button className="pv-date-btn" onClick={() => setNavOpen((v) => !v)} title="展开月-日选择">
              <b>{date || '暂无日期'}</b>
              {data?.issue && <span className="pv-date-iss">{data.issue}期</span>}
              <span className="pe-caret">{navOpen ? '▾' : '▸'}</span>
            </button>
            {navOpen && data?.nav && (
              <div className="pv-daynav">
                <DayNav data={data.nav} date={date} openYm={openYm} today={today} onPick={pickDate} onToggle={setOpenYm} onMonthPick={(d) => setOpenYm(d.slice(0, 7))} />
              </div>
            )}
          </div>
          <span className="pv-count">共 {platforms.length} 个有内容平台(只展示4/6/7/8/9肖平台)</span>
        </div>
        <div className="pv-list">
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  <Checkbox size="small" checked={allChecked} indeterminate={someChecked} onChange={toggleAll} />
                </TableCell>
                <TableCell>类型</TableCell>
                <TableCell>栏目/帖子</TableCell>
                <TableCell>风险等级</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {platforms.map((p) => {
                const tone = tipTone(p.remark);
                return (
                  <Tooltip
                    key={p.id}
                    title={p.remark ?? ''}
                    placement="right"
                    followCursor
                    slotProps={{
                      tooltip: {
                        sx: {
                          maxWidth: 420, fontSize: 12, lineHeight: 1.7, whiteSpace: 'pre-wrap',
                          bgcolor: tone.bg, color: tone.fg, border: `1px solid ${tone.line}`,
                          boxShadow: '0 6px 18px rgba(47,58,74,.16)', borderRadius: '8px', px: 1.2, py: 0.8,
                        },
                      },
                    }}
                  >
                    <TableRow hover>
                      <TableCell padding="checkbox">
                        <Checkbox size="small" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{typeOf(p)}</TableCell>
                      <TableCell className="pv-name"><span>{postOf(p)}</span></TableCell>
                      <TableCell>
                        {p.risk ? (
                          <span className="pv-risk" style={{ background: RISK[p.risk]?.bg ?? '#eef1f5', color: RISK[p.risk]?.fg ?? '#6b7788' }}>{p.risk}</span>
                        ) : <span className="pv-muted">—</span>}
                      </TableCell>
                    </TableRow>
                  </Tooltip>
                );
              })}
              {!platforms.length && (
                <TableRow><TableCell colSpan={4} className="pv-empty">该日期没有预测内容</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <div
        className="pv-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整左侧平台栏宽度"
        title="拖动调整宽度，双击恢复 25%"
        onPointerDown={startResize}
        onDoubleClick={() => setLeftPct(25)}
      />

      <div className="pv-right">
        {showRight ? (
          <PredictionRight platforms={selectedRows} recent={data?.recent ?? []} />
        ) : (
          // 右侧内容已移到「重点推荐 → 预测查看」，这里留空供后续二次开发
          <div className="pv-dev-empty">
            <div className="pv-dev-title">开发中 ing</div>
            <div className="pv-dev-sub">原「预测查看」右侧内容已移到「重点推荐 → 预测查看」；此处预留给后续二次开发。</div>
          </div>
        )}
      </div>
    </div>
  );
}
