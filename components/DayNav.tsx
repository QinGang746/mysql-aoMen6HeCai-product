'use client';
import { useEffect, useMemo, useRef } from 'react';
import { addDays } from '@/lib/dates';

type NavData = { minDate?: string | null; counts?: Record<string, number>; issueMap?: Record<string, string> };

// 左侧「月-日」导航：月份可折叠并带完整/部分/缺失标签；日期后带期数与条数。预测数据录入、生肖提取器共用
export default function DayNav({ data, date, openYm, today, onPick, onToggle, onMonthPick }: {
  data: NavData; date: string; openYm: string | null; today: string;
  onPick: (d: string) => void; onToggle: (ym: string | null) => void;
  onMonthPick?: (d: string) => void; // 只展开月份、不改变选中日期（预测查看的日期下拉用）
}) {
  // 从最早有数据的一天到明天，倒序，按月分组
  const nav = useMemo(() => {
    const end = addDays(today, 1);
    const start = data.minDate && data.minDate < today ? data.minDate : today;
    const byMonth: { ym: string; days: string[] }[] = [];
    for (let d = end; d >= start; d = addDays(d, -1)) {
      const ym = d.slice(0, 7);
      if (!byMonth.length || byMonth[byMonth.length - 1].ym !== ym) byMonth.push({ ym, days: [] });
      byMonth[byMonth.length - 1].days.push(d);
    }
    return byMonth;
  }, [data.minDate, today]);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest' }); }, [date, openYm, nav.length]);

  // 每天的期号：已知取库里的；晚于最后一个已知日期的，按每天一期顺延（同年内），斜体表示推算
  const issueOf = (d: string): { n: string; est: boolean } | null => {
    const known = data.issueMap ?? {};
    if (known[d]) return { n: known[d], est: false };
    const ks = Object.keys(known);
    if (!ks.length) return null;
    const last = ks.reduce((a, b) => (a > b ? a : b));
    if (d <= last || d.slice(0, 4) !== last.slice(0, 4)) return null;
    const diff = Math.round((Date.parse(d) - Date.parse(last)) / 86400000);
    return { n: String(Number(known[last]) + diff).padStart(known[last].length, '0'), est: true };
  };

  const monthState = (days: string[]) => {
    const due = days.filter((d) => d <= today); // 还没到的日期不算缺失
    const have = due.filter((d) => (data.counts?.[d] ?? 0) > 0).length;
    if (!due.length) return { k: 'none', t: '未到', full: '未开始', miss: 0 };
    if (have === due.length) return { k: 'full', t: '完整', full: '完整', miss: 0 };
    if (have === 0) return { k: 'all', t: '缺失', full: '全部缺失', miss: due.length };
    return { k: 'part', t: '部分', full: '部分缺失', miss: due.length - have };
  };

  return (
    <div className="side-nav pe-nav">
      {nav.map((m) => {
        const st = monthState(m.days);
        const open = m.ym === openYm;
        return (
          <div key={m.ym}>
            <button className={`pe-month${open ? ' open' : ''}`}
              onClick={() => { onToggle(open ? null : m.ym); if (!open) onPick(m.days.find((x) => x <= today) ?? m.days[0]); }}
              title={st.miss ? `${st.full}：${st.miss} 天没有记录` : st.full}>
              <span className="pe-caret">{open ? '▾' : '▸'}</span>
              <span className="pe-ym">{m.ym.slice(0, 4)}-{m.ym.slice(5)}</span>
              <i className={`pe-tag ${st.k}`}>{st.t}</i>
            </button>
            {open && m.days.map((d) => {
              const n = data.counts?.[d] ?? 0;
              const iss = issueOf(d);
              return (
                <button key={d} ref={date === d ? activeRef : undefined} className={`sn-item pe-day${date === d ? ' active' : ''}${n === 0 && d <= today ? ' empty' : ''}`} onClick={() => onPick(d)}>
                  <span className="pe-d">{d.slice(5)}{iss && <small className={iss.est ? 'est' : ''}>（{iss.n}期）</small>}{d === today && <em>今天</em>}</span>
                  {n > 0 && <b title="当天全部来源的有效预测条数">{n}</b>}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
