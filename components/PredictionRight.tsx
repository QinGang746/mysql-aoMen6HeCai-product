'use client';
// 「预测查看」右侧四块（提取器 / 热力图 / 12肖排行榜 / 近10期开奖）。
// 原在 /platform/view 页面右侧，现整体移入「重点推荐 → 预测查看」tab；这里是唯一一份实现。
import { useMemo } from 'react';
import { DrawBalls } from '@/components/NumberBall';
import { ZodFreqBars } from '@/components/Dash';
import { ShareHeatCard } from '@/components/analysis/charts/Charts';
import { HEAD_COLORS, THICK as T } from '@/lib/platform';
import type { Stat } from '@/lib/analysis/categories';

export type PvPlatform = {
  id: number; type: string; platform: string; channel: string; post: string; sheet: string; issue: string;
  content: string; killed: string; kill: boolean;
  risk: string | null; remark: string | null; histHit: string | number | null; histMiss: string | number | null;
};
type P = PvPlatform;
type Seg = { span: number; text: string; bg?: string };
export const ZODS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');

// 与「生肖提取器」页保持一致的格子配色
const ZBG = '#dcedc8', HALF_BG = '#e3f1d3';
const BOSE: Record<string, string> = { 红波: '#f4a7b0', 蓝波: '#8fc7f7', 绿波: '#b5e07a' };

export const typeOf = (p: P) => (p.kill ? `杀${p.type}` : p.type);
const contentOf = (p: P) => (p.kill ? (p.killed || p.content) : p.content) || '';
export const postOf = (p: P) => p.post || p.channel || p.platform;
const num = (s: string | number | null) => (s ? Number((String(s).match(/\d+/) ?? ['0'])[0]) : 0);

// 提取器表格的区块粗边框：0=栏目/帖子，1=预测生肖，2~13=12生肖，14/15=历史连中/连断
const BLOCK_START = new Set([0, 2, 14]);
const BLOCK_END = new Set([1, 13, 15]);
const exEdge = (i: number, span = 1): React.CSSProperties => ({
  ...(BLOCK_START.has(i) ? { borderLeft: T } : {}),
  ...(BLOCK_END.has(i + span - 1) ? { borderRight: T } : {}),
});

const empties = (n: number): Seg[] => Array.from({ length: n }, () => ({ span: 1, text: '' }));
// 「共同生肖提取」12 格：生肖 / 波色 / 家野 / 大小，与生肖提取器一致
function segsOf(p: P): Seg[] {
  const c = contentOf(p);
  if (!c) return empties(12);
  if (p.type === '波色') {
    const want = c.split(/[、,，+]/).map((s) => s.trim());
    return ['红波', '蓝波', '绿波'].flatMap((k) => (want.includes(k) ? [{ span: 4, text: k, bg: BOSE[k] }] : empties(4)));
  }
  if (p.type === '家野') {
    return [
      ...(c.includes('家禽') ? [{ span: 6, text: '【家禽】牛-马-羊-鸡-狗-猪', bg: HALF_BG }] : empties(6)),
      ...(c.includes('野兽') ? [{ span: 6, text: '【野兽】鼠-虎-兔-龙-蛇-猴', bg: HALF_BG }] : empties(6)),
    ];
  }
  if (p.type === '大小') {
    return [
      ...(c.includes('大') ? [{ span: 6, text: '【大】25-49', bg: HALF_BG }] : empties(6)),
      ...(c.includes('小') ? [{ span: 6, text: '【小】1-24', bg: HALF_BG }] : empties(6)),
    ];
  }
  return ZODS.map((z) => (c.includes(z) ? { span: 1, text: z, bg: ZBG } : { span: 1, text: '' }));
}


export default function PredictionRight({ platforms, recent }: { platforms: P[]; recent: any[] }) {
  // 只展示 4/6/7/8/9 肖平台：排除 杀4肖/杀2肖/大小/家野/波色
  const selectedRows = useMemo(() => platforms.filter((p) => !p.kill), [platforms]);

  const zStats = useMemo(() => ZODS.map((z) => {
    const n = selectedRows.filter((p) => contentOf(p).includes(z)).length;
    return { z, n, p: selectedRows.length ? n / selectedRows.length : 0 };
  }), [selectedRows]);
  const heatStats: Stat[] = useMemo(() => zStats.map((x) => ({
    cat: 'zodiac', value: x.z, label: x.z, count: x.n, pct: x.p,
    lastIssue: null, lastDate: null, current: 0, neverInWindow: false, maxOmit: 0,
  })), [zStats]);
  const rankRows = useMemo(
    () => [...zStats].sort((a, b) => b.n - a.n || a.z.localeCompare(b.z, 'zh')).map((x) => ({ k: x.z, n: x.n, p: x.p })),
    [zStats],
  );

  return (
    <div className="pv-right pv-embed">
        <div className="pv-grid">
          {/* 3 提取器：参考生肖提取器的表格样式（区块表头 + 12 生肖格 + 历史记录） */}
          <div className="pv-card pv-extractor">
            <div className="pv-card-h">提取器</div>
            <div className="pv-card-b pv-flush">
              {selectedRows.length ? (
                <table className="pv-ex-table">
                  <colgroup><col style={{ width: 76 }} /><col style={{ width: 132 }} />{ZODS.map((z) => <col key={z} />)}<col style={{ width: 60 }} /><col style={{ width: 60 }} /></colgroup>
                  <thead>
                    <tr>
                      <th colSpan={2} className="grp" style={exEdge(0, 2)}>预测内容</th>
                      <th colSpan={12} className="grp" style={exEdge(2, 12)}>共同生肖提取</th>
                      <th colSpan={2} className="grp" style={exEdge(14, 2)}>历史记录</th>
                    </tr>
                    <tr>
                      <th className="c-name" style={exEdge(0)}>栏目/帖子</th>
                      <th className="c-content" style={exEdge(1)}>预测生肖</th>
                      {ZODS.map((z, k) => <th key={z} className="c-zod" style={exEdge(2 + k)}>{z}</th>)}
                      <th className="c-hit" style={exEdge(14)}>历史连中</th>
                      <th className="c-miss" style={exEdge(15)}>历史连断</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedRows.map((p, idx) => {
                      const segs = segsOf(p);
                      let col = 2;
                      const last = idx === selectedRows.length - 1;
                      return (
                        <tr key={p.id}>
                          <td
                            className="c-name"
                            style={{ background: HEAD_COLORS[idx % HEAD_COLORS.length], ...exEdge(0, 1), ...(last ? { borderBottom: T } : {}) }}
                            title={`${postOf(p)}${p.remark ? `：${p.remark}` : ''}`}
                          >{postOf(p)}</td>
                          <td className="c-content" style={{ ...exEdge(1, 1), ...(last ? { borderBottom: T } : {}) }}>{contentOf(p) || '—'}</td>
                          {segs.map((s, k) => {
                            const start = col;
                            col += s.span;
                            return (
                              <td key={k} className="c-zod" colSpan={s.span}
                                style={{ background: s.bg, ...exEdge(start, s.span), ...(last ? { borderBottom: T } : {}) }}>{s.text}</td>
                            );
                          })}
                          <td className={`c-hit${num(p.histHit) >= 20 ? ' hot' : ''}`} style={{ ...exEdge(14, 1), ...(last ? { borderBottom: T } : {}) }}>{p.histHit ?? '—'}</td>
                          <td className={`c-miss${num(p.histMiss) >= 4 ? ' hot' : ''}`} style={{ ...exEdge(15, 1), ...(last ? { borderBottom: T } : {}) }}>{p.histMiss ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : <div className="pv-empty">请勾选左侧平台</div>}
            </div>
          </div>

          {/* 4 热力图：复用频率统计的生肖热力图样式 */}
          {selectedRows.length ? (
            <div className="pv-heat">
              <ShareHeatCard
                stats={heatStats}
                sel="zodiac"
                selected={null}
                onSelect={() => {}}
                zodiacMap={{}}
                hideIssue
              />
            </div>
          ) : (
            <div className="pv-card"><div className="pv-card-h">热力图</div><div className="pv-card-b pv-empty">请勾选左侧平台</div></div>
          )}

          {/* 5 12肖排行榜 */}
          <div className="pv-card pv-rank">
            <div className="pv-card-h">12肖排行榜 <span className="pv-sub">按勾选平台中包含该生肖的占比排序</span></div>
            <div className="pv-card-b">
              {selectedRows.length ? (
                <ZodFreqBars rows={rankRows} />
              ) : <div className="pv-empty">请勾选左侧平台</div>}
            </div>
          </div>

          {/* 6 近10期开奖历史 */}
          <div className="pv-card pv-recent">
            <div className="pv-card-h">近10期开奖 <span className="pv-sub">从新到旧</span></div>
            <div className="pv-card-b pv-flush">
              {recent.length ? (
                <table className="pv-draw-table">
                  <thead>
                    <tr><th>日期</th><th>期数</th><th>开奖号码</th></tr>
                  </thead>
                  <tbody>
                    {recent.map((d) => (
                      <tr key={d.id}>
                        <td className="pv-draw-date">{String(d.draw_date).replace(/-/g, '/')}</td>
                        <td className="pv-draw-issue">{d.issue_number}期</td>
                        <td><div className="pv-draw-balls"><DrawBalls d={d} /></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <div className="pv-empty">暂无开奖数据</div>}
            </div>
          </div>
        </div>
      </div>
  );
}
