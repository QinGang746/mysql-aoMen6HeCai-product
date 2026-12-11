'use client';
import { useState, useEffect } from 'react';
import { Alert, Button, CircularProgress, Snackbar } from '@mui/material';
import Autorenew from '@mui/icons-material/Autorenew';
import LibraryAddCheckOutlined from '@mui/icons-material/LibraryAddCheckOutlined';
import { useApi } from '@/components/useApi';
import { HEAD_COLORS } from '@/lib/platform';
import PlatformTypeTabs, { FOCUS_TAB, ALL_TAB } from '@/components/PlatformTypeTabs';
import { isPlaceholderContent } from '@/lib/predictionValidate';
import { useConfirm } from '@/components/ConfirmProvider';

const TYPE_TABS = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '波色', '大小', '单双', '家野'];

const BOSE_BG: Record<string, string> = { 红波: '#F4A6A6', 蓝波: '#7FB5F0', 绿波: '#B5D96B' };
const BOSE_TXT: Record<string, string> = { 红波: '#c62828', 蓝波: '#1565c0', 绿波: '#33691e' };
// 左侧固定列宽（用于计算 sticky left）：序号/时间/期数 | 生肖/波色/大小/单双 | 中/死
// 每列强制 border-box + 固定宽度，保证 left 偏移与真实位置一致，横向滚动不错位
const W = [40, 86, 56, 44, 48, 40, 40, 38, 38];
const LEFT = W.map((_, i) => W.slice(0, i).reduce((a, b) => a + b, 0));
const SUM3 = W[0] + W[1] + W[2];
const SUM6 = W.slice(3).reduce((a, b) => a + b, 0);
// 表头三行高度：第1行(月份/开奖/平台名) 第2行(平台网址) 第3行(列名)
const R1 = 30, R2 = 26, R3 = 30;
const T = '2px solid #3a3a3a'; // 区块外边框（加粗）；区块内部边框沿用 css 里的 1px 细线
const THIN = '1px solid #9a9a9a'; // 表头灰底上的细分隔线（颜色需比底色深，否则看不见）
const RIGHT_EDGE = new Set([2, 6, 8]); // 左侧三个区块的右边界：序号/时间/期数 | 开奖四列 | 中/死
const pad2 = (n: number) => String(n).padStart(2, '0');

// 其它预测里的 4肖/2肖 实际是"杀"某几肖，展示名加"杀"前缀
const typeLabel = (sheet: string, t: string) => (sheet === '其它预测' && (t === '4肖' || t === '2肖') ? `杀${t}` : t);
const unitOf = (label: string) => label.replace(/[^\d肖杀]/g, '') || label;

// 把同一分类下各预测类型的栏目按顺序接成一张宽表（类型顺序由接口给出）
function Block({ blocks, sheet, rows, days, month, pinned }: { blocks: any[]; sheet: string; rows: any[]; days: number; month: string; pinned: boolean }) {
  // 固定左侧列：关闭时去掉 sticky 类和 left，左侧「日期 / 开奖」随表格一起横向滚动（表头仍纵向吸顶）
  const slc = pinned ? 'sl' : undefined;
  const leftOf = (i: number) => (pinned ? LEFT[i] : undefined);
  const cols = blocks.flatMap((b) => b.channels.map((c: any, gi: number) => ({ ...c, block: b, gi, label: typeLabel(c.sheet ?? sheet, b.type) })));
  // 平台命中率「中/死」只统计第一个类型（如 9肖 / 7肖），与原表口径一致
  const primary = blocks[0];
  // 逐日构造行（含无开奖的空日期）
  const byDate = new Map<string, any[]>();
  rows.forEach((r) => byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]));
  const lines: { day: number; draw: any | null }[] = [];
  for (let d = 1; d <= days; d++) {
    const ds = `${month}-${pad2(d)}`;
    const list = byDate.get(ds);
    if (list?.length) list.forEach((r) => lines.push({ day: d, draw: r }));
    else lines.push({ day: d, draw: null });
  }
  const sl = (i: number, extra: React.CSSProperties = {}): React.CSSProperties => ({
    left: leftOf(i), minWidth: W[i], width: W[i], maxWidth: W[i], boxSizing: 'border-box', padding: 0, overflow: 'hidden',
    ...(i === 0 ? { borderLeft: T } : {}), ...(RIGHT_EDGE.has(i) ? { borderRight: T } : {}), ...extra,
  });
  const GRAY = '#d9d9d9';
  const lastIdx = lines.length - 1;

  return (
    <div>
      <div className="pf-scroll">
        <table className="pf-tb pf-grid">
          <thead>
            <tr>
              <th className={slc} colSpan={3} rowSpan={2} style={{ left: leftOf(0), top: 0, minWidth: SUM3, background: GRAY, fontSize: 15, boxSizing: 'border-box', padding: 0, borderTop: T, borderLeft: T, borderRight: T, borderBottom: THIN }}>{Number(month.slice(5))}月（共{days}天）</th>
              <th className={slc} colSpan={6} rowSpan={2} style={{ left: leftOf(3), top: 0, minWidth: SUM6, background: GRAY, fontSize: 15, boxSizing: 'border-box', padding: 0, borderTop: T, borderRight: T, borderBottom: THIN }}>开奖</th>
              {cols.map((c, i) => (
                <th key={i} colSpan={3} style={{ top: 0, height: R1, background: GRAY, color: '#222', textAlign: 'left', padding: '0 10px', borderTop: T, borderRight: T, borderBottom: THIN }}>
                  【{pad2(c.gi + 1)}】{c.platform}{c.channel ? `->${c.channel}` : ''}
                </th>
              ))}
            </tr>
            <tr>
              {cols.map((c, i) => (
                <th key={i} colSpan={3} style={{ top: R1, height: R2, background: GRAY, textAlign: 'left', padding: '0 10px', fontWeight: 400, borderRight: T, borderBottom: THIN }}>
                  <a
                    className="pf-url"
                    href={c.web ?? c.urlTarget ?? c.url}
                    target="_blank"
                    rel="noreferrer"
                    title={`${c.remark ? `（${c.remark}）` : ''}${c.web ?? c.url ?? ''}`}
                    onClick={(e) => {
                      if (!c.web && !c.urlTarget && !(c.url ?? '').startsWith('http')) e.preventDefault();
                    }}
                  >
                    {c.remark ? `（${c.remark}）` : ''}{c.web ?? c.url ?? ''}
                  </a>
                </th>
              ))}
            </tr>
            <tr>
              {['序号', '时间', '期数', '生肖', '波色', '大小', '单双', '中', '死'].map((t, i) => (
                <th key={t} className={slc} style={sl(i, {
                  top: R1 + R2, height: R3, borderBottom: T,
                  background: i < 3 ? '#bfe38a' : i < 7 ? '#b6a5f0' : i === 7 ? '#d2ee9a' : '#ffc4cc',
                  color: '#222',
                })}>{t}</th>
              ))}
              {cols.map((c, i) => {
                const bg = HEAD_COLORS[c.gi % HEAD_COLORS.length];
                const unit = unitOf(c.label);
                const hs = { top: R1 + R2, height: R3, background: bg, borderBottom: T } as const;
                return [
                  <th key={`a${i}`} style={hs}>预测{unit}</th>,
                  <th key={`b${i}`} style={hs}>{unit}结果</th>,
                  <th key={`c${i}`} style={{ ...hs, borderRight: T }}>被杀生肖</th>,
                ];
              })}
            </tr>
          </thead>
          <tbody>
            {lines.map(({ day, draw }, li) => {
              let hit = 0, die = 0;
              if (draw) primary.channels.forEach((_: any, gi: number) => {
                const c = primary.cells[`${draw.key}|${gi}`];
                if (!c || isPlaceholderContent(c[0])) return; // 占位值不计中/死
                if (c?.[2] === '命中') hit++; else if (c?.[2] === '未命中') die++;
              });
              const bad = die >= 4;
              const bot: React.CSSProperties = li === lastIdx ? { borderBottom: T } : {};
              return (
                <tr key={li}>
                  <td className={slc}style={sl(0, bot)}>{day}</td>
                  <td className={slc}style={sl(1, bot)}>{month.replace('-', '/')}/{pad2(day)}</td>
                  <td className={slc}style={sl(2, bot)}>{draw ? `${draw.issue}期` : ''}</td>
                  <td className={slc}style={sl(3, bot)}>{draw?.tx ?? ''}</td>
                  <td className={slc}style={sl(4, { ...bot, ...(draw ? { background: BOSE_BG[draw.bose], color: BOSE_TXT[draw.bose] } : {}) })}>{draw?.tema != null ? pad2(draw.tema) : ''}</td>
                  <td className={slc}style={sl(5, { ...bot, ...(draw?.dx === '大' ? { color: '#e02020', fontWeight: 700 } : {}) })}>{draw?.dx ?? ''}</td>
                  <td className={slc}style={sl(6, { ...bot, ...(draw?.ds === '单' ? { color: '#1f4fd8', fontWeight: 700 } : {}) })}>{draw?.ds ?? ''}</td>
                  <td className={slc}style={sl(7, { ...bot, ...(bad ? { background: '#fde0e0', color: '#d32f2f' } : {}) })}>{draw && (hit + die) ? pad2(hit) : ''}</td>
                  <td className={slc}style={sl(8, { ...bot, ...(bad ? { background: '#fde0e0', color: '#d32f2f' } : {}) })}>{draw && (hit + die) ? pad2(die) : ''}</td>
                  {cols.map((col, i) => {
                    const c = draw ? col.block.cells[`${draw.key}|${col.gi}`] : null;
                    if (!c) return [<td key={`a${i}`} style={bot} />, <td key={`b${i}`} style={bot} />, <td key={`c${i}`} style={{ ...bot, borderRight: T }} />];
                    const skip = isPlaceholderContent(c[0]);
                    const predCls = skip ? 'pending' : c[2] === '未命中' ? 'miss' : c[2] === '待开奖' ? 'pending' : '';
                    const resCls = skip ? 'pending' : c[2] === '命中' ? 'hit' : c[2] === '未命中' ? 'dead' : c[2] === '待开奖' ? 'pending' : '';
                    return [
                      <td key={`a${i}`} className={`pred ${predCls}`} style={bot}>{c[0]}</td>,
                      <td key={`b${i}`} className={`res ${resCls}`} style={bot}>{skip ? '不计' : c[2]}</td>,
                      <td key={`c${i}`} className="killed" style={{ ...bot, borderRight: T }}>{c[1] ?? ''}</td>,
                    ];
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function PlatformMonthly() {
  const confirm = useConfirm();
  const [typeFilter, setTypeFilter] = useState(FOCUS_TAB);
  const [month, setMonth] = useState('');
  const [tick, setTick] = useState(0);
  const [updating, setUpdating] = useState(false);
  const [filling, setFilling] = useState(false);
  const [msg, setMsg] = useState('');
  // 是否固定左侧「日期 / 开奖」列，默认固定；记住选择（挂载后再读，避免服务端渲染不一致）
  const [pinned, setPinned] = useState(true);
  useEffect(() => {
    try {
      const saved = localStorage.getItem('pf-pin-left');
      // 手机/窄屏默认不固定，避免 430px 固定列把可视区占满；桌面沿用上次选择
      const narrow = window.matchMedia('(max-width: 900px)').matches;
      setPinned(narrow ? false : saved !== '0');
    } catch { /* ignore */ }
  }, []);
  const togglePin = () => setPinned((p) => {
    const n = !p;
    try { localStorage.setItem('pf-pin-left', n ? '1' : '0'); } catch { /* ignore */ }
    return n;
  });
  const qs = new URLSearchParams();
  if (typeFilter === FOCUS_TAB) qs.set('focus', '1');
  else if (typeFilter === ALL_TAB) qs.set('all', '1');
  else qs.set('type', typeFilter);
  if (month) qs.set('month', month);
  if (tick) qs.set('_', String(tick));
  const { data, loading, error } = useApi(`/api/platform/monthly?${qs}`);

  const updateResults = async () => {
    const m = data?.month;
    if (!m || updating) return;
    if (!await confirm(`按开奖数据重算 ${m} 的预测结果（含待开奖 → 命中/未命中）？`)) return;
    setUpdating(true);
    try {
      const r = await fetch('/api/predictions/recalc', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ month: m }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setMsg(d.error || '更新失败'); return; }
      setMsg(`已更新 ${d.changed} 条结果${d.settled ? `（其中待开奖结算 ${d.settled} 条）` : ''}`);
      setTick((t) => t + 1);
    } catch (e) {
      setMsg(String(e));
    } finally {
      setUpdating(false);
    }
  };

  const fillDefaults = async () => {
    const m = data?.month;
    if (!m || filling) return;
    const scope = typeFilter === FOCUS_TAB ? '重点关注平台' : typeFilter === ALL_TAB ? '全部平台' : `${typeFilter}类型平台`;
    const tip = '当月只补到前天（不含昨天、今天），历史月份补完整月；仅补已有开奖的日期，已有的预测不会覆盖。';
    if (!await confirm(`给 ${m} 尚未录入预测的${scope}补默认值「不确定」？\n${tip}\n补完后可点「更新结果」结算。`)) return;
    setFilling(true);
    try {
      const body: any = { month: m };
      if (typeFilter === FOCUS_TAB) body.focus = true;
      else if (typeFilter !== ALL_TAB) body.type = typeFilter;
      const r = await fetch('/api/platform/monthly/fill-default', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) { setMsg(d.error || '补默认值失败'); return; }
      setMsg(d.inserted
        ? `已补 ${d.inserted} 条（${d.from} ~ ${d.to}，${d.days} 个开奖日），可点「更新结果」结算`
        : `没有需要补的记录（${d.from}${d.to ? ` ~ ${d.to}` : ''}）`);
      setTick((t) => t + 1);
    } catch (e) {
      setMsg(String(e));
    } finally {
      setFilling(false);
    }
  };

  return (
    <div className="ref-card">
      <div className="sticky-bar">
        <div className="subtab-bar sheet-tabs" style={{ borderBottom: 'none' }}>
          <PlatformTypeTabs
            value={typeFilter}
            onChange={(v) => { setTypeFilter(v); setMonth(''); }}
            types={TYPE_TABS}
            focusCount={data?.focusCount}
          />
        </div>
        <div className="year-btns" style={{ marginBottom: 10 }}>
          <button className={`pin-btn${pinned ? ' on' : ''}`} onClick={togglePin} title="开启后，横向滚动时左侧「日期 / 开奖」列保持固定">
            {pinned ? '✓ 固定日期/开奖' : '固定日期/开奖'}
          </button>
          <span className="pin-sep" />
          {(data?.months ?? []).map((m: string) => (
            <button key={m} className={`year-btn${data.month === m ? ' active' : ''}`} onClick={() => setMonth(m)}>{m}</button>
          ))}
          <Button size="small" variant="outlined" startIcon={filling ? <CircularProgress size={14} /> : <LibraryAddCheckOutlined />}
            disabled={filling || updating || loading || !data?.month} onClick={fillDefaults}
            sx={{ ml: 1, height: 28, fontSize: 12.5, textTransform: 'none' }}>补默认值</Button>
          <Button size="small" variant="outlined" startIcon={updating ? <CircularProgress size={14} /> : <Autorenew />}
            disabled={updating || filling || loading || !data?.month} onClick={updateResults}
            sx={{ ml: 1, height: 28, fontSize: 12.5, textTransform: 'none' }}>更新结果</Button>
        </div>
      </div>
      <div className="pf-hint mobile-only" style={{ margin: '8px 0 4px' }}>
        手机上可左右滑动表格查看各平台；{pinned ? '日期和开奖列已固定。' : '当前未固定日期/开奖列，可用上方按钮开启。'}
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {loading && <CircularProgress />}
      {data && !loading && !data.blocks.length && <Alert severity="info">该分类/月份暂无数据</Alert>}
      {data && !loading && data.blocks.length > 0 && (
        <Block blocks={data.blocks} sheet={data.sheet} rows={data.rows} days={data.days} month={data.month} pinned={pinned} />
      )}
      <Snackbar open={!!msg} autoHideDuration={2800} onClose={() => setMsg('')} message={msg} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </div>
  );
}
