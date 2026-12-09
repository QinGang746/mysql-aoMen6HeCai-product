'use client';

// 开奖号码球：与「开奖历史」表格中的样式保持一致（球下为 生肖·五行）
const BALL_BG: Record<string, string> = { 红: '#FD7272', 蓝: '#2FC8EE', 绿: '#65EC74' };
const pad2 = (n: number) => String(n).padStart(2, '0');

export default function DrawBalls({ d }: { d: any }) {
  return (
    <div className="dh-balls">
      {d.numbers?.map((n: number, i: number) => (
        <span key={i} className="dh-item">
          {i === 6 && <span className="dh-plus">+</span>}
          <span className="dh-col">
            <span className={`dh-ball${i === 6 ? ' sp' : ''}`} style={{ background: BALL_BG[d.colors[i]] ?? '#ddd' }}>{pad2(n)}</span>
            <span className="dh-cap">{d.zodiacs[i]}·{d.wuxings[i]}</span>
          </span>
        </span>
      ))}
    </div>
  );
}
