'use client';
// 列表内的平台地址：200px 固定宽、右对齐、只展示尾部差异，hover 看完整 URL。
import { Tooltip } from '@mui/material';

export default function PlatformUrlLink({
  url, width = 200, fontSize = 11,
}: {
  url?: string | null;
  width?: number;
  fontSize?: number;
}) {
  if (!url) return <span style={{ color: '#b8c0cc' }}>—</span>;
  const display = url.length > 32 ? `…${url.slice(-31)}` : url;
  // width:'100%' + maxWidth：跟随父单元格内容宽度，避免固定 200px 叠加单元格 padding 后溢出表格
  const common: React.CSSProperties = {
    display: 'block', width: '100%', maxWidth: width, overflow: 'hidden', textOverflow: 'ellipsis',
    whiteSpace: 'nowrap', textAlign: 'right', fontSize, lineHeight: 1.5,
  };
  const inner = /^https?:\/\//i.test(url)
    ? <a href={url} target="_blank" rel="noopener noreferrer" style={{ ...common, color: '#1a73e8', textDecoration: 'underline' }}>{display}</a>
    : <span style={{ ...common, color: '#5f6b7a' }}>{display}</span>;
  return <Tooltip title={url}><span onClick={(e) => e.stopPropagation()} style={{ display: 'block', width: '100%', maxWidth: width, overflow: 'hidden' }}>{inner}</span></Tooltip>;
}
