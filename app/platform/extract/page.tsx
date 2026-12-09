'use client';
import { useState } from 'react';
import { Alert, CircularProgress, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useApi } from '@/components/useApi';
import { HEAD_COLORS, THICK as T } from '@/lib/platform';
import { localToday } from '@/lib/dates';
import DayNav from '@/components/DayNav';
import PlatformTypeTabs, { FOCUS_TAB, ALL_TAB } from '@/components/PlatformTypeTabs';
import PredictionHistoryDialog from '@/components/PredictionHistoryDialog';

const ZODS = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪'];
const ZOD_TYPES = new Set(['9肖', '8肖', '7肖', '6肖', '4肖', '2肖']); // 参与「共同生肖」统计的预测类型
const TYPE_TABS = ['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '波色', '大小', '单双', '家野'];

// 配色（取自参考图）
const BLUE = '#b4c7e7', YELLOW = '#ffd966', GREEN = '#c5e384', PINK = '#f4a7b0', ZBG = '#dcedc8', HALF_BG = '#e3f1d3';
const BOSE: Record<string, string> = { 红波: '#f4a7b0', 蓝波: '#8fc7f7', 绿波: '#b5e07a' };
const OK = { background: '#c1e87f', color: '#1f3d0a' }, BAD = { background: '#ffb8b8', color: '#c62828' };

const pad2 = (n: number) => String(n).padStart(2, '0');
const THIN = '1px solid #8f8f8f';

// 列：序号 类型 平台 网址 比例 命中 上期结果 是否上车 期数 预测生肖 | 12 生肖 | 备注 提醒 | 历史连中 历史连断 上月比例 上月命中
const HEAD: { t: string; bg: string; w: number }[] = [
  { t: '序号', bg: BLUE, w: 58 }, { t: '类型', bg: BLUE, w: 64 }, { t: '平台', bg: BLUE, w: 82 }, { t: '网址', bg: BLUE, w: 170 },
  { t: '比例', bg: BLUE, w: 64 }, { t: '命中', bg: BLUE, w: 80 },
  { t: '上期结果', bg: YELLOW, w: 66 }, { t: '是否上车', bg: YELLOW, w: 66 }, { t: '期数', bg: BLUE, w: 56 }, { t: '预测生肖', bg: GREEN, w: 150 },
  ...ZODS.map((z) => ({ t: z, bg: BLUE, w: 30 })),
  { t: '备注', bg: BLUE, w: 200 }, { t: '提醒', bg: BLUE, w: 66 },
  { t: '历史连中', bg: GREEN, w: 76 }, { t: '历史连断', bg: PINK, w: 76 }, { t: '上月比例', bg: YELLOW, w: 72 }, { t: '上月命中', bg: YELLOW, w: 86 },
  { t: '平台地址', bg: BLUE, w: 200 },
];
const BOUND = new Set([9, 21, 23, 28]); // 各块最后一列：右边框加粗
const edge = (start: number, span = 1, extra: React.CSSProperties = {}): React.CSSProperties => ({
  ...(start === 0 ? { borderLeft: T } : {}), ...(BOUND.has(start + span - 1) ? { borderRight: T } : {}), ...extra,
});

// 表格逻辑说明（悬停顶部 ℹ 图标显示）
const LOGIC = [
  ['比例 / 命中', '当月数据：从本月 1 日到所选日期前一天的命中 / 未命中统计。'],
  ['上个月比例 / 命中', '前 30 天窗口：例如所选日期是 11-10，则统计 10-10 到 11-09 的数据。'],
  ['上期结果', '前一期该栏目的结果：命中 / 未命中；前一期没有记录则显示「无数据」。'],
  ['是否上车', '前 7 期全部命中 = 开车中；最近连续未命中 = 1断、2断、3断……；其余情况 = 不统计。'],
  ['期数', '所选这一天的期数。'],
  ['共同生肖 / 占比', '统计所选日期各平台预测里，每个生肖被多少个平台选中；占比 = 个数 ÷ 参与统计的平台数。'],
];

const num = (s: string | null) => (s ? Number((s.match(/\d+/) ?? ['0'])[0]) : 0);

// 备注：形如「4月2断」的片段标红
function Remark({ text }: { text: string }) {
  return <>{text.split(/(\d+月\d+断(?:\*\d+)?)/).map((p, i) => (/^\d+月\d+断/.test(p) ? <span key={i} style={{ color: '#d32f2f' }}>{p}</span> : <span key={i}>{p}</span>))}</>;
}
const remarkBg = (s: string | null) => (s?.includes('劣质平台') ? PINK : s?.includes('优质平台') ? '#c1e87f' : undefined);

type Seg = { span: number; text: string; bg?: string };
const empties = (n: number): Seg[] => Array.from({ length: n }, () => ({ span: 1, text: '' }));
// 「共同生肖提取」12 格：按预测类型拼成 生肖 / 波色 / 家野 / 大小
function segments(r: any): Seg[] {
  const c: string = r.content ?? '';
  if (!c) return empties(12);
  if (r.type === '波色') {
    const want = c.split(/[、,，+]/).map((s) => s.trim());
    return ['红波', '蓝波', '绿波'].flatMap((k) => (want.includes(k) ? [{ span: 4, text: k, bg: BOSE[k] }] : empties(4)));
  }
  if (r.type === '家野') {
    return [
      ...(c.includes('家禽') ? [{ span: 6, text: '【家禽】牛-马-羊-鸡-狗-猪', bg: HALF_BG }] : empties(6)),
      ...(c.includes('野兽') ? [{ span: 6, text: '【野兽】鼠-虎-兔-龙-蛇-猴', bg: HALF_BG }] : empties(6)),
    ];
  }
  if (r.type === '大小') {
    return [...(c.includes('大') ? [{ span: 6, text: '【大】25-49', bg: HALF_BG }] : empties(6)), ...(c.includes('小') ? [{ span: 6, text: '【小】1-24', bg: HALF_BG }] : empties(6))];
  }
  return ZODS.map((z) => (c.includes(z) ? { span: 1, text: z, bg: ZBG } : { span: 1, text: '' }));
}
const shownContent = (r: any) => (r.content == null || r.content === '' ? '暂未更新' : r.type === '波色' ? r.content.split(/[、,，]/).join('+') : r.content);

export default function ZodiacExtractor() {
  const [date, setDate] = useState(localToday); // 默认选中当天
  const [openYm, setOpenYm] = useState<string | null>(() => localToday().slice(0, 7));
  const [typeFilter, setTypeFilter] = useState(FOCUS_TAB);
  const [hist, setHist] = useState<{ id: number; platform: string; channel: string } | null>(null);
  const today = localToday();
  const { data, loading, error } = useApi(
    `/api/platform/extract?date=${date}` +
    (typeFilter === FOCUS_TAB ? '&focus=1' : typeFilter === ALL_TAB ? '&all=1' : `&type=${encodeURIComponent(typeFilter)}`),
  );
  const go = (d: string) => { setDate(d); setOpenYm(d.slice(0, 7)); };
  const rows: any[] = data?.rows ?? [];
  const typeLabel = typeFilter === FOCUS_TAB ? '重点关注平台' : typeFilter === ALL_TAB ? '全部' : typeFilter;

  // 数据分析：本期预测里各生肖被多少个平台选中（分母 = 表中参与统计的平台数）
  const zodRows = rows.filter((r) => ZOD_TYPES.has(r.type));
  // 分母只算有预测内容的平台；空内容不参与生肖占比，避免百分比被稀释
  const zodCountRows = zodRows.filter((r) => r.content && r.content.trim());
  const counts = ZODS.map((z) => zodCountRows.filter((r) => r.content.includes(z)).length);
  const total = zodCountRows.length;
  const fmtPct = (n: number) => (total ? `${Number(((n / total) * 100).toFixed(1))}%` : '');
  const is9 = typeFilter === '9肖';
  const deadN = rows.filter((r) => r.prevRes === '未命中').length;
  const footRows = is9 ? 3 : 2;

  return (
    <div className="ref-card pe-card">
      <div className="sticky-bar pf-compact pe-sticky">
        <div className="subtab-bar" style={{ alignItems: 'center', borderBottom: 'none' }}>
          <PlatformTypeTabs value={typeFilter} onChange={setTypeFilter} types={TYPE_TABS} focusCount={data?.focusCount} />
          <span style={{ flex: 1 }} />
          <Tooltip arrow placement="bottom-end" slotProps={{ tooltip: { sx: { maxWidth: 460, p: 1.5, bgcolor: '#2f3a4a', fontSize: 12.5, lineHeight: 1.7 } } }}
            title={<div>{LOGIC.map(([k, v]) => <div key={k} style={{ marginBottom: 4 }}><b style={{ color: '#ffd966' }}>{k}：</b>{v}</div>)}</div>}>
            <span className="ex-info" aria-label="表格逻辑说明"><InfoOutlined sx={{ fontSize: 18 }} /><em>逻辑说明</em></span>
          </Tooltip>
        </div>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {loading && !data && <CircularProgress />}
      {data && (
        <div className="side-layout">
          <DayNav data={data} date={date} openYm={openYm} today={today} onPick={go} onToggle={setOpenYm} />
          <div className="side-body pe-body" style={{ opacity: loading ? 0.5 : 1, transition: 'opacity .15s' }}>
            {rows.length === 0 && !loading && <Alert severity="info">{date}（{typeLabel}）没有预测记录，换一天或换个分类看看</Alert>}
      {rows.length > 0 && (
        <>
          <div className="pf-scroll pe-scroll">
            <table className="pf-tb pf-grid" style={{ minWidth: HEAD.reduce((a, h) => a + h.w, 0), tableLayout: 'fixed' }}>
              <colgroup>{HEAD.map((h, i) => <col key={i} style={{ width: h.w }} />)}</colgroup>
              <thead>
                <tr>
                  <th colSpan={10} style={{ top: 0, height: 24, background: BLUE, borderTop: T, ...edge(0, 10), fontSize: 14 }}>{Number(date.slice(5, 7))}月{Number(date.slice(8))}日：预测内容（{typeLabel}）</th>
                  <th colSpan={12} style={{ top: 0, height: 24, background: BLUE, borderTop: T, ...edge(10, 12), fontSize: 14 }}>共同生肖提取</th>
                  <th colSpan={2} style={{ top: 0, height: 24, background: BLUE, borderTop: T, ...edge(22, 2), fontSize: 14 }}>其它介绍</th>
                  <th colSpan={5} style={{ top: 0, height: 24, background: BLUE, borderTop: T, ...edge(24, 5), fontSize: 14 }}>历史记录（记录：3断或7连起步） / 平台地址</th>
                </tr>
                <tr>
                  {HEAD.map((h, i) => (
                    <th key={i} style={{ top: 24, height: 30, background: h.bg, borderBottom: T, whiteSpace: 'nowrap', lineHeight: 1.1, padding: '0 3px', fontSize: 12.5, ...edge(i) }}>{h.t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const rowBg = HEAD_COLORS[i % HEAD_COLORS.length];
                  const nn = pad2(r.idx);
                  const url = data.multiType ? `【${r.group}.${nn}】${r.name}` : `【${nn}】${r.name}`;
                  const rate = r.cur.rate;
                  const segs = segments(r);
                  let col = 10;
                  return (
                    <tr key={r.id} style={{ height: 24 }}>
                      <td style={edge(0)}>{i + 1}</td>
                      <td style={edge(1)}>{r.label}</td>
                      <td style={edge(2, 1)}>{r.id ? <button type="button" className="ins-link" style={{ fontSize: 12.5, padding: 0 }} onClick={() => setHist({ id: r.id, platform: r.platform, channel: r.name })}>{r.platform}</button> : r.platform}</td>
                      <td style={edge(3, 1, { background: rowBg, textAlign: 'left', whiteSpace: 'nowrap' })}>{url}</td>
                      <td style={edge(4, 1, rate === 100 ? { color: '#e02020', fontWeight: 700 } : {})}>{rate == null ? '' : `${rate}%`}</td>
                      <td style={edge(5)}>{r.cur.hit + r.cur.miss ? `中${pad2(r.cur.hit)}-死${pad2(r.cur.miss)}` : ''}</td>
                      <td style={edge(6, 1, r.prevRes === '命中' ? OK : r.prevRes === '未命中' ? BAD : {})}>{r.prevRes ?? ''}</td>
                      <td style={edge(7, 1, r.ride === '开车中' ? OK : /断$/.test(r.ride ?? '') ? BAD : {})}>{r.ride ? (r.ride === '开车中' ? '开车中' : r.ride) : ''}</td>
                      <td style={edge(8)}>{r.issue ? `${r.issue}期` : ''}</td>
                      <td style={edge(9, 1, { color: r.content ? undefined : '#444', whiteSpace: 'nowrap', letterSpacing: r.content ? 0.5 : 0 })}>{shownContent(r)}</td>
                      {segs.map((s, k) => {
                        const start = col; col += s.span;
                        return <td key={k} colSpan={s.span} style={edge(start, s.span, { background: s.bg, padding: 0, whiteSpace: 'nowrap', fontSize: 12.5 })}>{s.text}</td>;
                      })}
                      <td style={edge(22, 1, { textAlign: 'left', whiteSpace: 'nowrap', background: remarkBg(r.remark) })}>{r.remark ? <Remark text={r.remark} /> : ''}</td>
                      <td style={edge(23)}>{r.reminder ?? ''}</td>
                      <td style={edge(24, 1, num(r.histHit) >= 20 ? { color: '#d32f2f' } : {})}>{r.histHit ?? ''}</td>
                      <td style={edge(25, 1, num(r.histMiss) >= 4 ? { color: '#d32f2f' } : {})}>{r.histMiss ?? ''}</td>
                      <td style={edge(26)}>{r.last.rate == null ? '' : `${r.last.rate}%`}</td>
                      <td style={edge(27)}>{r.last.hit + r.last.miss ? `中${pad2(r.last.hit)}-死${pad2(r.last.miss)}` : ''}</td>
                      <td style={edge(28, 1, { textAlign: 'left', whiteSpace: 'nowrap', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' })} title={r.webUrl ?? ''}>
                        {(r.webUrl ?? '').startsWith('http') ? <a href={r.webUrl} target="_blank" rel="noreferrer" style={{ color: '#2f5fa8', fontSize: 11.5 }}>{r.webUrl}</a> : <span style={{ color: '#6b7788', fontSize: 11.5 }}>{r.webUrl ?? ''}</span>}
                      </td>
                    </tr>
                  );
                })}
                {/* 空行 */}
                <tr style={{ height: 10 }}>
                  <td colSpan={10} style={edge(0, 10)} /><td colSpan={12} style={edge(10, 12)} /><td colSpan={2} style={edge(22, 2)} /><td colSpan={5} style={edge(24, 5)} />
                </tr>
                {/* 数据分析 */}
                <tr style={{ height: 24 }}>
                  <td colSpan={4} rowSpan={footRows} style={edge(0, 4, { background: BLUE, fontWeight: 700, fontSize: 14, borderBottom: T })}>数据分析</td>
                  <td style={edge(4, 1, { background: BLUE, fontWeight: 700 })}>本期</td>
                  <td style={edge(5, 1, { background: GREEN })}>{data.issue ? `${data.issue}期` : ''}</td>
                  <td colSpan={2} rowSpan={2} style={edge(6, 2, { background: BLUE })} />
                  <td colSpan={2} style={edge(8, 2, { background: BLUE, fontWeight: 700 })}>统计平台重肖</td>
                  {counts.map((n, k) => <td key={k} style={edge(10 + k)}>{n}</td>)}
                  <td colSpan={2} style={edge(22, 2)} /><td colSpan={5} style={edge(24, 5)} />
                </tr>
                <tr style={{ height: 24 }}>
                  <td style={edge(4, 1, { background: BLUE, fontWeight: 700 })}>上期</td>
                  <td style={edge(5, 1, { background: YELLOW })}>{data.prevIssue ? `${data.prevIssue}期` : ''}</td>
                  <td colSpan={2} style={edge(8, 2, { background: BLUE, fontWeight: 700 })}>统计占比</td>
                  {counts.map((n, k) => <td key={k} style={edge(10 + k)}>{fmtPct(n)}</td>)}
                  <td colSpan={2} style={edge(22, 2)} /><td colSpan={5} style={edge(24, 5)} />
                </tr>
                {is9 && (
                  <tr style={{ height: 24 }}>
                    <td colSpan={6} style={edge(4, 6, { background: BLUE, fontWeight: 700, borderBottom: T })}>
                      是否在“平台未命中”范围内（<span style={{ color: '#d32f2f' }}>平均每天死0-3个平台</span>）
                    </td>
                    <td colSpan={12} style={edge(10, 12, { textAlign: 'left', padding: '0 10px', borderBottom: T, color: deadN <= 3 ? '#2e7d32' : '#d32f2f', fontWeight: 600 })}>
                      上期 {deadN} 个平台未命中，{deadN <= 3 ? '在' : '不在'}范围内
                    </td>
                    <td colSpan={2} style={edge(22, 2, { borderBottom: T })} /><td colSpan={5} style={edge(24, 5, { borderBottom: T })} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="pf-hint" style={{ margin: '8px 0 0' }}>
            口径说明见右上角「逻辑说明」图标。“杀4肖 / 杀2肖”的预测生肖列显示的是被杀的生肖。以上为历史统计，不代表未来结果。
          </div>
        </>
      )}
          </div>
        </div>
      )}
      <PredictionHistoryDialog open={!!hist} onClose={() => setHist(null)} platformId={hist?.id ?? null} platformName={hist?.platform} channelName={hist?.channel} />
    </div>
  );
}
