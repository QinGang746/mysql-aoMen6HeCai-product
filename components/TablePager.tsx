'use client';
import { useEffect, useState } from 'react';

type Props = {
  /** 总记录数 */
  total: number;
  /** 当前页，0 开始 */
  page: number;
  pageSize: number;
  pageSizeOptions?: number[];
  onChange: (page: number, pageSize: number) => void;
};

// 页码序列：首页 / 尾页 + 当前页附近，中间用省略号
function pageItems(cur: number, totalPages: number): (number | '...')[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const curNo = cur + 1;
  if (curNo <= 4) return [1, 2, 3, 4, 5, '...', totalPages];
  if (curNo >= totalPages - 3) return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  return [1, '...', curNo - 2, curNo - 1, curNo, curNo + 1, curNo + 2, '...', totalPages];
}

export default function TablePager({ total, page, pageSize, pageSizeOptions = [10, 20, 25, 50, 100], onChange }: Props) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const cur = Math.min(Math.max(page, 0), totalPages - 1);
  const [jump, setJump] = useState(String(cur + 1));

  // 翻页 / 每页条数变化后，同步“前往”输入框
  useEffect(() => { setJump(String(cur + 1)); }, [cur]);

  const go = (p: number) => {
    if (p >= 0 && p < totalPages && p !== cur) onChange(p, pageSize);
  };

  const commitJump = () => {
    const n = Math.floor(Number(jump));
    if (!Number.isFinite(n) || n < 1) { setJump(String(cur + 1)); return; }
    const p = Math.min(totalPages, n) - 1;
    setJump(String(p + 1));
    if (p !== cur) onChange(p, pageSize);
  };

  return (
    <div className="tp-bar">
      <span className="tp-total">共 {total} 条记录</span>
      <button type="button" className="tp-arrow" onClick={() => go(cur - 1)} disabled={cur === 0} aria-label="上一页">‹</button>
      {pageItems(cur, totalPages).map((it, i) => (
        it === '...'
          ? <span key={`e${i}`} className="tp-ellipsis">...</span>
          : <button key={it} type="button" className={`tp-btn${it === cur + 1 ? ' active' : ''}`} aria-current={it === cur + 1 ? 'page' : undefined} onClick={() => go(it - 1)}>{it}</button>
      ))}
      <button type="button" className="tp-arrow" onClick={() => go(cur + 1)} disabled={cur >= totalPages - 1} aria-label="下一页">›</button>

      <span className="tp-size">
        <select value={pageSize} onChange={(e) => onChange(0, Number(e.target.value))} aria-label="每页条数">
          {pageSizeOptions.map((n) => <option key={n} value={n}>{n}条/页</option>)}
        </select>
        <span className="tp-caret" aria-hidden>▾</span>
      </span>

      <span className="tp-jump">
        前往
        <input
          value={jump}
          inputMode="numeric"
          aria-label="跳转到页码"
          onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitJump(); } }}
          onBlur={commitJump}
        />
        页
      </span>
    </div>
  );
}
