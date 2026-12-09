'use client';

// 通用帮助图标：鼠标 hover 直接展开「小白怎么看」完整说明（Popover 富文本）；点击/键盘 Enter 也可打开（无障碍兜底）。
import { useRef, useState } from 'react';
import { Popover } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';

export default function HelpInfo({ summary, title, children }: { summary: string; title: string; children: React.ReactNode }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enter = (e: React.SyntheticEvent<HTMLElement>) => {
    if (timer.current) clearTimeout(timer.current);
    setAnchor(e.currentTarget);
  };
  const leave = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setAnchor(null), 160); // 稍延时，便于鼠标移入弹层
  };
  return (
    <>
      <span
        role="button" tabIndex={0} aria-label={title}
        onMouseEnter={enter} onMouseLeave={leave} onFocus={enter} onBlur={leave}
        onClick={(e) => setAnchor(e.currentTarget)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAnchor(e.currentTarget); } }}
        title={summary}
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 19, height: 19, borderRadius: '50%', background: '#eef3fa',
          color: '#4f7fc0', cursor: 'help', marginLeft: 6, verticalAlign: 'middle', flex: 'none',
        }}
      >
        <InfoOutlined sx={{ fontSize: 13 }} />
      </span>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { onMouseEnter: enter, onMouseLeave: leave, sx: { maxWidth: 560, maxHeight: '70vh', overflow: 'auto', p: 1.5, fontSize: 12.5, lineHeight: 1.85, color: '#3b4656', border: '1px solid #e5e9ef', boxShadow: '0 10px 28px rgba(47,58,74,.18)', borderRadius: 10 } } }}
      >
        <div style={{ fontWeight: 700, color: '#2f3a4a', marginBottom: 2 }}>{title}</div>
        {children}
      </Popover>
    </>
  );
}

// 说明文档里的小标题 / 名词行，统一排版
export function HelpH({ children }: { children: React.ReactNode }) {
  return <div style={{ fontWeight: 700, color: '#2f3a4a', margin: '10px 0 2px' }}>{children}</div>;
}
export function HelpTerm({ k, v }: { k: string; v: string }) {
  return <div><b style={{ color: '#3f6fb0' }}>{k}</b>：{v}</div>;
}
