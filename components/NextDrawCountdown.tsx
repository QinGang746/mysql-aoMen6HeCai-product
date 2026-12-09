'use client';
import { useEffect, useState } from 'react';

const DRAW_HOUR = 21;
const DRAW_MINUTE = 35;

function nextDrawAt(now: Date) {
  const target = new Date(now);
  target.setHours(DRAW_HOUR, DRAW_MINUTE, 0, 0);
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return target;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export default function NextDrawCountdown() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const target = now ? nextDrawAt(now) : null;
  const left = now && target
    ? Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000))
    : null;
  const hh = left == null ? null : Math.floor(left / 3600);
  const mm = left == null ? null : Math.floor((left % 3600) / 60);
  const ss = left == null ? null : left % 60;
  const countdown = left == null ? '--:--:--' : `${pad2(hh!)}:${pad2(mm!)}:${pad2(ss!)}`;
  const targetText = target
    ? `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())} 21:35`
    : '每天 21:35';

  return (
    <div style={{ minHeight: 86, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 10.5, fontWeight: 600, color: '#2f5fa8', background: '#e4edf8', border: '1px solid #c6d8ef', borderRadius: 999, padding: '0 7px' }}>
          倒计时
        </span>
        <span style={{ fontSize: 11, color: '#8a94a3' }}>每天 21:35 开奖</span>
      </div>

      <div style={{ marginTop: 5, fontSize: 11, color: '#6b7788' }}>距下一期开奖</div>
      <div
        role="timer"
        aria-live="off"
        style={{
          marginTop: 0, fontSize: 'clamp(26px, 3vw, 32px)', lineHeight: 1.05,
          fontWeight: 700, letterSpacing: 1.5, fontVariantNumeric: 'tabular-nums',
          color: '#2f5fa8', whiteSpace: 'nowrap',
        }}
      >
        {countdown}
      </div>

      <div style={{ marginTop: 4, fontSize: 11, color: '#8a94a3' }}>预计开奖：{targetText}（本机时间）</div>
    </div>
  );
}
