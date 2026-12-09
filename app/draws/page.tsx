'use client';
import { useState } from 'react';
import { Alert, CircularProgress } from '@mui/material';
import { useApi } from '@/components/useApi';
import { chipColor } from '@/components/Dash';
import DrawBalls from '@/components/DrawBalls';
import { THICK as T } from '@/lib/platform';
import { useAuth } from '@/components/AuthProvider';
import { downloadCsv } from '@/lib/csv';
import { logExport } from '@/lib/exportAudit';
import { EXPORT_ACTIONS } from '@/components/ExportHtmlButton';

// 列分块：b 决定表头分组与粗边框（块外框加粗，块内细线）
const COLS = [
  { t: '日期', b: 0 }, { t: '星期', b: 0 }, { t: '期数', b: 0 },
  { t: '开奖号码（球下为 生肖·五行）', b: 1 },
  { t: '生肖', b: 2 }, { t: '特码', b: 2 }, { t: '大小', b: 2 }, { t: '单双', b: 2 }, { t: '波色', b: 2 }, { t: '野兽', b: 2 },
  { t: '号头', b: 2 }, { t: '号尾', b: 2 }, { t: '颜色单双', b: 2 }, { t: '组合', b: 2 }, { t: '五行', b: 2 },
];
const BLOCKS = [
  { t: '开奖信息', bg: '#b4c7e7', sub: '#dfe6f3' },
  { t: '开奖号码', bg: '#c9d3ea', sub: '#e4e9f5' },
  { t: '特码分析', bg: '#f4b6dc', sub: '#f9d5ec' },
];
const isLast = (i: number) => i === COLS.length - 1 || COLS[i + 1].b !== COLS[i].b;
// 与走势图一致的波色底色
const boseCls = (c: string) => (c === '红' ? 'bose-hong' : c === '蓝' ? 'bose-lan' : c === '绿' ? 'bose-lv' : '');
const pad2 = (n: number) => String(n).padStart(2, '0');

export default function Draws() {
  const { permissions } = useAuth();
  const canExport = permissions.includes(EXPORT_ACTIONS['/draws']);
  const [year, setYear] = useState('');
  const [ym, setYm] = useState(''); // 空 = 当年最新月
  const { data, loading, error } = useApi(`/api/draws/monthly${year ? `?year=${year}` : ''}`);
  const months: { ym: string; rows: any[] }[] = data?.months ?? [];
  const cur = months.find((m) => m.ym === ym) ?? months[0];

  // CSV 导出当前选中月份（与 HTML 导出同口径：当前筛选范围）
  const arr = (v: unknown): unknown[] => {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') { try { const x = JSON.parse(v); return Array.isArray(x) ? x : []; } catch { return []; } }
    return [];
  };
  const exportCsv = () => {
    if (!cur?.rows?.length) return;
    downloadCsv(`开奖历史-${cur.ym}.csv`,
      ['日期', '星期', '期号', '开奖号码', '生肖序列', '特码', '特肖', '大小', '单双', '波色', '野兽', '号头', '号尾', '颜色单双', '组合', '五行'],
      cur.rows.map((r: any) => [
        String(r.draw_date).replace(/-/g, '/'), '周' + '一二三四五六日'[r.week_day - 1], r.issue_number,
        arr(r.numbers).map((n) => pad2(Number(n))).join(' '), arr(r.zodiacs).join(' '),
        pad2(r.special_number), r.special_zodiac, r.attr?.dx, r.attr?.ds, r.special_color,
        r.attr?.qs, r.attr?.tou, r.attr?.wei, r.attr?.colds, r.attr?.combo, r.special_wuxing,
      ]));
    logExport({ page: '/draws', title: '开奖历史', format: 'csv', actionCode: EXPORT_ACTIONS['/draws'], scope: `${data?.year ?? ''}年 ${cur.ym}`, rows: cur.rows.length });
  };

  return (
    <div className="ref-card">
      <span data-export-scope style={{ display: 'none' }}>
        开奖历史：{data?.year ?? ''}年{cur?.ym ? ` · ${cur.ym}` : ''}
      </span>
      <div className="sticky-bar">
        <div className="year-btns" style={{ marginBottom: 10 }}>
          {(data?.years ?? []).map((y: number) => (
            <button key={y} className={`year-btn${String(data.year) === String(y) ? ' active' : ''}`}
              onClick={() => { setYear(String(y)); setYm(''); }}>{y}年</button>
          ))}
          {canExport && (
            <button className="year-btn" style={{ marginLeft: 8 }} onClick={exportCsv} disabled={!cur?.rows?.length}>导出 CSV（当月）</button>
          )}
        </div>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {loading && !data && <CircularProgress />}
      <div className="pf-hint mobile-only" style={{ margin: '8px 0 4px' }}>
        手机上可左右滑动表格查看完整开奖信息。
      </div>
      {data && (
        <div className="side-layout">
          <div className="side-nav">
            {months.map((m) => (
              <button key={m.ym} className={`sn-item${cur?.ym === m.ym ? ' active' : ''}`} onClick={() => setYm(m.ym)}>{m.ym}</button>
            ))}
          </div>
          <div className="side-body">
            {cur && (
              <div className="pf-scroll" style={{ maxHeight: 'calc(100vh - 110px)' }}>
                <table className="pf-tb pf-grid ds-tb" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      {BLOCKS.map((b, bi) => (
                        <th key={b.t} colSpan={COLS.filter((c) => c.b === bi).length}
                          style={{ top: 0, height: 30, background: b.bg, borderTop: T, borderRight: T, ...(bi === 0 ? { borderLeft: T } : {}) }}>{b.t}</th>
                      ))}
                    </tr>
                    <tr>
                      {COLS.map((c, i) => (
                        <th key={c.t} style={{ top: 30, height: 30, background: BLOCKS[c.b].sub, borderBottom: T, ...(i === 0 ? { borderLeft: T } : {}), ...(isLast(i) ? { borderRight: T } : {}) }}>{c.t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {cur.rows.map((r, ri) => {
                      const cls = boseCls(r.special_color);
                      const last = ri === cur.rows.length - 1;
                      // 每个单元格：块右边界加粗，首列左边界加粗，末行下边界加粗
                      const st = (i: number, extra: React.CSSProperties = {}): React.CSSProperties => ({
                        ...(i === 0 ? { borderLeft: T } : {}), ...(isLast(i) ? { borderRight: T } : {}), ...(last ? { borderBottom: T } : {}), ...extra,
                      });
                      return (
                        <tr key={r.id}>
                          <td style={st(0)}>{String(r.draw_date).replace(/-/g, '/')}</td>
                          <td style={st(1)}>周{'一二三四五六日'[r.week_day - 1]}</td>
                          <td style={st(2)}>{r.issue_number}期</td>
                          <td style={st(3, { textAlign: 'left' })}><DrawBalls d={r} /></td>
                          <td style={st(4)}>{r.special_zodiac}</td>
                          <td className={cls} style={st(5, { fontWeight: 'bold' })}>{pad2(r.special_number)}</td>
                          <td style={st(6, r.attr.dx === '大' ? { color: '#e02020', fontWeight: 700 } : {})}>{r.attr.dx}</td>
                          <td style={st(7, r.attr.ds === '单' ? { color: '#1f4fd8', fontWeight: 700 } : {})}>{r.attr.ds}</td>
                          <td className={cls} style={st(8)}>{r.special_color}波</td>
                          <td style={st(9)}><span className="k-chip" style={{ background: chipColor(r.attr.qs) }}>{r.attr.qs}</span></td>
                          <td style={st(10)}>{r.attr.tou}头</td>
                          <td style={st(11)}>{r.attr.wei}尾</td>
                          <td style={st(12)}>{r.attr.colds}</td>
                          <td style={st(13)}>{r.attr.combo}</td>
                          <td style={st(14)}>{r.special_wuxing}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
